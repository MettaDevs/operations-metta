import { z } from 'zod';
import { sharedAiRuntimePool } from '@core/platform/ai-runtime/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import {
    canonSnomedTerm,
    compileGlossary,
    hasComplexClinicalPhrasing,
    isLiteralSpan,
    mapComplaintTextWithGlossary,
    type GlossaryEntry,
} from './snomed.atomic.ts';
import {
    applyAnatomicalHallucinationGate,
    applyAssertionGroundingGate,
    applyLateralityFidelityGate,
    compileAmbiguousPhraseRows,
    matchAmbiguousStandaloneDomain,
    type CompiledAmbiguousMap,
} from './snomed.decision-gate.ts';
import type { SnomedFeedbackDomain } from './snomed.learning.ts';
import {
    compileDomainGlossary,
    detectCrossFieldSuggestions,
    mapClinicalDomainTextWithGlossary,
} from './snomed.domain-atomic.ts';
import {
    compileClinicalNormalizer,
    normalizeClinicalText,
    type CompiledClinicalNormalizer,
} from './snomed.normalizer.ts';
import {
    clinicalAssertions,
    clinicalDomainSnomedItemSchema,
    complaintSnomedItemSchema,
    type ClinicalDomainSnomedItem,
    type ComplaintSnomedItem,
    type CrossFieldSuggestion,
    type MapClinicalDomainInput,
    type MapComplaintsInput,
    type SnomedClinicalDomain,
    type SnomedFindingCandidate,
} from './snomed.schema.ts';

const exactRowSchema = z.object({
    kode: z.string(),
    preferred_term: z.string(),
    fsn: z.string(),
});

const searchRowSchema = z.object({
    kode: z.string(),
    preferred_term: z.string(),
    fsn: z.string(),
    score: z.coerce.number(),
});

const glossaryRowSchema = z.object({
    phrase_id: z.string(),
    term_id: z.string(),
    snomed_code: z.string(),
    snomed_display: z.string(),
    assertion_override: z.enum(clinicalAssertions).nullable(),
    priority: z.coerce.number(),
});

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GLOSSARY_TTL_MS = 5 * 60 * 1000;
const ambiguousPhraseRowSchema = z.object({
    phrase_id: z.string(),
    snomed_code: z.string(),
    preferred_term: z.string(),
    label_id: z.string(),
    reason: z.string(),
});

const ambiguousMapCache = new Map<
    string,
    {
        loadedAt: number;
        map: CompiledAmbiguousMap;
    }
>();

export function invalidateTenantSnomedCaches(tenantId: string): void {
    glossaryCache.delete(tenantId);
    domainGlossaryCache.delete(tenantId);
    for (const key of Array.from(ambiguousMapCache.keys())) {
        if (key.startsWith(`${tenantId}||`)) {
            ambiguousMapCache.delete(key);
        }
    }
    for (const key of Array.from(l2Cache.keys())) {
        if (key.startsWith(`${tenantId}||`)) {
            l2Cache.delete(key);
        }
    }
    for (const key of Array.from(domainL2Cache.keys())) {
        if (key.startsWith(`${tenantId}||`)) {
            domainL2Cache.delete(key);
        }
    }
}

async function loadCompiledAmbiguousMap(
    referenceDb: Database,
    domain: SnomedFeedbackDomain = 'complaint',
    tenantDb?: Database,
    tenantId?: string,
): Promise<CompiledAmbiguousMap> {
    const validTenantId =
        tenantId && UUID_RE.test(tenantId) ? tenantId : undefined;
    const cacheKey = `${validTenantId ?? '__global__'}||${domain}`;
    const cached = ambiguousMapCache.get(cacheKey);
    if (cached && Date.now() - cached.loadedAt < GLOSSARY_TTL_MS) {
        return cached.map;
    }
    try {
        const globalRows =
            domain === 'complaint'
                ? await referenceDb
                      .rows(
                          ambiguousPhraseRowSchema,
                          `SELECT a.phrase_id, f.kode AS snomed_code, f.preferred_term, a.label_id, a.reason
                           FROM sim_ref_snomed_ambiguous_phrase a
                           JOIN sim_ref_snomed_finding f ON f.kode = a.snomed_code
                           WHERE a.active = TRUE
                           ORDER BY a.phrase_id, a.rank_order ASC`,
                          [],
                      )
                      .catch(() => [])
                : [];
        let mergedRows = globalRows;
        if (tenantDb && validTenantId) {
            try {
                const tenantRows = await tenantDb.rows(
                    z.object({
                        phrase_id: z.string(),
                        snomed_code: z.string(),
                        label_id: z.string(),
                        reason: z.string(),
                    }),
                    `SELECT phrase_id, snomed_code, label_id, reason
                     FROM sim_snomed_tenant_ambiguous_phrase
                     WHERE tenant_id = $1::uuid AND domain = $2 AND active = TRUE
                     ORDER BY phrase_id, rank_order ASC`,
                    [validTenantId, domain],
                );
                if (tenantRows.length > 0) {
                    const refTable =
                        domain === 'allergy_substance'
                            ? 'sim_ref_snomed_substance'
                            : domain === 'education'
                              ? 'sim_ref_snomed_procedure'
                              : domain === 'body_structure'
                                ? 'sim_ref_snomed_body_structure'
                                : 'sim_ref_snomed_finding';
                    const codes = Array.from(
                        new Set(tenantRows.map((r) => r.snomed_code)),
                    );
                    const ph = codes.map((_, i) => `$${i + 1}`).join(', ');
                    const verified = await referenceDb.rows(
                        verifiedCodeRowSchema,
                        `SELECT kode, preferred_term FROM ${refTable} WHERE kode IN (${ph})`,
                        codes,
                    );
                    const termByCode = new Map(
                        verified.map((v) => [v.kode, v.preferred_term]),
                    );
                    const verifiedTenantRows = tenantRows.flatMap((r) => {
                        const preferred = termByCode.get(r.snomed_code);
                        if (!preferred) return [];
                        return [{ ...r, preferred_term: preferred }];
                    });
                    mergedRows = [...verifiedTenantRows, ...globalRows];
                }
            } catch {
                // Tenant ambiguous table may not exist on older DBs.
            }
        }
        const map = compileAmbiguousPhraseRows(mergedRows);
        ambiguousMapCache.set(cacheKey, { loadedAt: Date.now(), map });
        return map;
    } catch {
        return new Map();
    }
}

const glossaryCache = new Map<
    string,
    {
        loadedAt: number;
        compiled: ReturnType<typeof compileGlossary>;
    }
>();

async function loadCompiledGlossary(
    referenceDb: Database,
    tenantDb?: Database,
    tenantId?: string,
): Promise<ReturnType<typeof compileGlossary>> {
    const validTenantId =
        tenantId && UUID_RE.test(tenantId) ? tenantId : undefined;
    const cacheKey = validTenantId ?? '__global__';
    const cached = glossaryCache.get(cacheKey);
    if (cached && Date.now() - cached.loadedAt < GLOSSARY_TTL_MS) {
        return cached.compiled;
    }
    // Join against `sim_ref_snomed_finding` guarantees every returned SNOMED code exists in < 404684003.
    const globalRows: GlossaryEntry[] = await referenceDb.rows(
        glossaryRowSchema,
        `SELECT g.phrase_id, g.term_id, f.kode AS snomed_code, f.preferred_term AS snomed_display,
                g.assertion_override, g.priority
         FROM sim_ref_snomed_id_glossary g
         JOIN sim_ref_snomed_finding f ON f.kode = g.snomed_code
         WHERE g.active = TRUE
         ORDER BY g.priority DESC, LENGTH(g.phrase_id) DESC`,
        [],
    );
    let mergedRows = globalRows;
    if (tenantDb && validTenantId) {
        try {
            const tenantRows = await tenantDb.rows(
                glossaryRowSchema,
                `SELECT phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority
                 FROM sim_snomed_tenant_glossary
                 WHERE tenant_id = $1::uuid AND active = TRUE
                 ORDER BY priority DESC, LENGTH(phrase_id) DESC`,
                [validTenantId],
            );
            if (tenantRows.length > 0) {
                const codes = Array.from(
                    new Set(tenantRows.map((r) => r.snomed_code)),
                );
                const placeholders = codes
                    .map((_, i) => `$${i + 1}`)
                    .join(', ');
                const verified = await referenceDb.rows(
                    verifiedCodeRowSchema,
                    `SELECT kode, preferred_term FROM sim_ref_snomed_finding WHERE kode IN (${placeholders})`,
                    codes,
                );
                const verifiedMap = new Map(
                    verified.map((v) => [v.kode, v.preferred_term]),
                );
                const validTenantRows: GlossaryEntry[] = [];
                for (const row of tenantRows) {
                    const canonical = verifiedMap.get(row.snomed_code);
                    if (canonical) {
                        validTenantRows.push({
                            ...row,
                            snomed_display: canonical,
                        });
                    }
                }
                mergedRows = [...validTenantRows, ...globalRows];
            }
        } catch {
            // Tenant override table may not exist on older DBs; fall back cleanly to global glossary.
        }
    }
    const compiled = compileGlossary(mergedRows);
    if (mergedRows.length > 0) {
        glossaryCache.set(cacheKey, { loadedAt: Date.now(), compiled });
    }
    return compiled;
}

