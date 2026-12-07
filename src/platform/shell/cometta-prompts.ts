import type { ShellData } from './api.ts';

export type PromptIntentId =
    | 'exam_fill_lainnya_icd'
    | 'exam_compare_history'
    | 'exam_map_snomed'
    | 'exam_queue_today'
    | 'exam_medical_record_guide'
    | 'visit_schedule_today'
    | 'pharmacy_pending_rx'
    | 'pharmacy_dispense_excel'
    | 'pharmacy_otc_summary'
    | 'billing_daily_total'
    | 'billing_compare_yesterday'
    | 'billing_excel_recap'
    | 'billing_unpaid_bills'
    | 'inventory_stock_summary'
    | 'purchasing_open_po'
    | 'vendor_due_invoices'
    | 'general_ap_flow'
    | 'general_explain_screen';

const PROMPT_INTENT_ID_SET: ReadonlySet<string> = new Set<PromptIntentId>([
    'exam_fill_lainnya_icd',
    'exam_compare_history',
    'exam_map_snomed',
    'exam_queue_today',
    'exam_medical_record_guide',
    'visit_schedule_today',
    'pharmacy_pending_rx',
    'pharmacy_dispense_excel',
    'pharmacy_otc_summary',
    'billing_daily_total',
    'billing_compare_yesterday',
    'billing_excel_recap',
    'billing_unpaid_bills',
    'inventory_stock_summary',
    'purchasing_open_po',
    'vendor_due_invoices',
    'general_ap_flow',
    'general_explain_screen',
]);

export function isPromptIntentId(value: string): value is PromptIntentId {
    return PROMPT_INTENT_ID_SET.has(value);
}

export type BehaviourSignalKind = 'send' | 'accept' | 'reject';

export type PromptHabitBucket = {
    key: string;
    routeGroup: string;
    label: string;
    isCatalog: boolean;
    intentId?: PromptIntentId;
    tokens: string[];
    uses: number;
    accepts: number;
    rejects: number;
    lastUsedAt: number;
};

export type ActiveFormContext = {
    hasChiefComplaint?: boolean;
    hasEmptyLainnya?: boolean;
    hasEmptyDiagnoses?: boolean;
};

type PromptCandidate = {
    intentId: PromptIntentId;
    text: string;
    requiresPathPrefix?: string;
    requiresArea?: string;
    routePrefixes?: string[];
};

