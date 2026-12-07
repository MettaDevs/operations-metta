import { z } from 'zod';
import type { Bind, Database } from '@core/platform/database/index.ts';
import {
    clinicIcd10PriorSchema,
    clinicNotePatternSchema,
    patientHistoryDiagnosisSchema,
    snomedEducationPhraseSchema,
    type ClinicIcd10Prior,
    type ClinicNotePattern,
    type ClinicPatternBundle,
    type PatientHistoryDiagnosis,
    type RawClinicalCase,
    type SnomedEducationPhrase,
} from './clinic-patterns.schema.ts';
import {
    aggregateClinicPatterns,
    BoundedLruCache,
    normalizeSectionKey,
    normalizeSymptomKey,
} from './clinic-patterns.scoring.ts';

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const icd10PriorCache = new BoundedLruCache<ClinicIcd10Prior[]>({
    maxEntries: 512,
    ttlMs: 300_000,
});

const notePatternCache = new BoundedLruCache<ClinicNotePattern[]>({
    maxEntries: 512,
    ttlMs: 300_000,
});

const educationGlossaryCache = new BoundedLruCache<SnomedEducationPhrase[]>({
    maxEntries: 256,
    ttlMs: 300_000,
});

export function invalidateClinicPatternCaches(tenantId: string): void {
    const prefix = `${tenantId}|`;
    icd10PriorCache.invalidatePrefix(prefix);
    notePatternCache.invalidatePrefix(prefix);
    educationGlossaryCache.invalidatePrefix(prefix);
}

export async function lookupClinicIcd10Priors(
    db: Database,
    tenantId: string,
    sectionName: string | null | undefined,
    symptomKeys: string[],
): Promise<ClinicIcd10Prior[]> {
    if (!UUID_RE.test(tenantId)) return [];
    const sectionKey = normalizeSectionKey(sectionName);
    const cleanKeys = Array.from(
        new Set(symptomKeys.map(normalizeSymptomKey).filter(Boolean)),
    ).slice(0, 8);
    if (cleanKeys.length === 0) return [];

    const cacheKey = `${tenantId}|${sectionKey}|${cleanKeys.slice().sort().join(',')}`;
    return icd10PriorCache.getOrLoad(cacheKey, async () => {
        const placeholders = cleanKeys
            .map((_, idx) => `$${idx + 4}`)
            .join(', ');
        const params: Bind[] = [tenantId, sectionKey, '*', ...cleanKeys];
        try {
            return await db.rows(
                clinicIcd10PriorSchema,
                `SELECT section_key, symptom_key, icd10_code, icd10_name,
                        support_count, total_for_key, wilson_score, recency_weight,
                        last_seen_at::text AS last_seen_at
                 FROM sim_ai_clinic_icd10_prior
                 WHERE tenant_id = $1::uuid
                   AND section_key IN ($2, $3)
                   AND symptom_key IN (${placeholders})
                 ORDER BY CASE WHEN section_key = $2 THEN 0 ELSE 1 END,
                          wilson_score DESC,
                          support_count DESC
                 LIMIT 25`,
                params,
            );
        } catch {
            // Table may not exist yet on older unmigrated databases.
            return [];
        }
    });
}

export async function lookupClinicNotePatterns(
    db: Database,
    tenantId: string,
    sectionName: string | null | undefined,
    triggerKeys: string[],
): Promise<ClinicNotePattern[]> {
    if (!UUID_RE.test(tenantId)) return [];
    const sectionKey = normalizeSectionKey(sectionName);
    const cleanTriggers = Array.from(
        new Set(triggerKeys.map(normalizeSymptomKey).filter(Boolean)),
    ).slice(0, 8);
    if (cleanTriggers.length === 0) return [];

    const cacheKey = `${tenantId}|${sectionKey}|${cleanTriggers.slice().sort().join(',')}`;
    return notePatternCache.getOrLoad(cacheKey, async () => {
        const placeholders = cleanTriggers
            .map((_, idx) => `$${idx + 4}`)
            .join(', ');
        const params: Bind[] = [tenantId, sectionKey, '*', ...cleanTriggers];
        try {
            return await db.rows(
                clinicNotePatternSchema,
                `SELECT section_key, note_kind, trigger_key, canonical_text,
                        snomed_code, snomed_display, support_count, recency_weight,
                        last_seen_at::text AS last_seen_at
                 FROM sim_ai_clinic_note_pattern
                 WHERE tenant_id = $1::uuid
                   AND section_key IN ($2, $3)
                   AND trigger_key IN (${placeholders})
                 ORDER BY CASE WHEN section_key = $2 THEN 0 ELSE 1 END,
                          support_count DESC,
                          recency_weight DESC
                 LIMIT 20`,
                params,
            );
        } catch {
            return [];
        }
    });
}