function buildAndTsQuery(term: string): string {
    return term
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .slice(0, 6)
        .join(' & ');
}

export async function searchSnomedFindings(
    db: Database,
    query: string,
    limit = 5,
): Promise<{
    query: string;
    exact_match: SnomedFindingCandidate | null;
    candidates: SnomedFindingCandidate[];
}> {
    const trimmed = query.trim();
    if (!trimmed) {
        return { query: trimmed, exact_match: null, candidates: [] };
    }

    const cappedLimit = Math.min(12, Math.max(1, limit));
    const canonical = canonSnomedTerm(trimmed);

    const exactRows =
        canonical.length >= 2
            ? await db.rows(
                  exactRowSchema,
                  `SELECT f.kode, f.preferred_term, f.fsn
                   FROM sim_ref_snomed_finding_alias a
                   JOIN sim_ref_snomed_finding f ON f.kode = a.kode
                   WHERE a.alias_norm = $1
                   ORDER BY
                     CASE WHEN LOWER(f.preferred_term) = LOWER($2) THEN 0 ELSE 1 END,
                     LENGTH(f.preferred_term) ASC,
                     f.kode ASC
                   LIMIT 5`,
                  [canonical, trimmed],
              )
            : [];

    const exactCandidates: SnomedFindingCandidate[] = exactRows.map((r) => ({
        kode: r.kode,
        preferred_term: r.preferred_term,
        fsn: r.fsn,
        exact_match: true,
        score: 2.0,
    }));

    const exactPreferred = exactCandidates.filter(
        (c) => canonSnomedTerm(c.preferred_term) === canonical,
    );
    const singleExact =
        exactPreferred.length === 1
            ? (exactPreferred[0] ?? null)
            : exactCandidates.length === 1
              ? (exactCandidates[0] ?? null)
              : null;

    if (singleExact && cappedLimit <= exactCandidates.length) {
        return {
            query: trimmed,
            exact_match: singleExact,
            candidates: exactCandidates.slice(0, cappedLimit),
        };
    }

    const lower = trimmed.toLowerCase();
    const andTs = buildAndTsQuery(trimmed);
    const fuzzyRows = await db.rows(
        searchRowSchema,
        `SELECT kode, preferred_term, fsn,
                GREATEST(
                    CASE WHEN kode = $1 THEN 3.0 ELSE 0.0 END,
                    similarity(LOWER(preferred_term), $2) * 1.5,
                    CASE WHEN $3 <> '' THEN ts_rank_cd(search_tsv, to_tsquery('simple', $3)) ELSE 0.0 END
                )::float8 AS score
         FROM sim_ref_snomed_finding
         WHERE kode = $1
            OR ($3 <> '' AND search_tsv @@ to_tsquery('simple', $3))
            OR LOWER(preferred_term) % $2
         ORDER BY score DESC, LENGTH(preferred_term) ASC, kode ASC
         LIMIT $4`,
        [trimmed, lower, andTs, cappedLimit],
    );

    const byKode = new Map<string, SnomedFindingCandidate>();
    for (const c of exactCandidates) byKode.set(c.kode, c);
    for (const r of fuzzyRows) {
        if (!byKode.has(r.kode)) {
            byKode.set(r.kode, {
                kode: r.kode,
                preferred_term: r.preferred_term,
                fsn: r.fsn,
                exact_match: false,
                score: r.score,
            });
        }
    }

    const candidates = Array.from(byKode.values())
        .sort((a, b) => b.score - a.score || a.kode.localeCompare(b.kode))
        .slice(0, cappedLimit);

    return {
        query: trimmed,
        exact_match: singleExact,
        candidates,
    };
}

async function searchSnomedSimpleCatalog(
    db: Database,
    table:
        | 'sim_ref_snomed_substance'
        | 'sim_ref_snomed_procedure'
        | 'sim_ref_snomed_body_structure',
    query: string,
    limit = 5,
): Promise<{
    query: string;
    exact_match: SnomedFindingCandidate | null;
    candidates: SnomedFindingCandidate[];
}> {
    const trimmed = query.trim();
    if (!trimmed) {
        return { query: trimmed, exact_match: null, candidates: [] };
    }
    const cappedLimit = Math.min(12, Math.max(1, limit));
    const lower = trimmed.toLowerCase();
    const andTs = buildAndTsQuery(trimmed);

    const exactRows = await db.rows(
        exactRowSchema,
        `SELECT kode, preferred_term, fsn
         FROM ${table}
         WHERE LOWER(preferred_term) = $1 OR kode = $2
         ORDER BY LENGTH(preferred_term) ASC, kode ASC
         LIMIT 5`,
        [lower, trimmed],
    );

    const exactCandidates: SnomedFindingCandidate[] = exactRows.map((r) => ({
        kode: r.kode,
        preferred_term: r.preferred_term,
        fsn: r.fsn,
        exact_match: true,
        score: 2.5,
    }));
    const singleExact =
        exactCandidates.length === 1 ? (exactCandidates[0] ?? null) : null;

    if (singleExact && cappedLimit <= exactCandidates.length) {
        return {
            query: trimmed,
            exact_match: singleExact,
            candidates: exactCandidates.slice(0, cappedLimit),
        };
    }

    const fuzzyRows = await db.rows(
        searchRowSchema,
        `SELECT kode, preferred_term, fsn,
                GREATEST(
                    CASE WHEN kode = $1 THEN 3.0 ELSE 0.0 END,
                    similarity(LOWER(preferred_term), $2) * 1.5,
                    CASE WHEN $3 <> '' THEN ts_rank_cd(search_tsv, to_tsquery('simple', $3)) ELSE 0.0 END
                )::float8 AS score
         FROM ${table}
         WHERE kode = $1
            OR ($3 <> '' AND search_tsv @@ to_tsquery('simple', $3))
            OR LOWER(preferred_term) % $2
         ORDER BY score DESC, LENGTH(preferred_term) ASC, kode ASC
         LIMIT $4`,
        [trimmed, lower, andTs, cappedLimit],
    );

    const byKode = new Map<string, SnomedFindingCandidate>();
    for (const c of exactCandidates) byKode.set(c.kode, c);
    for (const r of fuzzyRows) {
        if (!byKode.has(r.kode)) {
            byKode.set(r.kode, {
                kode: r.kode,
                preferred_term: r.preferred_term,
                fsn: r.fsn,
                exact_match: false,
                score: r.score,
            });
        }
    }

    const candidates = Array.from(byKode.values())
        .sort((a, b) => b.score - a.score || a.kode.localeCompare(b.kode))
        .slice(0, cappedLimit);

    return {
        query: trimmed,
        exact_match: singleExact,
        candidates,
    };
}

export async function searchSnomedSubstances(
    db: Database,
    query: string,
    limit = 5,
): Promise<{
    query: string;
    exact_match: SnomedFindingCandidate | null;
    candidates: SnomedFindingCandidate[];
}> {
    return searchSnomedSimpleCatalog(
        db,
        'sim_ref_snomed_substance',
        query,
        limit,
    );
}