const PROMPT_CATALOG: PromptCandidate[] = [
    // Klinis / Pemeriksaan
    {
        intentId: 'exam_fill_lainnya_icd',
        text: 'Lengkapi bagian Lainnya dan sarankan ICD-10 dari keluhan di layar',
        requiresArea: 'healthcare',
        requiresPathPrefix: '/healthcare/examination',
        routePrefixes: ['/healthcare/examination'],
    },
    {
        intentId: 'exam_compare_history',
        text: 'Bandingkan riwayat keluhan, diagnosa, dan obat kunjungan sebelumnya',
        requiresArea: 'healthcare',
        requiresPathPrefix: '/healthcare/examination',
        routePrefixes: ['/healthcare/examination'],
    },
    {
        intentId: 'exam_map_snomed',
        text: 'Carikan kode SNOMED yang sesuai untuk keluhan pasien',
        requiresArea: 'healthcare',
        requiresPathPrefix: '/healthcare/examination',
        routePrefixes: ['/healthcare/examination'],
    },
    {
        intentId: 'exam_queue_today',
        text: 'Berapa pasien dalam antrean pemeriksaan hari ini?',
        requiresArea: 'healthcare',
        requiresPathPrefix: '/healthcare/examination',
        routePrefixes: ['/healthcare/examination', '/healthcare'],
    },
    {
        intentId: 'visit_schedule_today',
        text: 'Cek jumlah kunjungan pasien & jadwal praktik hari ini',
        requiresArea: 'healthcare',
        requiresPathPrefix: '/healthcare/visits',
        routePrefixes: ['/healthcare/visits', '/healthcare'],
    },
    {
        intentId: 'exam_medical_record_guide',
        text: 'Bagaimana aturan penulisan catatan medis yang baik?',
        requiresArea: 'healthcare',
        routePrefixes: ['/healthcare'],
    },
    // Farmasi
    {
        intentId: 'pharmacy_pending_rx',
        text: 'Resep apa saja yang masih menunggu disiapkan?',
        requiresArea: 'pharmacy',
        requiresPathPrefix: '/pharmacy/dispensing',
        routePrefixes: ['/pharmacy/dispensing', '/pharmacy'],
    },
    {
        intentId: 'pharmacy_dispense_excel',
        text: 'Buat rekap penyerahan obat hari ini dalam Excel (.xlsx)',
        requiresArea: 'pharmacy',
        routePrefixes: ['/pharmacy'],
    },
    {
        intentId: 'pharmacy_otc_summary',
        text: 'Cek ringkasan penjualan obat bebas (OTC) hari ini',
        requiresArea: 'pharmacy',
        requiresPathPrefix: '/pharmacy/otc',
        routePrefixes: ['/pharmacy/otc', '/pharmacy'],
    },
    // Kasir & Keuangan
    {
        intentId: 'billing_daily_total',
        text: 'Berapa total omzet & pembayaran kasir hari ini?',
        requiresArea: 'billing',
        routePrefixes: ['/billing'],
    },
    {
        intentId: 'billing_compare_yesterday',
        text: 'Bandingkan pembayaran kasir hari ini dan kemarin',
        requiresArea: 'billing',
        routePrefixes: ['/billing'],
    },
    {
        intentId: 'billing_excel_recap',
        text: 'Buat rekap transaksi kasir hari ini dalam Excel (.xlsx)',
        requiresArea: 'billing',
        routePrefixes: ['/billing'],
    },
    {
        intentId: 'billing_unpaid_bills',
        text: 'Tagihan pasien mana saja yang masih menunggu pembayaran?',
        requiresArea: 'billing',
        routePrefixes: ['/billing'],
    },
    // Persediaan, Pembelian, Vendor
    {
        intentId: 'inventory_stock_summary',
        text: 'Tampilkan ringkasan stok barang per lokasi saat ini',
        requiresPathPrefix: '/sysadmin/inventory',
        routePrefixes: ['/sysadmin/inventory'],
    },
    {
        intentId: 'purchasing_open_po',
        text: 'Purchase order mana saja yang statusnya masih terbuka?',
        requiresPathPrefix: '/sysadmin/purchasing',
        routePrefixes: ['/sysadmin/purchasing'],
    },
    {
        intentId: 'vendor_due_invoices',
        text: 'Cek faktur vendor yang mendekati jatuh tempo',
        requiresPathPrefix: '/sysadmin/vendor',
        routePrefixes: ['/sysadmin/vendor', '/sysadmin/purchasing'],
    },
    // Pengetahuan umum (0 token blokir, aman untuk semua peran)
    {
        intentId: 'general_ap_flow',
        text: 'Apa itu AP dan alur pencatatannya?',
    },
    {
        intentId: 'general_explain_screen',
        text: 'Bantu jelaskan fungsi layar yang sedang saya buka',
    },
];

const STOPWORDS = new Set([
    'tolong',
    'coba',
    'bisa',
    'dong',
    'ya',
    'yang',
    'dan',
    'atau',
    'di',
    'ke',
    'dari',
    'ini',
    'itu',
    'saya',
    'gw',
    'gue',
    'aku',
    'untuk',
    'buat',
    'kasih',
    'kasi',
    'sama',
    'dengan',
    'pada',
    'ada',
    'apa',
    'saja',
    'aja',
    'juga',
    'nya',
    'yaa',
]);

const MAX_HABIT_BUCKETS = 40;
const HABIT_HALF_LIFE_DAYS = 14;
const CUSTOM_MERGE_JACCARD_THRESHOLD = 0.55;