const UPSERT_BATCH_SIZE = 100;

export async function upsertClinicPatterns(
    db: Database,
    tenantId: string,
    bundle: ClinicPatternBundle,
): Promise<void> {
    if (!UUID_RE.test(tenantId)) return;

    for (let i = 0; i < bundle.icd10Priors.length; i += UPSERT_BATCH_SIZE) {
        const batch = bundle.icd10Priors.slice(i, i + UPSERT_BATCH_SIZE);
        const tuples: string[] = [];
        const params: Bind[] = [tenantId];
        for (const prior of batch) {
            const base = params.length + 1;
            tuples.push(
                `($1::uuid, $${base}, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::timestamptz, now())`,
            );
            params.push(
                prior.section_key,
                prior.symptom_key,
                prior.icd10_code,
                prior.icd10_name,
                prior.support_count,
                prior.total_for_key,
                prior.wilson_score,
                prior.recency_weight,
                prior.last_seen_at,
            );
        }
        await db.execute(
            `INSERT INTO sim_ai_clinic_icd10_prior (
                 tenant_id, section_key, symptom_key, icd10_code, icd10_name,
                 support_count, total_for_key, wilson_score, recency_weight,
                 last_seen_at, updated_at
             )
             VALUES ${tuples.join(', ')}
             ON CONFLICT (tenant_id, section_key, symptom_key, icd10_code)
             DO UPDATE SET
                 icd10_name = EXCLUDED.icd10_name,
                 support_count = EXCLUDED.support_count,
                 total_for_key = EXCLUDED.total_for_key,
                 wilson_score = EXCLUDED.wilson_score,
                 recency_weight = EXCLUDED.recency_weight,
                 last_seen_at = EXCLUDED.last_seen_at,
                 updated_at = now()`,
            params,
        );
    }

    for (let i = 0; i < bundle.notePatterns.length; i += UPSERT_BATCH_SIZE) {
        const batch = bundle.notePatterns.slice(i, i + UPSERT_BATCH_SIZE);
        const tuples: string[] = [];
        const params: Bind[] = [tenantId];
        for (const pattern of batch) {
            const base = params.length + 1;
            tuples.push(
                `($1::uuid, $${base}, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::timestamptz, now())`,
            );
            params.push(
                pattern.section_key,
                pattern.note_kind,
                pattern.trigger_key,
                pattern.canonical_text,
                pattern.snomed_code,
                pattern.snomed_display,
                pattern.support_count,
                pattern.recency_weight,
                pattern.last_seen_at,
            );
        }
        await db.execute(
            `INSERT INTO sim_ai_clinic_note_pattern (
                 tenant_id, section_key, note_kind, trigger_key, canonical_text,
                 snomed_code, snomed_display, support_count, recency_weight,
                 last_seen_at, updated_at
             )
             VALUES ${tuples.join(', ')}
             ON CONFLICT (tenant_id, section_key, note_kind, trigger_key, canonical_text)
             DO UPDATE SET
                 snomed_code = COALESCE(EXCLUDED.snomed_code, sim_ai_clinic_note_pattern.snomed_code),
                 snomed_display = COALESCE(EXCLUDED.snomed_display, sim_ai_clinic_note_pattern.snomed_display),
                 support_count = EXCLUDED.support_count,
                 recency_weight = EXCLUDED.recency_weight,
                 last_seen_at = EXCLUDED.last_seen_at,
                 updated_at = now()`,
            params,
        );
    }

    invalidateClinicPatternCaches(tenantId);
}