export async function searchSnomedBodyStructures(
    db: Database,
    query: string,
    limit = 5,
): Promise<{
    query: string;
    exact_match: SnomedFindingCandidate | null;
    candidates: SnomedFindingCandidate[];
}> {
    return searchSnomedSimpleCatalog(
        db,
        'sim_ref_snomed_body_structure',
        query,
        limit,
    );
}

export async function searchSnomedProcedures(
    db: Database,
    query: string,
    limit = 5,
): Promise<{
    query: string;
    exact_match: SnomedFindingCandidate | null;
    candidates: SnomedFindingCandidate[];
}> {
    return searchSnomedSimpleCatalog(
        db,
        'sim_ref_snomed_procedure',
        query,
        limit,
    );
}

export async function mapComplaintsDeterministically(
    referenceDb: Database,
    input: MapComplaintsInput,
    options?: {
        tenantDb?: Database;
        tenantId?: string;
    },
): Promise<{
    items: ComplaintSnomedItem[];
    suggestions: CrossFieldSuggestion[];
    unresolved_count: number;
    needs_ai: boolean;
    elapsed_ms: number;
}> {
    const started = performance.now();
    const [compiled, { compiled: domainCompiled, normalizer }, ambiguousMap] =
        await Promise.all([
            loadCompiledGlossary(
                referenceDb,
                options?.tenantDb,
                options?.tenantId,
            ),
            loadCompiledDomainGlossary(
                referenceDb,
                options?.tenantDb,
                options?.tenantId,
            ),
            loadCompiledAmbiguousMap(
                referenceDb,
                'complaint',
                options?.tenantDb,
                options?.tenantId,
            ),
        ]);
    const chief = mapComplaintTextWithGlossary(
        'chief_complaint',
        input.chief_complaint,
        compiled,
        normalizer,
        ambiguousMap,
    );
    const additional = mapComplaintTextWithGlossary(
        'additional_complaint',
        input.additional_complaint,
        compiled,
        normalizer,
        ambiguousMap,
    );

    const items: ComplaintSnomedItem[] = [...chief.items, ...additional.items];
    const combinedText = [
        input.chief_complaint ?? '',
        input.additional_complaint ?? '',
    ]
        .filter((s) => s.trim().length > 0)
        .join('. ');
    const suggestions = detectCrossFieldSuggestions(
        'complaint',
        combinedText,
        domainCompiled,
        normalizer,
    );
    const unresolvedCount = chief.unresolvedCount + additional.unresolvedCount;
    const isPureAdminNarrative = (fieldItems: ComplaintSnomedItem[]) =>
        fieldItems.length > 0 &&
        fieldItems.every((i) => i.status === 'narrative_only');
    const needsAi =
        unresolvedCount > 0 ||
        (!isPureAdminNarrative(chief.items) &&
            hasComplexClinicalPhrasing(input.chief_complaint)) ||
        (!isPureAdminNarrative(additional.items) &&
            hasComplexClinicalPhrasing(input.additional_complaint));

    return {
        items,
        suggestions,
        unresolved_count: unresolvedCount,
        needs_ai: needsAi,
        elapsed_ms: Math.round(performance.now() - started),
    };
}

const aiChatResponseSchema = z.object({
    ok: z.boolean(),
    events: z
        .array(
            z.object({
                type: z.string(),
                tool: z.string().optional(),
                ok: z.boolean().optional(),
                output: z.unknown().optional(),
            }),
        )
        .default([]),
});

const suggestToolOutputSchema = z.object({
    items: z.array(z.unknown()),
});

const verifiedCodeRowSchema = z.object({
    kode: z.string(),
    preferred_term: z.string(),
});

const SNOMED_LAYER2_SYSTEM_PROMPT = [
    'Spesialis coding SNOMED CT temuan klinis untuk anamnesis rawat jalan Indonesia (`chief_complaint` & `additional_complaint`).',
    'Aturan:',
    '1. Pecah keluhan majemuk jadi temuan atomik. Tentukan `assertion`: `present` (aktif, hilang timbul, atau keluhan berdurasi seperti "sejak X hari/minggu/bulan yll" / "dari kemarin" yang masih berlangsung — onset waktu BUKAN `resolved`!), `resolved` (HANYA bila teks eksplisit menyebut sudah sembuh/hilang/reda/turun/berhenti/membaik/tidak sakit lagi/diangkat/riwayat lampau), `absent` (disangkal, mis. "demam (-)"), `uncertain` (dugaan). Frasa "tidak ada keluhan" -> `248264000` (`present`) HANYA bila tidak ada gejala aktif lain di field itu.',
    '2. `term_id` WAJIB frasa Indonesia singkat natural untuk dokter (tanpa Inggris/underscore/slug).',
    '3. Terjemahkan gejala ke istilah Inggris medis lalu panggil `healthcare_snomed_finding_search` (1 batch call untuk semua gejala, `limit_per_query: 4`). Dilarang mengarang kode.',
    '4. Kesetaraan spesifisitas & anti-halusinasi organ: DILARANG KERAS mengarang organ, sub-lokasi anatomis, lateralitas, atau diagnosis yang TIDAK tertulis pada field tersebut (mis. "atas kanan" tanpa organ JANGAN ditebak jadi `Right upper quadrant pain` atau `Pain of right upper arm`; "tidak sakit" tanpa organ -> `22253000 Pain` `absent`/`resolved`, JANGAN `Pain in tooth pulp`; "mata kiri ada benjolan" -> `Mass of left eye`, JANGAN `Lump in eyelid` bila tanpa kata "kelopak"). Fragmen arah/kalimat terpotong tanpa organ dan tanpa gejala (mis. "px datang untuk atas kanan") WAJIB `narrative_only` (`snomed_code: null`, TANPA `candidates`). Bila gejala klinis nyata benar-benar ambigu, barulah keluarkan `status: "needs_review"` dengan 2-3 kandidat relevan yang TIDAK mengarang organ baru.',
    '5. Alasan kunjungan administratif (`kontrol`, `imunisasi`, `ANC`, `cek lab`, `RPO`, `sedang menyusui`, `tambal/cabut gigi`) -> `narrative_only` (`snomed_code: null`). Jangan buat `narrative_only` sampah untuk kata pengantar atau keterangan waktu yang sudah masuk `resolved`.',
    '6. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_complaint_snomed_codes`.',
].join('\n');

const L2_CACHE_TTL_MS = 30 * 60 * 1000;
const L2_CACHE_MAX = 500;
const l2Cache = new Map<
    string,
    { cachedAt: number; items: ComplaintSnomedItem[]; unresolvedCount: number }
>();

const persistentCacheRowSchema = z.object({
    items: z.unknown(),
    unresolved_count: z.coerce.number(),
});