export function routeGroupOf(pathname: string): string {
    const clean = pathname.trim().toLowerCase();
    const parts = clean.split('/').filter(Boolean);
    if (parts.length === 0) return 'root';
    if (parts.length === 1) return parts[0] ?? 'root';
    return `${parts[0]}:${parts[1]}`;
}

export function extractSemanticTokens(raw: string): string[] {
    const normalized = raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!normalized) return [];
    const unique = new Set<string>();
    for (const token of normalized.split(' ')) {
        if (token.length < 2 || STOPWORDS.has(token)) continue;
        unique.add(token);
    }
    return Array.from(unique).sort();
}

export function tokenJaccard(
    a: readonly string[],
    b: readonly string[],
): number {
    if (a.length === 0 || b.length === 0) return 0;
    const setA = new Set(a);
    let intersection = 0;
    for (const tok of b) {
        if (setA.has(tok)) intersection += 1;
    }
    const union = setA.size + b.length - intersection;
    return union > 0 ? intersection / union : 0;
}

export function containsLikelyPii(raw: string): boolean {
    if (/\b\d{2}\.\d{2}\.\d{2}\b/.test(raw)) return true;
    if (/\b[a-z]\d\.\d{2}\.\d{2}\.\d{2}\b/i.test(raw)) return true;
    if (/\b(?:k1|kcd|kcs|reg|ksr)[-#][a-z0-9#_-]{4,}\b/i.test(raw)) return true;
    if (/\b\d{10,16}\b/.test(raw)) return true;
    if (/\b(?:\+62|08)\d{7,12}\b/.test(raw)) return true;
    return false;
}

/**
 * Mengelompokkan prompt bebas user ke intent kanonik sehingga variasi parafrase
 * ("isi askep + icd", "lengkapi lainnya dan icd 10", dll.) tetap menumpuk bobot
 * ke intent yang sama tanpa mensyaratkan teks 1:1.
 */
export function classifyPromptIntent(rawText: string): {
    key: string;
    label: string;
    isCatalog: boolean;
    intentId?: PromptIntentId;
    tokens: string[];
} | null {
    const trimmed = rawText.trim();
    if (trimmed.length < 4) return null;
    const lower = trimmed.toLowerCase();
    const tokens = extractSemanticTokens(trimmed);

    const matchCatalog = (intentId: PromptIntentId) => {
        const entry = PROMPT_CATALOG.find((c) => c.intentId === intentId);
        return {
            key: `intent:${intentId}`,
            label: entry?.text ?? trimmed,
            isCatalog: true,
            intentId,
            tokens,
        };
    };

    const mentionsLainnyaOrAskep =
        /\b(lainnya|askep|edukasi|rencana|kie|observasi|biopsikososial|tindakan keperawatan|lengkapi field|isi field|isiin|isi bagian)\b/.test(
            lower,
        );
    const mentionsIcd = /\b(icd|icd-?10|icd-?x|diagnosa|diagnosis)\b/.test(
        lower,
    );
    const mentionsHistory =
        /\b(riwayat|histori|history|sebelumnya|kunjungan lalu|bandingkan|bandingin|progres|perkembangan)\b/.test(
            lower,
        );
    const mentionsSnomed = /\b(snomed|petakan|mapping|kode keluhan)\b/.test(
        lower,
    );

    if (mentionsLainnyaOrAskep || (mentionsIcd && !mentionsHistory)) {
        return matchCatalog('exam_fill_lainnya_icd');
    }
    if (mentionsHistory && !/\b(kasir|pembayaran|omzet)\b/.test(lower)) {
        return matchCatalog('exam_compare_history');
    }
    if (mentionsSnomed) {
        return matchCatalog('exam_map_snomed');
    }
    if (
        /\b(antrean|antrian)\b/.test(lower) &&
        /\b(poli|periksa|pasien|hari ini)\b/.test(lower)
    ) {
        return matchCatalog('exam_queue_today');
    }
    if (/\b(jadwal praktik|jumlah kunjungan)\b/.test(lower)) {
        return matchCatalog('visit_schedule_today');
    }
    if (
        /\b(resep|farmasi)\b/.test(lower) &&
        /\b(menunggu|belum|antre|siap)\b/.test(lower)
    ) {
        return matchCatalog('pharmacy_pending_rx');
    }
    if (
        /\b(penyerahan obat|rekap obat)\b/.test(lower) &&
        /\b(excel|xlsx)\b/.test(lower)
    ) {
        return matchCatalog('pharmacy_dispense_excel');
    }
    if (/\b(otc|obat bebas)\b/.test(lower)) {
        return matchCatalog('pharmacy_otc_summary');
    }
    if (
        /\b(kasir|pembayaran|omzet)\b/.test(lower) &&
        /\b(kemarin|banding)\b/.test(lower)
    ) {
        return matchCatalog('billing_compare_yesterday');
    }
    if (
        /\b(kasir|transaksi)\b/.test(lower) &&
        /\b(excel|xlsx|rekap)\b/.test(lower)
    ) {
        return matchCatalog('billing_excel_recap');
    }
    if (/\b(tagihan|belum lunas|belum bayar|piutang)\b/.test(lower)) {
        return matchCatalog('billing_unpaid_bills');
    }
    if (/\b(omzet|pembayaran kasir|pendapatan)\b/.test(lower)) {
        return matchCatalog('billing_daily_total');
    }
    if (/\b(stok|persediaan)\b/.test(lower)) {
        return matchCatalog('inventory_stock_summary');
    }
    if (/\b(purchase order|\bpo\b)\b/.test(lower)) {
        return matchCatalog('purchasing_open_po');
    }
    if (/\b(faktur|vendor|jatuh tempo)\b/.test(lower)) {
        return matchCatalog('vendor_due_invoices');
    }
    if (/\b(jelaskan layar|fungsi layar)\b/.test(lower)) {
        return matchCatalog('general_explain_screen');
    }

    if (
        trimmed.length > 90 ||
        containsLikelyPii(trimmed) ||
        tokens.length < 2
    ) {
        return null;
    }

    return {
        key: `custom:${tokens.slice(0, 6).join('_')}`,
        label: trimmed,
        isCatalog: false,
        tokens,
    };
}

export function scoreHabitBucket(
    bucket: PromptHabitBucket,
    nowMs = Date.now(),
): number {
    const raw =
        Math.log1p(Math.max(0, bucket.uses)) +
        1.4 * Math.max(0, bucket.accepts) -
        1.6 * Math.max(0, bucket.rejects);
    const ageDays = Math.max(0, (nowMs - bucket.lastUsedAt) / 86_400_000);
    const decay = Math.exp((-Math.LN2 * ageDays) / HABIT_HALF_LIFE_DAYS);
    return Number((raw * decay).toFixed(4));
}

export function recordBehaviourSignal(
    habits: readonly PromptHabitBucket[],
    input: {
        pathname: string;
        signal: BehaviourSignalKind;
        rawText?: string;
        intentId?: PromptIntentId;
        nowMs?: number;
    },
): PromptHabitBucket[] {
    const nowMs = input.nowMs ?? Date.now();
    const routeGroup = routeGroupOf(input.pathname);
    const classified = input.intentId
        ? (() => {
              const entry = PROMPT_CATALOG.find(
                  (c) => c.intentId === input.intentId,
              );
              return {
                  key: `intent:${input.intentId}`,
                  label: entry?.text ?? input.intentId,
                  isCatalog: true,
                  intentId: input.intentId,
                  tokens: extractSemanticTokens(entry?.text ?? ''),
              };
          })()
        : input.rawText
          ? classifyPromptIntent(input.rawText)
          : null;

    if (!classified) return [...habits];

    const next = habits.map((h) => ({ ...h }));
    let idx = next.findIndex(
        (h) => h.routeGroup === routeGroup && h.key === classified.key,
    );

    if (idx === -1 && !classified.isCatalog) {
        let bestIdx = -1;
        let bestSim = 0;
        for (let i = 0; i < next.length; i += 1) {
            const candidate = next[i];
            if (
                !candidate ||
                candidate.isCatalog ||
                candidate.routeGroup !== routeGroup
            ) {
                continue;
            }
            const sim = tokenJaccard(candidate.tokens, classified.tokens);
            if (sim >= CUSTOM_MERGE_JACCARD_THRESHOLD && sim > bestSim) {
                bestSim = sim;
                bestIdx = i;
            }
        }
        idx = bestIdx;
    }

    const deltaUses = input.signal === 'send' ? 1 : 0;
    const deltaAccepts = input.signal === 'accept' ? 1 : 0;
    const deltaRejects = input.signal === 'reject' ? 1 : 0;

    const cur = idx !== -1 ? next[idx] : undefined;
    if (cur) {
        next[idx] = {
            ...cur,
            uses: cur.uses + deltaUses,
            accepts: cur.accepts + deltaAccepts,
            rejects: cur.rejects + deltaRejects,
            lastUsedAt: nowMs,
        };
    } else {
        next.push({
            key: classified.key,
            routeGroup,
            label: classified.label,
            isCatalog: classified.isCatalog,
            ...(classified.intentId ? { intentId: classified.intentId } : {}),
            tokens: classified.tokens,
            uses: deltaUses,
            accepts: deltaAccepts,
            rejects: deltaRejects,
            lastUsedAt: nowMs,
        });
    }

    if (next.length > MAX_HABIT_BUCKETS) {
        next.sort(
            (a, b) =>
                scoreHabitBucket(b, nowMs) - scoreHabitBucket(a, nowMs) ||
                b.lastUsedAt - a.lastUsedAt,
        );
        return next.slice(0, MAX_HABIT_BUCKETS);
    }
    return next;
}

function habitStorageKey(tenantId: string, userId: string): string {
    return `metta.cometta.habits.v1.${tenantId}.${userId}`;
}

function parseHabitBucket(item: unknown): PromptHabitBucket | null {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const obj = Object.fromEntries(Object.entries(item));
    if (
        typeof obj.key !== 'string' ||
        typeof obj.label !== 'string' ||
        typeof obj.routeGroup !== 'string'
    ) {
        return null;
    }
    const intentId =
        typeof obj.intentId === 'string' && isPromptIntentId(obj.intentId)
            ? obj.intentId
            : undefined;
    const tokens = Array.isArray(obj.tokens)
        ? obj.tokens.filter((t): t is string => typeof t === 'string')
        : [];
    return {
        key: obj.key,
        routeGroup: obj.routeGroup,
        label: obj.label,
        isCatalog: Boolean(obj.isCatalog),
        ...(intentId ? { intentId } : {}),
        tokens,
        uses: typeof obj.uses === 'number' ? obj.uses : 0,
        accepts: typeof obj.accepts === 'number' ? obj.accepts : 0,
        rejects: typeof obj.rejects === 'number' ? obj.rejects : 0,
        lastUsedAt: typeof obj.lastUsedAt === 'number' ? obj.lastUsedAt : 0,
    };
}

export function loadUserPromptHabits(
    tenantId: string,
    userId: string,
): PromptHabitBucket[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = window.localStorage.getItem(
            habitStorageKey(tenantId, userId),
        );
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const valid: PromptHabitBucket[] = [];
        for (const item of parsed) {
            const bucket = parseHabitBucket(item);
            if (bucket) valid.push(bucket);
        }
        return valid;
    } catch {
        return [];
    }
}

export function saveUserPromptHabits(
    tenantId: string,
    userId: string,
    habits: readonly PromptHabitBucket[],
): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(
            habitStorageKey(tenantId, userId),
            JSON.stringify(habits.slice(0, MAX_HABIT_BUCKETS)),
        );
    } catch {
        // Ignore storage quota errors
    }
}