export async function loadSnomedEducationGlossaryPhrases(
    referenceDb: Database,
    tenantDb: Database,
    tenantId: string,
    limit = 25,
): Promise<SnomedEducationPhrase[]> {
    const safeLimit = Math.min(60, Math.max(1, limit));
    const validTenant = UUID_RE.test(tenantId) ? tenantId : '__global__';
    const cacheKey = `${validTenant}|${safeLimit}`;

    return educationGlossaryCache.getOrLoad(cacheKey, async () => {
        let globalRows: SnomedEducationPhrase[] = [];
        try {
            globalRows = await referenceDb.rows(
                snomedEducationPhraseSchema,
                `SELECT g.phrase_id, g.term_id, g.snomed_code,
                        p.preferred_term AS snomed_display, g.priority
                 FROM sim_ref_snomed_domain_glossary g
                 JOIN sim_ref_snomed_procedure p
                   ON p.kode = g.snomed_code
                 WHERE g.domain = 'education'
                   AND g.active = TRUE
                 ORDER BY g.priority DESC, LENGTH(g.phrase_id) ASC
                 LIMIT $1`,
                [safeLimit],
            );
        } catch {
            globalRows = [];
        }

        let tenantRows: SnomedEducationPhrase[] = [];
        if (validTenant !== '__global__') {
            try {
                tenantRows = await tenantDb.rows(
                    snomedEducationPhraseSchema,
                    `SELECT phrase_id, term_id, snomed_code, snomed_display, priority
                     FROM sim_snomed_tenant_domain_glossary
                     WHERE tenant_id = $1::uuid
                       AND domain = 'education'
                       AND active = TRUE
                     ORDER BY priority DESC, LENGTH(phrase_id) ASC
                     LIMIT $2`,
                    [validTenant, safeLimit],
                );
            } catch {
                tenantRows = [];
            }
        }

        const merged: SnomedEducationPhrase[] = [];
        const seen = new Set<string>();
        for (const row of [...tenantRows, ...globalRows]) {
            const key = row.phrase_id.trim().toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            merged.push(row);
            if (merged.length >= safeLimit) break;
        }
        return merged;
    });
}

export async function lookupPatientHistoryDiagnoses(
    db: Database,
    tenantId: string,
    pasienId: string | null | undefined,
    limit = 30,
): Promise<PatientHistoryDiagnosis[]> {
    if (!UUID_RE.test(tenantId) || !pasienId || !UUID_RE.test(pasienId)) {
        return [];
    }
    const safeLimit = Math.min(50, Math.max(1, limit));
    try {
        return await db.rows(
            patientHistoryDiagnosisSchema,
            `SELECT i.kode AS icd10_code,
                    i.nama AS icd10_name,
                    sec.nama AS section_name,
                    pr.keluhan_utama AS chief_complaint,
                    r.tanggal::text AS observed_at
             FROM sim_tr_pemeriksaan pr
             JOIN sim_tr_registrasi r
               ON r.tenant_id = pr.tenant_id AND r.id = pr.registrasi_id
             JOIN sim_tr_pemeriksaan_diagnosa d
               ON d.tenant_id = pr.tenant_id AND d.pemeriksaan_id = pr.id
             JOIN sim_m_icd10 i
               ON i.tenant_id = d.tenant_id AND i.id = d.icd10_id
             LEFT JOIN sim_tr_registrasi_tujuan rt
               ON rt.tenant_id = r.tenant_id
              AND rt.registrasi_id = r.id
              AND rt.urutan = 1
              AND rt.deleted_at IS NULL
             LEFT JOIN sim_m_section sec
               ON sec.tenant_id = rt.tenant_id AND sec.id = rt.section_id
             WHERE pr.tenant_id = $1::uuid
               AND pr.pasien_id = $2::uuid
               AND pr.deleted_at IS NULL
               AND r.deleted_at IS NULL
               AND d.deleted_at IS NULL
             ORDER BY r.tanggal DESC, pr.created_at DESC
             LIMIT $3`,
            [tenantId, pasienId, safeLimit],
        );
    } catch {
        return [];
    }
}

const refreshSourceRowSchema = z.object({
    section_name: z.string().nullable(),
    chief_complaint: z.string().nullable(),
    additional_complaint: z.string().nullable(),
    icd10_code: z.string(),
    icd10_name: z.string(),
    education: z.string().nullable(),
    plan: z.string().nullable(),
    nursing_care: z.string().nullable(),
    nursing_actions: z.string().nullable(),
    observed_at: z.string(),
});

const tenantRefreshLastRun = new Map<string, number>();
const tenantRefreshInFlight = new Set<string>();
const MAX_TENANT_REFRESH_TRACKED = 512;