async function callSnomedRuntime(options: {
    requestOrigin: string;
    environmentHost?: string;
    mcpToolsQuery: string;
    body: Record<string, unknown>;
}): Promise<Response | null> {
    const pool = sharedAiRuntimePool();
    if (!pool.configured) return null;
    const localMcp = process.env.AI_MCP_URL?.trim();
    const publicBase = options.environmentHost
        ? `https://${options.environmentHost}/api/v1/mcp`
        : `${options.requestOrigin}/api/v1/mcp`;
    const maxAttempts = Math.min(2, pool.allNodes().length);
    const tried = new Set<string>();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const node = pool.acquire();
        if (!node || tried.has(node.id)) {
            if (node) pool.release(node, true);
            break;
        }
        tried.add(node.id);
        const baseMcpUrl = node.isLocal && localMcp ? localMcp : publicBase;
        const mcpUrl = `${baseMcpUrl}?tools=${options.mcpToolsQuery}`;
        try {
            const res = await fetch(`${node.baseUrl}/v1/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(55_000),
                body: JSON.stringify({
                    ...options.body,
                    mcp_endpoints: [{ id: 'ops', url: mcpUrl }],
                }),
            });
            pool.release(node, res.status < 500);
            if (res.status >= 500) continue;
            return res;
        } catch {
            pool.release(node, false);
        }
    }
    return null;
}

export async function mapComplaintsWithAi(
    db: Database,
    input: MapComplaintsInput,
    options: {
        requestOrigin: string;
        tenantDb?: Database;
        tenantId?: string;
        environmentId?: string;
        environmentHost?: string;
        legalEntityId?: string;
        userId?: string;
        mcpToken?: string;
        skipCache?: boolean;
        reasoningEffort?: string | null;
    },
): Promise<{
    items: ComplaintSnomedItem[];
    source: 'ai' | 'fallback';
    unresolved_count: number;
    elapsed_ms: number;
    tool_calls: number;
}> {
    const started = performance.now();
    const layer1 = await mapComplaintsDeterministically(db, input, {
        tenantDb: options.tenantDb,
        tenantId: options.tenantId,
    });
    const pool = sharedAiRuntimePool();
    if (!pool.configured) {
        return {
            items: layer1.items,
            source: 'fallback',
            unresolved_count: layer1.unresolved_count,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }

    const chief = (input.chief_complaint ?? '').trim();
    const additional = (input.additional_complaint ?? '').trim();
    if (!chief && !additional) {
        return {
            items: [],
            source: 'fallback',
            unresolved_count: 0,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }

    const validTenantId =
        options.tenantId && UUID_RE.test(options.tenantId)
            ? options.tenantId
            : undefined;
    const { normalizer } = await loadCompiledDomainGlossary(db);
    const normCachePart = (s: string) =>
        normalizeClinicalText(s, normalizer)
            .toLowerCase()
            .replace(/[^a-z0-9+-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    const chiefNorm = normCachePart(chief);
    const additionalNorm = normCachePart(additional);
    const pairKey = `${chiefNorm}||${additionalNorm}`;
    const cacheKey = `${options.tenantId ?? 'default'}||${pairKey}`;

    if (!options.skipCache) {
        const hit = l2Cache.get(cacheKey);
        if (hit && Date.now() - hit.cachedAt < L2_CACHE_TTL_MS) {
            return {
                items: hit.items,
                source: 'ai',
                unresolved_count: hit.unresolvedCount,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }
        if (options.tenantDb && validTenantId) {
            try {
                const dbHit = await options.tenantDb.one(
                    persistentCacheRowSchema,
                    `SELECT items, unresolved_count
                     FROM sim_snomed_l2_cache
                     WHERE tenant_id = $1::uuid AND cache_key = $2`,
                    [validTenantId, pairKey],
                );
                if (dbHit && Array.isArray(dbHit.items)) {
                    const parsedItems: ComplaintSnomedItem[] = [];
                    for (const raw of dbHit.items) {
                        const parsed = complaintSnomedItemSchema.safeParse(raw);
                        if (parsed.success) parsedItems.push(parsed.data);
                    }
                    if (parsedItems.length > 0) {
                        l2Cache.set(cacheKey, {
                            cachedAt: Date.now(),
                            items: parsedItems,
                            unresolvedCount: dbHit.unresolved_count,
                        });
                        void options.tenantDb
                            .execute(
                                `UPDATE sim_snomed_l2_cache
                                 SET hit_count = hit_count + 1, updated_at = now()
                                 WHERE tenant_id = $1::uuid AND cache_key = $2`,
                                [validTenantId, pairKey],
                            )
                            .catch(() => {});
                        return {
                            items: parsedItems,
                            source: 'ai',
                            unresolved_count: dbHit.unresolved_count,
                            elapsed_ms: Math.round(performance.now() - started),
                            tool_calls: 0,
                        };
                    }
                }
            } catch {
                // Persistent cache table may not exist on older DBs; proceed to live AI.
            }
        }
    }

    const mirrorAdditional =
        Boolean(chief) && Boolean(additional) && chiefNorm === additionalNorm;
    const effectiveAdditional = mirrorAdditional ? '' : additional;

    const userPrompt = [
        `chief_complaint: ${chief ? JSON.stringify(chief) : '(kosong)'}`,
        `additional_complaint: ${effectiveAdditional ? JSON.stringify(effectiveAdditional) : '(kosong)'}`,
        'Cari kode lewat `healthcare_snomed_finding_search` lalu panggil `suggest_complaint_snomed_codes`.',
    ].join('\n');

    const reasoningEffort =
        options.reasoningEffort !== undefined
            ? options.reasoningEffort
            : process.env.SNOMED_AI_REASONING_EFFORT?.trim() || 'none';

    try {
        const res = await callSnomedRuntime({
            requestOrigin: options.requestOrigin,
            environmentHost: options.environmentHost,
            mcpToolsQuery:
                'healthcare_snomed_finding_search,suggest_complaint_snomed_codes',
            body: {
                message: userPrompt,
                system_prompt: SNOMED_LAYER2_SYSTEM_PROMPT,
                auth: {
                    authorization: options.mcpToken
                        ? `Bearer ${options.mcpToken}`
                        : 'Bearer shell-session',
                    tenant_id: options.tenantId ?? 'default',
                    environment_id: options.environmentId ?? 'demo',
                    ...(options.legalEntityId
                        ? { legal_entity_id: options.legalEntityId }
                        : {}),
                    ...(options.userId ? { user_id: options.userId } : {}),
                    ...(options.environmentHost
                        ? { environment_host: options.environmentHost }
                        : {}),
                },
                max_steps: 4,
                minimal_mode: true,
                stop_after_tool: 'suggest_complaint_snomed_codes',
                ...(reasoningEffort
                    ? { reasoning_effort: reasoningEffort }
                    : {}),
            },
        });

        if (!res || !res.ok) {
            return {
                items: layer1.items,
                source: 'fallback',
                unresolved_count: layer1.unresolved_count,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }

        const rawJson: unknown = await res.json();
        const parsedChat = aiChatResponseSchema.safeParse(rawJson);
        if (!parsedChat.success || !parsedChat.data.ok) {
            return {
                items: layer1.items,
                source: 'fallback',
                unresolved_count: layer1.unresolved_count,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }

        const toolEvents = parsedChat.data.events.filter(
            (ev) => ev.type === 'tool_call_completed',
        );
        const suggestEvents = toolEvents.filter(
            (ev) => ev.tool === 'suggest_complaint_snomed_codes' && ev.ok,
        );
        const lastSuggest = suggestEvents[suggestEvents.length - 1];
        const parsedOutput = lastSuggest
            ? suggestToolOutputSchema.safeParse(lastSuggest.output)
            : null;

        if (!parsedOutput?.success || parsedOutput.data.items.length === 0) {
            return {
                items: layer1.items,
                source: 'fallback',
                unresolved_count: layer1.unresolved_count,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: toolEvents.length,
            };
        }

        const candidateItems: ComplaintSnomedItem[] = [];
        for (const rawItem of parsedOutput.data.items) {
            const checked = complaintSnomedItemSchema.safeParse(rawItem);
            if (checked.success) {
                candidateItems.push(checked.data);
            }
        }

        if (candidateItems.length === 0) {
            return {
                items: layer1.items,
                source: 'fallback',
                unresolved_count: layer1.unresolved_count,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: toolEvents.length,
            };
        }

        // Defense-in-depth: verify every matched and candidate SNOMED CT code directly against local PostgreSQL < 404684003.
        const requestedCodes = Array.from(
            new Set([
                ...candidateItems
                    .filter((i) => i.status === 'matched' && i.snomed_code)
                    .map((i) => i.snomed_code ?? '')
                    .filter(Boolean),
                ...candidateItems.flatMap((i) =>
                    (i.candidates ?? []).map((c) => c.kode),
                ),
            ]),
        );
        const verifiedMap = new Map<string, string>();
        if (requestedCodes.length > 0) {
            const placeholders = requestedCodes
                .map((_, idx) => `$${idx + 1}`)
                .join(', ');
            const dbRows = await db.rows(
                verifiedCodeRowSchema,
                `SELECT kode, preferred_term
                 FROM sim_ref_snomed_finding
                 WHERE kode IN (${placeholders})`,
                requestedCodes,
            );
            for (const r of dbRows) {
                verifiedMap.set(r.kode, r.preferred_term);
            }
        }

        const deduped: ComplaintSnomedItem[] = [];
        const seen = new Set<string>();
        const matchedByFieldCode = new Map<string, ComplaintSnomedItem>();
        let unresolvedCount = 0;

        for (const item of candidateItems) {
            const fieldText =
                item.source_field === 'chief_complaint' ? chief : additional;
            if (!fieldText) continue;
            const literalSpan = isLiteralSpan(fieldText, item.source_span)
                ? item.source_span.trim()
                : fieldText;
            const verifiedCandidates = (item.candidates ?? [])
                .flatMap((c) => {
                    const preferred = verifiedMap.get(c.kode);
                    if (!preferred) return [];
                    const cleanLabel =
                        c.label_id &&
                        c.label_id.trim() !== c.kode &&
                        !/^\d+$/.test(c.label_id.trim())
                            ? c.label_id.trim()
                            : undefined;
                    return [
                        {
                            kode: c.kode,
                            preferred_term: preferred,
                            ...(cleanLabel ? { label_id: cleanLabel } : {}),
                        },
                    ];
                })
                .slice(0, 4);

            if (item.status === 'matched' && item.snomed_code) {
                const canonicalDisplay = verifiedMap.get(item.snomed_code);
                if (!canonicalDisplay) {
                    const fallbackKey = `${item.source_field}:nar:${item.term_id.toLowerCase()}`;
                    if (seen.has(fallbackKey)) continue;
                    seen.add(fallbackKey);
                    deduped.push({
                        ...item,
                        source_span: literalSpan,
                        status: 'narrative_only',
                        snomed_code: null,
                        snomed_display: null,
                        reason: 'Kode SNOMED CT tidak ditemukan di katalog lokal.',
                        method: 'no_candidate_gate',
                        candidates: undefined,
                    });
                    unresolvedCount += 1;
                    continue;
                }
                const lateralityGated = await applyLateralityFidelityGate(
                    {
                        ...item,
                        source_span: literalSpan,
                        snomed_display: canonicalDisplay,
                        method: 'closed_pool_llm',
                        ...(verifiedCandidates.length > 0
                            ? { candidates: verifiedCandidates }
                            : { candidates: undefined }),
                    },
                    fieldText,
                    (q, lim) => searchSnomedFindings(db, q, lim),
                );
                const gated = applyAssertionGroundingGate(
                    applyAnatomicalHallucinationGate(
                        lateralityGated,
                        fieldText,
                    ),
                    fieldText,
                );
                if (gated.status === 'matched' && gated.snomed_code) {
                    const codeKey = `${gated.source_field}:${gated.snomed_code}`;
                    const prev = matchedByFieldCode.get(codeKey);
                    if (prev) {
                        // Never emit conflicting duplicates for the same SNOMED code in the same
                        // field (e.g. "sempat demam ... demam 1 minggu naik turun" must keep one
                        // active `present` Fever chip rather than both `resolved` and `present`).
                        if (
                            prev.assertion !== gated.assertion &&
                            (gated.assertion === 'present' ||
                                (prev.assertion === 'present' &&
                                    gated.assertion === 'resolved'))
                        ) {
                            prev.assertion = gated.assertion;
                            prev.term_id = gated.term_id;
                            prev.source_span = gated.source_span;
                            prev.reason = gated.reason;
                        }
                        continue;
                    }
                    matchedByFieldCode.set(codeKey, gated);
                    deduped.push(gated);
                } else {
                    const key = `${gated.source_field}:rev:${gated.term_id.toLowerCase()}:${gated.status}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    deduped.push(gated);
                    if (gated.status === 'needs_review') unresolvedCount += 1;
                }
            } else {
                const gated = applyAssertionGroundingGate(
                    applyAnatomicalHallucinationGate(
                        {
                            ...item,
                            source_span: literalSpan,
                            snomed_code: null,
                            snomed_display: null,
                            ...(verifiedCandidates.length > 0
                                ? { candidates: verifiedCandidates }
                                : { candidates: undefined }),
                        },
                        fieldText,
                    ),
                    fieldText,
                );
                const key = `${gated.source_field}:nar:${gated.term_id.toLowerCase()}:${gated.status}`;
                if (seen.has(key)) continue;
                seen.add(key);
                deduped.push(gated);
                if (gated.status === 'needs_review') unresolvedCount += 1;
            }
        }

        if (mirrorAdditional && deduped.length > 0) {
            const mirrored = deduped
                .filter((item) => item.source_field === 'chief_complaint')
                .map((item) => ({
                    ...item,
                    source_field: 'additional_complaint' as const,
                }));
            deduped.push(...mirrored);
        }

        if (deduped.length > 0) {
            if (l2Cache.size >= L2_CACHE_MAX) {
                const oldestKey = l2Cache.keys().next().value;
                if (oldestKey !== undefined) l2Cache.delete(oldestKey);
            }
            l2Cache.set(cacheKey, {
                cachedAt: Date.now(),
                items: deduped,
                unresolvedCount,
            });
            if (options.tenantDb && validTenantId) {
                try {
                    await options.tenantDb.execute(
                        `INSERT INTO sim_snomed_l2_cache
                            (tenant_id, cache_key, chief_norm, additional_norm, items, unresolved_count, hit_count, updated_at)
                         VALUES ($1::uuid, $2, $3, $4, $5::jsonb, $6, 1, now())
                         ON CONFLICT (tenant_id, cache_key) DO UPDATE SET
                            items = EXCLUDED.items,
                            unresolved_count = EXCLUDED.unresolved_count,
                            hit_count = sim_snomed_l2_cache.hit_count + 1,
                            updated_at = now()`,
                        [
                            validTenantId,
                            pairKey,
                            chiefNorm,
                            additionalNorm,
                            JSON.stringify(deduped),
                            unresolvedCount,
                        ],
                    );
                } catch {
                    // Ignore persistent cache write failure if table not migrated yet.
                }
            }
        }

        return {
            items: deduped.length > 0 ? deduped : layer1.items,
            source: deduped.length > 0 ? 'ai' : 'fallback',
            unresolved_count: unresolvedCount,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: toolEvents.length,
        };
    } catch {
        return {
            items: layer1.items,
            source: 'fallback',
            unresolved_count: layer1.unresolved_count,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }
}