function userPermittedPaths(shell: ShellData): {
    areaIds: Set<string>;
    paths: string[];
} {
    const areaIds = new Set<string>();
    const paths: string[] = [];
    for (const area of shell.navigation) {
        areaIds.add(area.id);
        for (const group of area.groups) {
            for (const item of group.items) {
                if (item.href) paths.push(item.href);
            }
        }
    }
    return { areaIds, paths };
}

function isPermitted(
    candidate: PromptCandidate,
    areaIds: Set<string>,
    paths: string[],
): boolean {
    if (candidate.requiresArea && !areaIds.has(candidate.requiresArea)) {
        return false;
    }
    const requiredPrefix = candidate.requiresPathPrefix;
    if (requiredPrefix && !paths.some((p) => p.startsWith(requiredPrefix))) {
        return false;
    }
    return true;
}

/**
 * Memilih saran prompt dinamis secara deterministik (0 ms, $0 token) berdasarkan halaman aktif,
 * hak akses modul di `shell.navigation`, bobot kebiasaan implisit user (intent-based, bukan 1:1),
 * dan status form aktif.
 */
export function buildDynamicSuggestedPrompts(
    pathname: string,
    shell: ShellData,
    limit = 5,
    options?: {
        habits?: readonly PromptHabitBucket[];
        formContext?: ActiveFormContext;
        nowMs?: number;
    },
): string[] {
    const { areaIds, paths } = userPermittedPaths(shell);
    const eligible = PROMPT_CATALOG.filter((c) =>
        isPermitted(c, areaIds, paths),
    );
    const routeGroup = routeGroupOf(pathname);
    const nowMs = options?.nowMs ?? Date.now();
    const habits = options?.habits ?? [];
    const formContext = options?.formContext;

    const intentBoost = new Map<PromptIntentId, number>();
    for (const h of habits) {
        if (!h.isCatalog || !h.intentId) continue;
        const sc = scoreHabitBucket(h, nowMs);
        const multiplier = h.routeGroup === routeGroup ? 6 : 2;
        intentBoost.set(
            h.intentId,
            (intentBoost.get(h.intentId) ?? 0) + sc * multiplier,
        );
    }

    const scoreForRoute = (candidate: PromptCandidate): number => {
        let base = 1;
        if (candidate.routePrefixes?.length) {
            let best = 0;
            for (const prefix of candidate.routePrefixes) {
                if (pathname.startsWith(prefix)) {
                    best = Math.max(best, prefix.length + 10);
                }
            }
            base = best > 0 ? best : 2;
        }
        let formBoost = 0;
        if (
            pathname.startsWith('/healthcare/examination') &&
            formContext?.hasChiefComplaint
        ) {
            if (
                candidate.intentId === 'exam_fill_lainnya_icd' &&
                (formContext.hasEmptyLainnya || formContext.hasEmptyDiagnoses)
            ) {
                formBoost += 12;
            }
            if (candidate.intentId === 'exam_compare_history') {
                formBoost += 4;
            }
        }
        const habitScore = intentBoost.get(candidate.intentId) ?? 0;
        return base + formBoost + habitScore;
    };

    const customHabits = habits
        .filter(
            (h) =>
                !h.isCatalog &&
                h.routeGroup === routeGroup &&
                h.uses >= 2 &&
                scoreHabitBucket(h, nowMs) > 0.8 &&
                !containsLikelyPii(h.label),
        )
        .map((h) => ({
            text: h.label,
            score: 40 + scoreHabitBucket(h, nowMs) * 6,
            index: -1,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);

    const ranked = [
        ...customHabits,
        ...eligible.map((c, index) => ({
            text: c.text,
            score: scoreForRoute(c),
            index,
        })),
    ].sort((a, b) => b.score - a.score || a.index - b.index);

    const picked: string[] = [];
    const seen = new Set<string>();
    for (const item of ranked) {
        if (seen.has(item.text)) continue;
        seen.add(item.text);
        picked.push(item.text);
        if (picked.length >= limit) break;
    }
    return picked;
}