export async function refreshTenantClinicPatterns(
    db: Database,
    tenantId: string,
    options?: { lookbackDays?: number; minSupport?: number; maxRows?: number },
): Promise<{ icd10Count: number; noteCount: number }> {
    if (!UUID_RE.test(tenantId)) return { icd10Count: 0, noteCount: 0 };
    const lookbackDays = Math.min(
        365,
        Math.max(7, options?.lookbackDays ?? 180),
    );
    const maxRows = Math.min(10_000, Math.max(100, options?.maxRows ?? 5_000));
    const rows = await db.rows(
        refreshSourceRowSchema,
        `SELECT sec.nama AS section_name,
                pr.keluhan_utama AS chief_complaint,
                pr.keluhan_tambahan AS additional_complaint,
                i.kode AS icd10_code,
                i.nama AS icd10_name,
                pl.edukasi AS education,
                pl.rencana AS plan,
                pl.deskripsi_askep AS nursing_care,
                pl.tindakan_keperawatan AS nursing_actions,
                r.tanggal::text AS observed_at
         FROM sim_tr_pemeriksaan pr
         JOIN sim_tr_registrasi r
           ON r.tenant_id = pr.tenant_id AND r.id = pr.registrasi_id
         JOIN sim_tr_pemeriksaan_diagnosa d
           ON d.tenant_id = pr.tenant_id AND d.pemeriksaan_id = pr.id
         JOIN sim_m_icd10 i
           ON i.tenant_id = d.tenant_id AND i.id = d.icd10_id
         LEFT JOIN sim_tr_registrasi_tujuan rt
           ON rt.tenant_id = r.tenant_id
          AND rt.registrasi_id = r.id
          AND rt.urutan = 1
          AND rt.deleted_at IS NULL
         LEFT JOIN sim_m_section sec
           ON sec.tenant_id = rt.tenant_id AND sec.id = rt.section_id
         LEFT JOIN sim_tr_pemeriksaan_lainnya pl
           ON pl.tenant_id = pr.tenant_id
          AND pl.pemeriksaan_id = pr.id
          AND pl.deleted_at IS NULL
         WHERE pr.tenant_id = $1::uuid
           AND pr.deleted_at IS NULL
           AND r.deleted_at IS NULL
           AND d.deleted_at IS NULL
           AND r.tanggal >= CURRENT_DATE - ($2::int * INTERVAL '1 day')
         ORDER BY r.tanggal DESC, pr.created_at DESC
         LIMIT $3`,
        [tenantId, lookbackDays, maxRows],
    );
    if (rows.length === 0) return { icd10Count: 0, noteCount: 0 };

    const cases: RawClinicalCase[] = rows.map((row) => {
        const rawComplaints = [row.chief_complaint, row.additional_complaint]
            .filter((v): v is string => Boolean(v && v.trim()))
            .join(', ');
        const symptomKeys = rawComplaints
            .split(/[,;\n/+]+/)
            .map((part) => part.trim())
            .filter((part) => part.length >= 3)
            .slice(0, 6);
        return {
            section_name: row.section_name,
            symptom_keys:
                symptomKeys.length > 0 ? symptomKeys : [row.icd10_code],
            icd10_code: row.icd10_code,
            icd10_name: row.icd10_name,
            education: row.education,
            plan: row.plan,
            nursing_care: row.nursing_care,
            nursing_actions: row.nursing_actions,
            observed_at: row.observed_at,
        };
    });

    const bundle = aggregateClinicPatterns(cases, {
        minSupport: options?.minSupport ?? 2,
    });
    await upsertClinicPatterns(db, tenantId, bundle);
    return {
        icd10Count: bundle.icd10Priors.length,
        noteCount: bundle.notePatterns.length,
    };
}

/**
 * Menjadwalkan pembaruan prior klinik secara asinkron tanpa menahan respons HTTP.
 * Dibatasi maksimal 1x per cooldownMs per tenant (bawaan 10 menit) agar aman untuk 100+ tenant.
 */
export function scheduleTenantClinicPatternsRefresh(
    db: Database,
    tenantId: string,
    cooldownMs = 600_000,
): void {
    if (!UUID_RE.test(tenantId)) return;
    const now = Date.now();
    const last = tenantRefreshLastRun.get(tenantId) ?? 0;
    if (now - last < cooldownMs || tenantRefreshInFlight.has(tenantId)) {
        return;
    }
    if (tenantRefreshLastRun.size >= MAX_TENANT_REFRESH_TRACKED) {
        const oldest = tenantRefreshLastRun.keys().next().value;
        if (oldest) tenantRefreshLastRun.delete(oldest);
    }
    tenantRefreshLastRun.set(tenantId, now);
    tenantRefreshInFlight.add(tenantId);
    void refreshTenantClinicPatterns(db, tenantId)
        .catch(() => {
            // Kegagalan refresh latar tidak boleh memengaruhi transaksi klinis.
        })
        .finally(() => {
            tenantRefreshInFlight.delete(tenantId);
        });
}