function domainConfig(domain: SnomedClinicalDomain): {
    searchTool: string;
    table:
        | 'sim_ref_snomed_finding'
        | 'sim_ref_snomed_substance'
        | 'sim_ref_snomed_procedure'
        | 'sim_ref_snomed_body_structure';
    systemPrompt: string;
} {
    switch (domain) {
        case 'personal_history':
            return {
                searchTool: 'healthcare_snomed_finding_search',
                table: 'sim_ref_snomed_finding',
                systemPrompt: [
                    'Spesialis coding SNOMED CT riwayat penyakit pribadi / temuan klinis untuk Rekam Medis Indonesia (`domain: "personal_history"`).',
                    'Aturan:',
                    '1. Ekstrak setiap kondisi medis / penyakit / cedera / riwayat klinis dari teks. Tentukan `assertion`: `present` (penyakit kronis aktif seperti hipertensi/DM/OA), `resolved` (riwayat lampau/pasca tindakan/sembuh seperti riwayat ikterus, riwayat prematur, riwayat stroke lama), `absent` (disangkal), `uncertain` (dugaan).',
                    '2. `term_id` WAJIB frasa Indonesia singkat natural untuk dokter. Singkatan klinis Indonesia: `SNH` = Stroke non-hemoragik ("ischemic stroke"), `SH` = Stroke hemoragik ("cerebral hemorrhage"), `HT` = hipertensi, `DM` = diabetes mellitus, `OA` = osteoarthritis, `ISK` = urinary tract infection.',
                    '3. Terjemahkan kondisi klinis ke istilah Inggris medis (mis. "hypertension", "ischemic stroke", "cerebrovascular accident", "osteoarthritis", "neonatal jaundice", "premature infant") lalu panggil `healthcare_snomed_finding_search` (1 batch call, `limit_per_query: 4`). Dilarang mengarang kode.',
                    '4. Frasa administratif saja (mis. "kontrol ke poli", "RSD Mangusada") tanpa kondisi medis -> `narrative_only` (`snomed_code: null`).',
                    '5. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_clinical_domain_snomed_codes`.',
                ].join('\n'),
            };
        case 'allergy_substance':
            return {
                searchTool: 'healthcare_snomed_substance_search',
                table: 'sim_ref_snomed_substance',
                systemPrompt: [
                    'Spesialis coding SNOMED CT zat/alergen (`Substance`) untuk data alergi Rekam Medis Indonesia (`domain: "allergy_substance"`).',
                    'Aturan:',
                    '1. Ekstrak setiap zat/makanan/obat/lingkungan pemicu alergi (mis. babi/pork, cumi/squid, udang/shrimp, debu/dust, dingin/cold, amoxicillin, paracetamol, telur/egg, susu/milk, ikan/fish, kacang/peanut).',
                    '2. Abaikan slot kosong atau tanda strip seperti `Makanan:-`, `Obat:Tidak Ada`, `Umum:-`. Jika seluruh teks menyatakan tidak ada alergi atau semua slot kosong/strip -> kembalikan 1 item `narrative_only` (`term_id: "Tidak ada alergi"`, `assertion: "absent"`, `snomed_code: null`).',
                    '3. Terjemahkan zat pemicu ke istilah Inggris SNOMED Substance (mis. "pork", "squid", "shrimp", "beef", "dust", "amoxicillin", "seafood") lalu panggil `healthcare_snomed_substance_search` (1 batch call, `limit_per_query: 4`). Dilarang mengarang kode.',
                    '4. `term_id` WAJIB frasa Indonesia singkat natural untuk dokter. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_clinical_domain_snomed_codes`.',
                ].join('\n'),
            };
        case 'education':
            return {
                searchTool: 'healthcare_snomed_procedure_search',
                table: 'sim_ref_snomed_procedure',
                systemPrompt: [
                    'Spesialis coding SNOMED CT edukasi, konseling, & rencana tindak lanjut (`Procedure`) untuk Rekam Medis Indonesia (`domain: "education"`).',
                    'Aturan:',
                    '1. Pecah teks edukasi/KIE/rujukan/kontrol jadi tindakan edukasi atau prosedur atomik (mis. edukasi minum obat teratur -> "medication education", rujuk poli mata -> "referral to ophthalmology service", kontrol luka -> "wound care" / "follow-up visit", minum air hangat / hidrasi -> "dietary education" / "fluid intake education", kontrol ulang -> "follow-up consultation").',
                    '2. Terjemahkan tiap poin ke istilah Inggris SNOMED Procedure lalu panggil `healthcare_snomed_procedure_search` (1 batch call, `limit_per_query: 4`). Dilarang mengarang kode.',
                    '3. Bila ada frasa yang tidak memiliki konsep Procedure yang cocok -> `narrative_only` (`snomed_code: null`).',
                    '4. `term_id` WAJIB frasa Indonesia singkat natural untuk dokter. `assertion` default `present`. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_clinical_domain_snomed_codes`.',
                ].join('\n'),
            };
        case 'body_structure':
            return {
                searchTool: 'healthcare_snomed_body_structure_search',
                table: 'sim_ref_snomed_body_structure',
                systemPrompt: [
                    'Spesialis coding SNOMED CT struktur/lokasi anatomi (`Body structure` < 123037004) untuk Rekam Medis Indonesia (`domain: "body_structure"`).',
                    'Aturan:',
                    '1. Ekstrak setiap lokasi anatomi tubuh (mis. lutut kanan -> "right knee structure", perut kanan bawah -> "right lower quadrant of abdomen", kepala -> "head structure", ulu hati -> "epigastric region structure").',
                    '2. Terjemahkan ke istilah Inggris SNOMED Body structure lalu panggil `healthcare_snomed_body_structure_search` (1 batch call, `limit_per_query: 4`). Dilarang mengarang kode.',
                    '3. `term_id` WAJIB frasa Indonesia singkat natural. `assertion` default `present`. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_clinical_domain_snomed_codes`.',
                ].join('\n'),
            };
        case 'allergy_reaction':
            return {
                searchTool: 'healthcare_snomed_finding_search',
                table: 'sim_ref_snomed_finding',
                systemPrompt: [
                    'Spesialis coding SNOMED CT manifestasi reaksi alergi (`Clinical finding` < 404684003) untuk `AllergyIntolerance.reaction.manifestation` SATUSEHAT (`domain: "allergy_reaction"`).',
                    'Aturan:',
                    '1. Ekstrak setiap manifestasi/reaksi alergi (mis. gatal -> "itching", biduran -> "urticaria", bengkak bibir -> "lip swelling", sesak -> "dyspnea", ruam -> "eruption", syok anafilaksis -> "anaphylaxis").',
                    '2. Terjemahkan ke istilah Inggris SNOMED Finding lalu panggil `healthcare_snomed_finding_search` (1 batch call, `limit_per_query: 4`). Dilarang mengarang kode.',
                    '3. `term_id` WAJIB frasa Indonesia singkat natural. `assertion` default `present`. `source_span` wajib cuplikan literal dari input. Akhiri dengan 1 call `suggest_clinical_domain_snomed_codes`.',
                ].join('\n'),
            };
        default: {
            const exhaustive: never = domain;
            throw new Error(
                `Unsupported SNOMED clinical domain: ${String(exhaustive)}`,
            );
        }
    }
}

const domainGlossaryRowSchema = z.object({
    domain: z.enum([
        'personal_history',
        'allergy_substance',
        'education',
        'body_structure',
        'allergy_reaction',
    ]),
    phrase_id: z.string(),
    term_id: z.string(),
    snomed_code: z.string(),
    snomed_display: z.string(),
    assertion_override: z.enum(clinicalAssertions).nullable(),
    priority: z.coerce.number(),
});

const abbreviationRowSchema = z.object({
    short_form: z.string(),
    expanded_form: z.string(),
});

const domainGlossaryCache = new Map<
    string,
    {
        loadedAt: number;
        compiled: ReturnType<typeof compileDomainGlossary>;
        normalizer: CompiledClinicalNormalizer;
    }
>();

async function loadCompiledDomainGlossary(
    referenceDb: Database,
    tenantDb?: Database,
    tenantId?: string,
): Promise<{
    compiled: ReturnType<typeof compileDomainGlossary>;
    normalizer: CompiledClinicalNormalizer;
}> {
    const validTenantId =
        tenantId && UUID_RE.test(tenantId) ? tenantId : undefined;
    const cacheKey = validTenantId ?? '__global__';
    const cached = domainGlossaryCache.get(cacheKey);
    if (cached && Date.now() - cached.loadedAt < GLOSSARY_TTL_MS) {
        return {
            compiled: cached.compiled,
            normalizer: cached.normalizer,
        };
    }
    try {
        const [rows, abbrRows, complaintPhrases] = await Promise.all([
            referenceDb.rows(
                domainGlossaryRowSchema,
                `SELECT g.domain, g.phrase_id, g.term_id, g.snomed_code,
                        COALESCE(f.preferred_term, s.preferred_term, p.preferred_term, b.preferred_term) AS snomed_display,
                        g.assertion_override, g.priority
                 FROM sim_ref_snomed_domain_glossary g
                 LEFT JOIN sim_ref_snomed_finding f
                   ON g.domain IN ('personal_history', 'allergy_reaction') AND f.kode = g.snomed_code
                 LEFT JOIN sim_ref_snomed_substance s
                   ON g.domain = 'allergy_substance' AND s.kode = g.snomed_code
                 LEFT JOIN sim_ref_snomed_procedure p
                   ON g.domain = 'education' AND p.kode = g.snomed_code
                 LEFT JOIN sim_ref_snomed_body_structure b
                   ON g.domain = 'body_structure' AND b.kode = g.snomed_code
                 WHERE g.active = TRUE
                   AND COALESCE(f.preferred_term, s.preferred_term, p.preferred_term, b.preferred_term) IS NOT NULL
                 ORDER BY g.priority DESC, LENGTH(g.phrase_id) DESC`,
                [],
            ),
            referenceDb
                .rows(
                    abbreviationRowSchema,
                    `SELECT short_form, expanded_form
                     FROM sim_ref_snomed_abbreviation
                     WHERE active = TRUE`,
                    [],
                )
                .catch(() => []),
            referenceDb
                .rows(
                    z.object({ phrase_id: z.string() }),
                    `SELECT phrase_id FROM sim_ref_snomed_id_glossary WHERE active = TRUE`,
                    [],
                )
                .catch(() => []),
        ]);
        let mergedRows = rows;
        if (tenantDb && validTenantId) {
            try {
                const tenantRows = await tenantDb.rows(
                    domainGlossaryRowSchema,
                    `SELECT domain, phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority
                     FROM sim_snomed_tenant_domain_glossary
                     WHERE tenant_id = $1::uuid AND active = TRUE
                     ORDER BY priority DESC, LENGTH(phrase_id) DESC`,
                    [validTenantId],
                );
                if (tenantRows.length > 0) {
                    mergedRows = [...tenantRows, ...rows];
                }
            } catch {
                // Tenant domain glossary table may not exist on older DBs.
            }
        }
        const compiled = compileDomainGlossary(mergedRows);
        const normalizer = compileClinicalNormalizer(abbrRows, [
            ...mergedRows.map((r) => r.phrase_id),
            ...complaintPhrases.map((r) => r.phrase_id),
        ]);
        if (mergedRows.length > 0) {
            domainGlossaryCache.set(cacheKey, {
                loadedAt: Date.now(),
                compiled,
                normalizer,
            });
        }
        return { compiled, normalizer };
    } catch {
        return {
            compiled: compileDomainGlossary([]),
            normalizer: compileClinicalNormalizer([], []),
        };
    }
}

export async function mapClinicalDomainDeterministically(
    referenceDb: Database,
    input: MapClinicalDomainInput,
    options?: {
        tenantDb?: Database;
        tenantId?: string;
    },
): Promise<{
    domain: SnomedClinicalDomain;
    items: ClinicalDomainSnomedItem[];
    suggestions: CrossFieldSuggestion[];
    unresolved_count: number;
    needs_ai: boolean;
    elapsed_ms: number;
}> {
    const started = performance.now();
    const [{ compiled, normalizer }, complaintGlossary, ambiguousMap] =
        await Promise.all([
            loadCompiledDomainGlossary(
                referenceDb,
                options?.tenantDb,
                options?.tenantId,
            ),
            loadCompiledGlossary(
                referenceDb,
                options?.tenantDb,
                options?.tenantId,
            ),
            loadCompiledAmbiguousMap(
                referenceDb,
                input.domain,
                options?.tenantDb,
                options?.tenantId,
            ),
        ]);
    const ambiguousDomainItem = input.text
        ? matchAmbiguousStandaloneDomain(
              input.domain,
              input.text,
              ambiguousMap,
              input.source_field,
          )
        : null;
    if (ambiguousDomainItem) {
        return {
            domain: input.domain,
            items: [ambiguousDomainItem],
            suggestions: [],
            unresolved_count: 0,
            needs_ai: false,
            elapsed_ms: Math.round(performance.now() - started),
        };
    }
    const res = mapClinicalDomainTextWithGlossary(
        input.domain,
        input.text,
        compiled,
        normalizer,
        input.source_field,
    );
    const matchedCount = res.items.filter((i) => i.status === 'matched').length;
    const suggestions =
        input.domain === 'allergy_substance' ||
        input.domain === 'allergy_reaction' ||
        input.domain === 'body_structure'
            ? []
            : detectCrossFieldSuggestions(
                  input.domain,
                  input.text,
                  compiled,
                  normalizer,
                  {
                      complaintGlossary,
                      currentDomainMatchedCount: matchedCount,
                  },
              );
    return {
        domain: input.domain,
        items: res.items,
        suggestions,
        unresolved_count: res.unresolvedCount,
        needs_ai: res.needsAi,
        elapsed_ms: Math.round(performance.now() - started),
    };
}

const domainL2Cache = new Map<
    string,
    {
        cachedAt: number;
        items: ClinicalDomainSnomedItem[];
        unresolvedCount: number;
    }
>();

export async function mapClinicalDomainWithAi(
    db: Database,
    input: MapClinicalDomainInput,
    options: {
        requestOrigin: string;
        tenantDb?: Database;
        tenantId?: string;
        environmentId?: string;
        environmentHost?: string;
        legalEntityId?: string;
        userId?: string;
        mcpToken?: string;
        skipCache?: boolean;
        reasoningEffort?: string | null;
    },
): Promise<{
    domain: SnomedClinicalDomain;
    items: ClinicalDomainSnomedItem[];
    source: 'ai' | 'fallback';
    unresolved_count: number;
    elapsed_ms: number;
    tool_calls: number;
    usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
    };
}> {
    const started = performance.now();
    const text = (input.text ?? '').trim();
    if (!text) {
        return {
            domain: input.domain,
            items: [],
            source: 'fallback',
            unresolved_count: 0,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }

    const layer1 = await mapClinicalDomainDeterministically(db, input, {
        tenantDb: options.tenantDb,
        tenantId: options.tenantId,
    });
    if (!layer1.needs_ai) {
        return {
            domain: input.domain,
            items: layer1.items,
            source: 'ai',
            unresolved_count: 0,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }

    const validTenantId =
        options.tenantId && UUID_RE.test(options.tenantId)
            ? options.tenantId
            : undefined;
    const { normalizer } = await loadCompiledDomainGlossary(db);
    const textNorm = normalizeClinicalText(text, normalizer)
        .toLowerCase()
        .replace(/[^a-z0-9+-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const cacheKey = `${options.tenantId ?? 'default'}||${input.domain}||${textNorm}`;

    if (!options.skipCache) {
        const hit = domainL2Cache.get(cacheKey);
        if (hit && Date.now() - hit.cachedAt < L2_CACHE_TTL_MS) {
            return {
                domain: input.domain,
                items: hit.items,
                source: 'ai',
                unresolved_count: hit.unresolvedCount,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }
        if (options.tenantDb && validTenantId) {
            try {
                const dbHit = await options.tenantDb.one(
                    persistentCacheRowSchema,
                    `SELECT items, unresolved_count
                     FROM sim_snomed_domain_l2_cache
                     WHERE tenant_id = $1::uuid AND domain = $2 AND cache_key = $3`,
                    [validTenantId, input.domain, textNorm],
                );
                if (dbHit && Array.isArray(dbHit.items)) {
                    const parsedItems: ClinicalDomainSnomedItem[] = [];
                    for (const raw of dbHit.items) {
                        const parsed =
                            clinicalDomainSnomedItemSchema.safeParse(raw);
                        if (parsed.success) parsedItems.push(parsed.data);
                    }
                    if (parsedItems.length > 0) {
                        domainL2Cache.set(cacheKey, {
                            cachedAt: Date.now(),
                            items: parsedItems,
                            unresolvedCount: dbHit.unresolved_count,
                        });
                        void options.tenantDb
                            .execute(
                                `UPDATE sim_snomed_domain_l2_cache
                                 SET hit_count = hit_count + 1, updated_at = now()
                                 WHERE tenant_id = $1::uuid AND domain = $2 AND cache_key = $3`,
                                [validTenantId, input.domain, textNorm],
                            )
                            .catch(() => {});
                        return {
                            domain: input.domain,
                            items: parsedItems,
                            source: 'ai',
                            unresolved_count: dbHit.unresolved_count,
                            elapsed_ms: Math.round(performance.now() - started),
                            tool_calls: 0,
                        };
                    }
                }
            } catch {
                // Ignore if cache table not migrated yet.
            }
        }
    }

    const pool = sharedAiRuntimePool();
    if (!pool.configured) {
        return {
            domain: input.domain,
            items: [],
            source: 'fallback',
            unresolved_count: 1,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }

    const cfg = domainConfig(input.domain);

    const userPrompt = [
        `domain: ${input.domain}`,
        `text: ${JSON.stringify(text)}`,
        `Cari kode lewat \`${cfg.searchTool}\` lalu panggil \`suggest_clinical_domain_snomed_codes\`.`,
    ].join('\n');

    const reasoningEffort =
        options.reasoningEffort !== undefined
            ? options.reasoningEffort
            : process.env.SNOMED_AI_REASONING_EFFORT?.trim() || 'none';

    try {
        const res = await callSnomedRuntime({
            requestOrigin: options.requestOrigin,
            environmentHost: options.environmentHost,
            mcpToolsQuery: `${cfg.searchTool},suggest_clinical_domain_snomed_codes`,
            body: {
                message: userPrompt,
                system_prompt: cfg.systemPrompt,
                auth: {
                    authorization: options.mcpToken
                        ? `Bearer ${options.mcpToken}`
                        : 'Bearer shell-session',
                    tenant_id: options.tenantId ?? 'default',
                    environment_id: options.environmentId ?? 'demo',
                    ...(options.legalEntityId
                        ? { legal_entity_id: options.legalEntityId }
                        : {}),
                    ...(options.userId ? { user_id: options.userId } : {}),
                    ...(options.environmentHost
                        ? { environment_host: options.environmentHost }
                        : {}),
                },
                max_steps: 4,
                minimal_mode: true,
                stop_after_tool: 'suggest_clinical_domain_snomed_codes',
                ...(reasoningEffort
                    ? { reasoning_effort: reasoningEffort }
                    : {}),
            },
        });

        if (!res || !res.ok) {
            return {
                domain: input.domain,
                items: [],
                source: 'fallback',
                unresolved_count: 1,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }

        const rawJson: unknown = await res.json();
        const parsedChat = aiChatResponseSchema.safeParse(rawJson);
        if (!parsedChat.success || !parsedChat.data.ok) {
            return {
                domain: input.domain,
                items: [],
                source: 'fallback',
                unresolved_count: 1,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: 0,
            };
        }

        const usageParsed = z
            .object({
                usage: z
                    .object({
                        prompt_tokens: z.coerce.number().default(0),
                        completion_tokens: z.coerce.number().default(0),
                        total_tokens: z.coerce.number().default(0),
                    })
                    .optional(),
            })
            .safeParse(rawJson);

        const toolEvents = parsedChat.data.events.filter(
            (ev) => ev.type === 'tool_call_completed',
        );
        const suggestEvents = toolEvents.filter(
            (ev) => ev.tool === 'suggest_clinical_domain_snomed_codes' && ev.ok,
        );
        const lastSuggest = suggestEvents[suggestEvents.length - 1];
        const parsedOutput = lastSuggest
            ? suggestToolOutputSchema.safeParse(lastSuggest.output)
            : null;

        if (!parsedOutput?.success || parsedOutput.data.items.length === 0) {
            return {
                domain: input.domain,
                items: [],
                source: 'fallback',
                unresolved_count: 1,
                elapsed_ms: Math.round(performance.now() - started),
                tool_calls: toolEvents.length,
                usage: usageParsed.success ? usageParsed.data.usage : undefined,
            };
        }

        const candidateItems: ClinicalDomainSnomedItem[] = [];
        for (const rawItem of parsedOutput.data.items) {
            const checked = clinicalDomainSnomedItemSchema.safeParse(rawItem);
            if (checked.success) {
                candidateItems.push(checked.data);
            }
        }

        const requestedCodes = Array.from(
            new Set([
                ...candidateItems
                    .filter((i) => i.status === 'matched' && i.snomed_code)
                    .map((i) => i.snomed_code ?? '')
                    .filter(Boolean),
                ...candidateItems.flatMap((i) =>
                    (i.candidates ?? []).map((c) => c.kode),
                ),
            ]),
        );
        const verifiedMap = new Map<string, string>();
        if (requestedCodes.length > 0) {
            const placeholders = requestedCodes
                .map((_, idx) => `$${idx + 1}`)
                .join(', ');
            const dbRows = await db.rows(
                verifiedCodeRowSchema,
                `SELECT kode, preferred_term
                 FROM ${cfg.table}
                 WHERE kode IN (${placeholders})`,
                requestedCodes,
            );
            for (const r of dbRows) {
                verifiedMap.set(r.kode, r.preferred_term);
            }
        }

        const deduped: ClinicalDomainSnomedItem[] = [];
        const seen = new Set<string>();
        const lockedSpans = new Set<string>();
        let unresolvedCount = 0;

        // Preserve verified Layer 1 exact glossary matches (e.g. Indonesian drug brands like Antalgin -> Metamizole)
        for (const l1Item of layer1.items) {
            if (l1Item.status !== 'matched' || !l1Item.snomed_code) continue;
            const key = `${input.domain}:${l1Item.snomed_code}:${l1Item.assertion}`;
            if (seen.has(key)) continue;
            seen.add(key);
            lockedSpans.add(l1Item.source_span.toLowerCase().trim());
            deduped.push(l1Item);
        }

        for (const item of candidateItems) {
            const literalSpan = isLiteralSpan(text, item.source_span)
                ? item.source_span.trim()
                : text;

            if (item.status === 'matched' && item.snomed_code) {
                if (lockedSpans.has(literalSpan.toLowerCase())) continue;
                const canonicalDisplay = verifiedMap.get(item.snomed_code);
                if (!canonicalDisplay) {
                    const fallbackKey = `${input.domain}:nar:${item.term_id.toLowerCase()}`;
                    if (seen.has(fallbackKey)) continue;
                    seen.add(fallbackKey);
                    deduped.push({
                        ...item,
                        domain: input.domain,
                        source_span: literalSpan,
                        status: 'narrative_only',
                        snomed_code: null,
                        snomed_display: null,
                        reason: 'Kode SNOMED CT tidak ditemukan di katalog lokal.',
                        method: 'no_candidate_gate',
                    });
                    unresolvedCount += 1;
                    continue;
                }
                const key = `${input.domain}:${item.snomed_code}:${item.assertion}`;
                if (seen.has(key)) continue;
                seen.add(key);
                deduped.push({
                    ...item,
                    domain: input.domain,
                    source_span: literalSpan,
                    snomed_display: canonicalDisplay,
                    method: 'closed_pool_llm',
                });
            } else {
                const verifiedCandidates = (item.candidates ?? [])
                    .flatMap((c) => {
                        const preferred = verifiedMap.get(c.kode);
                        if (!preferred) return [];
                        const cleanLabel =
                            c.label_id &&
                            c.label_id.trim() !== c.kode &&
                            !/^\d+$/.test(c.label_id.trim())
                                ? c.label_id.trim()
                                : undefined;
                        return [
                            {
                                kode: c.kode,
                                preferred_term: preferred,
                                ...(cleanLabel ? { label_id: cleanLabel } : {}),
                            },
                        ];
                    })
                    .slice(0, 4);
                const key = `${input.domain}:nar:${item.term_id.toLowerCase()}:${item.status}`;
                if (seen.has(key)) continue;
                seen.add(key);
                deduped.push({
                    ...item,
                    domain: input.domain,
                    source_span: literalSpan,
                    snomed_code: null,
                    snomed_display: null,
                    ...(verifiedCandidates.length > 0
                        ? { candidates: verifiedCandidates }
                        : { candidates: undefined }),
                });
                if (item.status === 'needs_review') unresolvedCount += 1;
            }
        }

        if (deduped.length > 0) {
            if (domainL2Cache.size >= L2_CACHE_MAX) {
                const oldestKey = domainL2Cache.keys().next().value;
                if (oldestKey !== undefined) domainL2Cache.delete(oldestKey);
            }
            domainL2Cache.set(cacheKey, {
                cachedAt: Date.now(),
                items: deduped,
                unresolvedCount,
            });
            if (options.tenantDb && validTenantId) {
                try {
                    await options.tenantDb.execute(
                        `INSERT INTO sim_snomed_domain_l2_cache
                            (tenant_id, domain, cache_key, text_norm, items, unresolved_count, hit_count, updated_at)
                         VALUES ($1::uuid, $2, $3, $4, $5::jsonb, $6, 1, now())
                         ON CONFLICT (tenant_id, domain, cache_key) DO UPDATE SET
                            items = EXCLUDED.items,
                            unresolved_count = EXCLUDED.unresolved_count,
                            hit_count = sim_snomed_domain_l2_cache.hit_count + 1,
                            updated_at = now()`,
                        [
                            validTenantId,
                            input.domain,
                            textNorm,
                            textNorm,
                            JSON.stringify(deduped),
                            unresolvedCount,
                        ],
                    );
                } catch {
                    // Ignore cache write error if table not migrated yet.
                }
            }
        }

        return {
            domain: input.domain,
            items: deduped.length > 0 ? deduped : layer1.items,
            source: deduped.length > 0 ? 'ai' : 'fallback',
            unresolved_count: unresolvedCount,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: toolEvents.length,
            usage: usageParsed.success ? usageParsed.data.usage : undefined,
        };
    } catch {
        return {
            domain: input.domain,
            items: layer1.items,
            source: 'fallback',
            unresolved_count: layer1.unresolved_count,
            elapsed_ms: Math.round(performance.now() - started),
            tool_calls: 0,
        };
    }
}
