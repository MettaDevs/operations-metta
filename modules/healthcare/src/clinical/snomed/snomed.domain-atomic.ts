import {
    type ClinicalAssertion,
    type ClinicalDomainSnomedItem,
    type CrossFieldSuggestion,
    type DomainSnomedSourceField,
    type SnomedClinicalDomain,
} from './snomed.schema.ts';
import {
    mapComplaintTextWithGlossary,
    type compileGlossary,
} from './snomed.atomic.ts';

type CompiledComplaintGlossary = ReturnType<typeof compileGlossary>;
import {
    boundedDamerauLevenshtein,
    normalizeClinicalText,
    type CompiledClinicalNormalizer,
} from './snomed.normalizer.ts';

export type DomainGlossaryEntry = {
    domain: SnomedClinicalDomain;
    phrase_id: string;
    term_id: string;
    snomed_code: string;
    snomed_display: string;
    assertion_override: ClinicalAssertion | null;
    priority: number;
};

type CompiledDomainEntry = DomainGlossaryEntry & {
    regex: RegExp;
};

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileDomainGlossary(
    entries: DomainGlossaryEntry[],
): CompiledDomainEntry[] {
    // Maximal munch: longest phrases first so specific phrases (e.g. "perut kanan atas",
    // "rujuk poli jantung") always beat generic substrings ("perut", "rujuk"), ties by priority.
    const sorted = [...entries].sort(
        (a, b) =>
            b.phrase_id.length - a.phrase_id.length ||
            b.priority - a.priority ||
            a.phrase_id.localeCompare(b.phrase_id),
    );
    return sorted.map((entry) => ({
        ...entry,
        regex: new RegExp(
            `(?<![a-z0-9])${escapeRegExp(entry.phrase_id.trim())}(?![a-z0-9])`,
            'i',
        ),
    }));
}

const ALLERGY_EMPTY_TOKEN_RE =
    /^(?:-+|_+|\*+|0\d?|\(\s*-\s*\)|null|undefined|none|nothing|nihil|neg|negatif|tidak|tidak\s+ada|tidaka\s*da|tidaka\s+ada|tidka\s+ada|tidk\s+ada|tidal\s+ada|tisak\s+ada|tdiak\s+ada|tides\s+ada|tidlak\s+ada|tidak\s+asda|tidakada|tidak\s+ad|tida\s+ada|tiidak\s+ada|tdak\s+ada|tdkada|tda|tak\s+ada|tidak\s+alergi|tidak\s+diketahui|tidak\s+jelas|lupa|lupa\s+nama\s+obat|tidak\s+ada\s+alergi(?:\s+obat|\s+makanan|\s+umum)?|tidak\s+ada\s+allergi|tidak\s+ada\s+riw(?:ayat)?\s+all?ergi|alergi(?:\s+(?:obat|makanan|umum))?\s*(?:-|\(\s*-\s*\)|tidak(?:\s+ada)?|disangkal|negatif)|obat\s+disangkal|tdk|tdk\s+ada|tdk\s+ada\s+alergi(?:\s+obat|\s+makanan|\s+umum)?|taa|disangkal|disangka|di\s+sangkal|disangkalkan|no|no\s+all?ergic|no\s+previous\s+history\s+of\s+allergy|history\s+of\s+allergies\s*:\s*denied|n\/a)$/i;

const HISTORY_EMPTY_TOKEN_RE =
    /^(?:-+|_+|\*+|0|\(\s*-\s*\)|null|undefined|none|nothing|nihil|neg|negatif|tidak|tidak\s+ada|tidaka\s*da|tidk\s+ada|tidal\s+ada|tidak\s+ad|tdk|tdk\s+ada|tdkada|tda|tak\s+ada|tidakada|tidka\s+ada|tidak\s+ada\s+riwayat(?:\s+penyakit)?|past\s+illnesses\s*:\s*denied|taa|disangkal|di\s+sangkal|disangkalkan|baik|no|n\/a)$/i;

const ALLERGY_FULL_NEGATION_RE =
    /\b(?:tidak\s+(?:memiliki|punya|ada)|menyangkal\s+memiliki)\s+riwayat\s+all?ergi\b/i;

const ALLERGY_SLOT_PREFIX_RE = /^(?:makanan|obat|udara|umum|lainnya)\s*:\s*/i;

const NEGATION_PREFIX_RE =
    /(?:^|[,.;\n]\s*|\bdan\s+)(?:tidak(?:\s+ada)?|tdk(?:\s+ada)?|tanpa|bukan|belum|disangkal|riwayat\s+disangkal|negatif)\s+$/i;

const NEGATION_SUFFIX_RE =
    /^\s*(?:\(\s*-\s*\)|:\s*-|-(?=\s|$|[,.;])|(?:[a-z0-9]+\s+){0,2}(?:negatif|disangkal|tidak\s+ada|tdk\s+ada)\b)/i;

const RESIDUAL_STOPWORDS = new Set([
    'dan',
    'atau',
    'yang',
    'yg',
    'di',
    'ke',
    'dari',
    'pada',
    'untuk',
    'dengan',
    'dgn',
    'pasien',
    'px',
    'os',
    'kie',
    'riwayat',
    'rpd',
    'rps',
    'ada',
    'tidak',
    'tdk',
    'bila',
    'jika',
    'kalau',
    'masih',
    'sudah',
    'sdh',
    'saat',
    'ini',
    'lalu',
    'sejak',
    'hari',
    'bulan',
    'tahun',
    'makanan',
    'obat',
    'udara',
    'umum',
    'alergi',
    'poli',
    'kontrol',
    'secara',
    'sesuai',
    'anjuran',
    'rutin',
    'teratur',
    'lagi',
    'jadwal',
    'berikutnya',
    'sekali',
    'kali',
    'membaik',
    'keadaan',
    'keluhan',
    'riw',
    'penyakit',
    'terkontrol',
    'komplikasi',
    'disangkal',
    'tanpa',
    'kanan',
    'kiri',
    'oral',
    'lanjut',
    'injeksi',
    'inj',
    'gol',
    'golongan',
    'makan',
    'minum',
    'rsud',
    'puskesmas',
    'dokter',
    'ulang',
    'prb',
    'amlodipin',
    'amlo',
    '5mg',
    '10mg',
    'yll',
    'thn',
    'bln',
    'release',
    'exercise',
    'massage',
    'tak',
    'ringan',
    'berat',
    'bali',
    'jimbaran',
    'bhakti',
    'rahayu',
    'bmc',
    'balimed',
    'puri',
    'raharja',
    'kasih',
    'ibu',
    'tabanan',
    'bhayangkara',
    'denpasar',
    'rsbd',
    'sirup',
    'syrup',
    'drop',
    'tablet',
    'kapsul',
    'puyer',
    'forte',
    'tab',
    'kap',
    'syr',
    'paracetamol',
    'parasetamol',
    'amoxicillin',
    'amoksisilin',
    'ibuprofen',
    'dexamethasone',
    'ctm',
    'ambroxol',
    'ambroksol',
    'cetirizine',
    'omeprazole',
    'antasida',
    'simvastatin',
    'amlodipine',
    'metformin',
    'mecobalamin',
    'vitamin',
    'vit',
    'salep',
    'krim',
    'tetes',
    'botol',
    'strip',
    'daerah',
    'lipatan',
    'minggu',
    'pagi',
    'sore',
    'malam',
    'tiap',
    'setiap',
    'sehat',
    'terapkan',
    'selanjutnya',
    'ya',
    'null',
    'undefined',
]);

/**
 * Normalizes legacy pipe-delimited allergy slots (e.g. `Makanan:- babi|Obat:Tidak Ada,undefined,null|Umum:-`).
 * Returns `{ empty: true }` when every slot is blank/negated so Layer 1 resolves in 0 ms without LLM.
 */
export function extractAllergySubstancesText(rawText: string): {
    empty: boolean;
    cleaned: string;
} {
    const trimmed = rawText.trim();
    if (!trimmed) return { empty: true, cleaned: '' };
    const strippedTrimmed = trimmed.replace(/^[-*\s.]+|[-*\s.]+$/g, '');
    if (
        !strippedTrimmed ||
        ALLERGY_EMPTY_TOKEN_RE.test(strippedTrimmed) ||
        ALLERGY_FULL_NEGATION_RE.test(strippedTrimmed)
    ) {
        return { empty: true, cleaned: '' };
    }

    const segments = trimmed.split(/[|\n]+/);
    const kept: string[] = [];
    for (const seg of segments) {
        const body = seg.trim().replace(ALLERGY_SLOT_PREFIX_RE, '').trim();
        if (!body) continue;
        // Check negation/empty on raw part before stripping parenthetical reaction notes
        const rawParts = body
            .split(/[,;/]+/)
            .map((p) => p.replace(/^[-*\s.]+|[-*\s.]+$/g, '').trim())
            .filter(Boolean);
        for (const rawPart of rawParts) {
            if (
                ALLERGY_EMPTY_TOKEN_RE.test(rawPart) ||
                ALLERGY_FULL_NEGATION_RE.test(rawPart)
            ) {
                continue;
            }
            const part = rawPart
                .replace(/\s*->.*$/, '')
                .replace(/\s*\([^)]*\)\s*/g, ' ')
                .replace(/^[-*\s.]+|[-*\s.]+$/g, '')
                .trim();
            if (
                !part ||
                ALLERGY_EMPTY_TOKEN_RE.test(part) ||
                ALLERGY_FULL_NEGATION_RE.test(part)
            ) {
                continue;
            }
            kept.push(part);
        }
    }

    if (kept.length === 0) {
        return { empty: true, cleaned: '' };
    }
    return { empty: false, cleaned: kept.join(', ') };
}

function hasMeaningfulResidual(
    text: string,
    matchedRanges: Array<[number, number]>,
): boolean {
    const chars = text.split('');
    for (const [start, end] of matchedRanges) {
        for (let i = start; i < end; i++) {
            chars[i] = ' ';
        }
    }
    const residual = chars
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    if (!residual) return false;
    const meaningful = residual
        .split(/\s+/)
        .filter(
            (tok) =>
                tok.length >= 3 &&
                !/^\d+$/.test(tok) &&
                !RESIDUAL_STOPWORDS.has(tok),
        );
    return meaningful.length > 0;
}

const DUMMY_TEST_INPUT_RE =
    /^(?:tes(?:t(?:es)*)?(?:\s+[a-z])?|asd+|qwe+|xxx+|abc+|zzz+)$/i;

export function mapClinicalDomainTextWithGlossary(
    domain: SnomedClinicalDomain,
    rawText: string | null | undefined,
    compiled: CompiledDomainEntry[],
    normalizer?: CompiledClinicalNormalizer,
    sourceField?: DomainSnomedSourceField,
): {
    items: ClinicalDomainSnomedItem[];
    unresolvedCount: number;
    needsAi: boolean;
} {
    const text = (rawText ?? '').trim();
    if (!text) {
        return { items: [], unresolvedCount: 0, needsAi: false };
    }
    if (DUMMY_TEST_INPUT_RE.test(text)) {
        return {
            items: [
                {
                    domain,
                    source_span: text,
                    term_id: text,
                    assertion: 'uncertain',
                    status: 'narrative_only',
                    snomed_code: null,
                    snomed_display: null,
                    reason: 'Input uji / bukan data klinis.',
                    method: 'literal_gate',
                },
            ],
            unresolvedCount: 0,
            needsAi: false,
        };
    }

    let workText = text;
    if (domain === 'personal_history') {
        const cleanedHist = text
            .split(/\r?\n/)
            .map((line) =>
                line
                    .replace(
                        /^(?:riwayat\s+penyakit(?:\s+(?:dahulu|sekarang|keluarga))?)\s*:\s*/i,
                        '',
                    )
                    .replace(/^[-*\s.,]+|[*\s.,]+$/g, '')
                    .replace(/(?<![a-z0-9:])-+$/gi, '')
                    .trim(),
            )
            .filter((part) => part && !HISTORY_EMPTY_TOKEN_RE.test(part));
        if (cleanedHist.length === 0) {
            return {
                items: [
                    {
                        domain,
                        source_span: text,
                        term_id: 'Tidak ada riwayat penyakit',
                        assertion: 'absent',
                        status: 'narrative_only',
                        snomed_code: null,
                        snomed_display: null,
                        reason: 'Tidak ada riwayat penyakit yang dilaporkan.',
                        method: 'literal_gate',
                    },
                ],
                unresolvedCount: 0,
                needsAi: false,
            };
        }
        workText = cleanedHist.join(', ');
    }
    if (domain === 'allergy_substance') {
        const extracted = extractAllergySubstancesText(text);
        if (extracted.empty) {
            return {
                items: [
                    {
                        domain,
                        source_span: text,
                        term_id: 'Tidak ada alergi',
                        assertion: 'absent',
                        status: 'narrative_only',
                        snomed_code: null,
                        snomed_display: null,
                        reason: 'Tidak ada alergi yang dilaporkan.',
                        method: 'literal_gate',
                    },
                ],
                unresolvedCount: 0,
                needsAi: false,
            };
        }
        workText = extracted.cleaned;
    }

    workText = workText.replace(/\s+/g, ' ').trim();
    if (normalizer) {
        workText = normalizeClinicalText(workText, normalizer);
    }

    const matchedWithPos: Array<{
        start: number;
        item: ClinicalDomainSnomedItem;
    }> = [];
    const seen = new Set<string>();
    const occupied: Array<[number, number]> = [];

    const overlaps = (start: number, end: number) =>
        occupied.some(([s, e]) => start < e && end > s);

    let matchedSpecificPlan = false;
    let matchedSpecificReferral = false;
    if (domain === 'education') {
        for (const p of PLAN_PATTERNS) {
            if (p.generic || p.genericReferral) continue;
            const m = p.regex.exec(workText);
            if (!m || m.index === undefined) continue;
            const start = m.index;
            const end = start + m[0].length;
            if (overlaps(start, end)) continue;

            occupied.push([start, end]);
            matchedSpecificPlan = true;
            if (p.specificReferral) matchedSpecificReferral = true;
            const dedupeKey = `${p.snomed_code}:present`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            matchedWithPos.push({
                start,
                item: {
                    domain,
                    source_span: m[0],
                    term_id: p.term_id,
                    assertion: 'present',
                    status: 'matched',
                    snomed_code: p.snomed_code,
                    snomed_display: p.snomed_display,
                    reason: null,
                    method: 'exact_term_gate',
                },
            });
        }
    }

    for (const entry of compiled) {
        if (entry.domain !== domain) continue;
        if (
            domain === 'education' &&
            entry.snomed_code === '3457005' &&
            matchedSpecificReferral
        ) {
            continue;
        }
        const m = entry.regex.exec(workText);
        if (!m || m.index === undefined) continue;
        const start = m.index;
        const end = start + m[0].length;
        if (overlaps(start, end)) continue;

        occupied.push([start, end]);
        if (
            domain === 'education' &&
            entry.snomed_display.startsWith('Referral to ')
        ) {
            matchedSpecificReferral = true;
            matchedSpecificPlan = true;
        }
        const before = workText.slice(Math.max(0, start - 32), start);
        const after = workText.slice(end, Math.min(workText.length, end + 24));
        const isNegated =
            NEGATION_PREFIX_RE.test(before) || NEGATION_SUFFIX_RE.test(after);
        const defaultAssertion: ClinicalAssertion =
            sourceField === 'history_past' ? 'resolved' : 'present';
        const assertion: ClinicalAssertion = isNegated
            ? 'absent'
            : (entry.assertion_override ?? defaultAssertion);

        const dedupeKey = `${entry.snomed_code}:${assertion}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        matchedWithPos.push({
            start,
            item: {
                domain,
                source_span: m[0],
                term_id: entry.term_id,
                assertion,
                status: 'matched',
                snomed_code: entry.snomed_code,
                snomed_display: entry.snomed_display,
                reason: null,
                method: 'exact_term_gate',
            },
        });
    }

    if (domain === 'education') {
        for (const p of PLAN_PATTERNS) {
            if (!p.generic && !p.genericReferral) continue;
            if (p.generic && matchedSpecificPlan) continue;
            if (p.genericReferral && matchedSpecificReferral) continue;
            const m = p.regex.exec(workText);
            if (!m || m.index === undefined) continue;
            const start = m.index;
            const end = start + m[0].length;
            if (overlaps(start, end)) continue;

            occupied.push([start, end]);
            const dedupeKey = `${p.snomed_code}:present`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            matchedWithPos.push({
                start,
                item: {
                    domain,
                    source_span: m[0],
                    term_id: p.term_id,
                    assertion: 'present',
                    status: 'matched',
                    snomed_code: p.snomed_code,
                    snomed_display: p.snomed_display,
                    reason: null,
                    method: 'exact_term_gate',
                },
            });
        }
    }

    const items = matchedWithPos
        .sort((a, b) => a.start - b.start)
        .map((m) => m.item);

    // Pure prescription dosage lines written in Plan (e.g. "paracetamol 3x1, amoxicillin 500mg")
    // belong to E-Resep (MedicationRequest), not SNOMED Procedure; resolve in 0 ms without LLM token waste.
    if (
        domain === 'education' &&
        items.length === 0 &&
        /\b(?:\d+\s*x\s*\d+|\d+\s*(?:mg|ml|mcg|tab|kap|syr|drop|bks))\b/i.test(
            workText,
        ) &&
        !/\b(?:kie|edukasi|rujuk|kontrol|kompres|nebulizer|rawat|tumpat|cabut|scaling|usg|ekg|cek\s+lab|fisioterapi|injeksi|infus|hecting)\b/i.test(
            workText,
        )
    ) {
        return {
            items: [
                {
                    domain,
                    source_span: text,
                    term_id: 'Instruksi resep obat (lihat E-Resep)',
                    assertion: 'present',
                    status: 'narrative_only',
                    snomed_code: null,
                    snomed_display: null,
                    reason: 'Instruksi dosis obat dicatat di E-Resep (MedicationRequest), bukan SNOMED Procedure.',
                    method: 'no_candidate_gate',
                },
            ],
            unresolvedCount: 0,
            needsAi: false,
        };
    }

    const residualExists = hasMeaningfulResidual(workText, occupied);
    const unresolvedCount = items.length === 0 || residualExists ? 1 : 0;
    const needsAi = items.length === 0 || residualExists;

    return { items, unresolvedCount, needsAi };
}

const ALLERGY_CUE_RE = /\ball?ergi\b/i;
const ALLERGY_NEGATED_CUE_RE =
    /\b(?:(?:tidak|tdk|tak)\s+(?:ada|memiliki|punya)\s+(?:riwayat\s+)?all?ergi|all?ergi(?:\s+(?:obat|makanan|umum))?\s*(?:\(\s*-\s*\)|:?\s*-(?=\s|$|[,.;])|(?:negatif|disangkal|tidak\s+ada|tdk\s+ada|nihil)\b))/i;
const HISTORY_CUE_RE = /\b(?:riwayat(?!\s+keluarga\b)|rpd|riw\.?)\b/i;
const HISTORY_CUE_GLOBAL_RE = /\b(?:riwayat(?!\s+keluarga\b)|rpd|riw\.?)\b/gi;
const NON_RPD_RIWAYAT_RE =
    /^(?:riwayat|rpd|riw\.?)\s*:?\s*(?:terapi|minum|makan|mens(?:truasi)?|haid|kb\b|merokok|alkohol|keluarga|kontak|all?ergi|jatuh|terp?leset|gunting|kll|kecelakaan|digigit|trauma|operasi\s+sc|sc\b|persalinan|melahirkan|kehamilan|pengobatan\s+[a-z0-9\s]{1,24}\b(?:selama\s+)?\d+\s*(?:hari|hr|minggu|mgg))\b/i;
const THIRD_PARTY_HISTORY_RE =
    /\b(?:di\s+lingkungan\s+kerja|teman\s+kerja|rekan\s+kerja|keluarga|suami|istri|ayah|tetangga)\b/i;
const ACUTE_RPS_ONLY_CODES = new Set([
    '386661006',
    '49727002',
    '64531003',
    '422587007',
    '422400008',
    '62315008',
    '416462003',
    '91175000',
    '22253000',
    '418290006',
    '267036007',
    '40464003',
]);
const EDUCATION_CUE_RE = /\b(?:kie|edukasi|anjurkan|ajarkan)\b/i;
const EDUCATION_INSTRUCTION_RE =
    /\b(?:kie|edukasi|saran|anjurkan|ajarkan|hindari|jauhkan|kurangi|perbanyak|gunakan|menggunakan|kembali|kontrol|cek\s+(?:lab|ulang|darah|tensi)|segera|jika\s+masih|bila\s+masih|kalau\s+masih|jika|bila|kalau|setelah|kompres|minum|istirahat|jaga|tab|tablet|kapsul|sirup|inj|\d+\s*x\s*\d+|\d+\s*mg)\b/i;

const REFERRAL_LEAD_PREFIX =
    '(?:(?:memperpanjang|perpanjang|mencari|minta|rencana|mau|ingin|kontrol)\\s+)?(?:surat\\s+)?rujuk(?:an|a)?|(?:melanjutkan|lanjut)\\s+(?:pengobatan|perawatan|terapi)|kontrol(?:\\s+rutin)?|dalam\\s+perawatan\\s+(?:dokter\\s+)?spesialis';

const PLAN_PATTERNS: ReadonlyArray<{
    regex: RegExp;
    term_id: string;
    snomed_code: string;
    snomed_display: string;
    generic?: boolean;
    specificReferral?: boolean;
    genericReferral?: boolean;
}> = [
    {
        regex: /\b(?:(?:ingin|mau|rencana)\s+)?(?:m[a-z]?ncari\s+|minta\s+)?(?:surat\s+(?:ket(?:erangan)?\s+)?(?:sehat|sehak|sakit|disabilitas)|suket\s+(?:sehat|sehak|sakit)|\bsks\b|melengkapi\s+administrasi\s+(?:sekolah|kerja))\b/i,
        term_id: 'Pembuatan surat keterangan sehat',
        snomed_code: '103695000',
        snomed_display: 'Preparation of medical certificate',
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:penyakit\\s+dalam|dalam|intern[ae])|penyakit\\s+dalam|sp\\.?\\s*pd)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli penyakit dalam',
        snomed_code: '306110004',
        snomed_display: 'Referral to medical service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:jantung|kardiologi)|sp\\.?\\s*jp)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli jantung',
        snomed_code: '183519002',
        snomed_display: 'Referral to cardiology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+bedah\\s+saraf|bedah\\s+saraf|sp\\.?\\s*bs)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli bedah saraf',
        snomed_code: '183546007',
        snomed_display: 'Referral to neurosurgical service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:saraf|syaraf|neurologi)|sp\\.?\\s*[sn])\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli saraf',
        snomed_code: '183521007',
        snomed_display: 'Referral to neurology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+mata|sp\\.?\\s*m)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli mata',
        snomed_code: '183543004',
        snomed_display: 'Referral to ophthalmology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:kulit(?:\\s+(?:dan|&)\\s+kelamin)?|dermatologi)|sp\\.?\\s*(?:kk|dv|dve))\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli kulit dan kelamin',
        snomed_code: '183518005',
        snomed_display: 'Referral to dermatology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:ortopedi|orthopedi)|sp\\.?\\s*ot)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli ortopedi',
        snomed_code: '183545006',
        snomed_display: 'Referral to orthopedic service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+tht(?:-?kl)?|sp\\.?\\s*tht(?:-?kl)?)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli THT',
        snomed_code: '183544005',
        snomed_display: 'Referral to ear, nose and throat service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:paru|pulmonologi)|sp\\.?\\s*p)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli paru',
        snomed_code: '306114008',
        snomed_display: 'Referral to pulmonary medicine service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:kandungan|obgyn|kebidanan|obstetri)|sp\\.?\\s*og)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli kandungan',
        snomed_code: '183548008',
        snomed_display: 'Referral to obstetrics service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+ginekologi)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli ginekologi',
        snomed_code: '183549000',
        snomed_display: 'Referral to gynecology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:anak|pediatri)|sp\\.?\\s*a)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli anak',
        snomed_code: '306128002',
        snomed_display: 'Referral to pediatric service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+bedah|sp\\.?\\s*b)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli bedah',
        snomed_code: '306180006',
        snomed_display: 'Referral to surgical service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:jiwa|psikiatri)|sp\\.?\\s*kj)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli jiwa',
        snomed_code: '183524004',
        snomed_display: 'Referral to psychiatry service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+urologi|sp\\.?\\s*u)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli urologi',
        snomed_code: '306201000',
        snomed_display: 'Referral to urology service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+(?:rehab(?:ilitasi)?\\s*medik)|sp\\.?\\s*kfr)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli rehabilitasi medik',
        snomed_code: '307374004',
        snomed_display: 'Referral to rehabilitation service',
        specificReferral: true,
    },
    {
        regex: new RegExp(
            `\\b(?:${REFERRAL_LEAD_PREFIX})\\s+(?:ke\\s+)?(?:poli\\s+gigi|dokter\\s+gigi)\\b[^.,;\\n]*`,
            'i',
        ),
        term_id: 'Rujukan ke poli gigi',
        snomed_code: '772071006',
        snomed_display: 'Referral to dentist',
        specificReferral: true,
    },
    {
        regex: /\b(?:(?:melanjutkan|lanjut)\s+(?:pengobatan|perawatan|terapi)\s+ke\s+(?:poli|spesialis|rs\w*\b|rumah\s+sakit)[^.,;\n]*|dalam\s+perawatan\s+(?:dokter\s+)?spesialis[^.,;\n]*|(?:kontrol\s+)?(?:memperpanjang|perpanjang|mencari|minta|meminta|rencana|mau|ingin|konsultasi)\s+(?:surat\s+)?rujukan(?!\s+(?:balik|masuk|masih\s+berlaku|(?:yg|yang)\s+sebelumnya)\b)(?:\s+(?:baru|kontrol|habis|sudah\s+habis))?(?:\s+(?:ke\s+|di\s+)?(?:rs\w*|rumah\s+sakit|puskesmas|klinik|faskes)\b[^.,;\n]*)?|(?<!\b(?:tidak|tdk|tak)\s+ada\s+)(?:surat\s+)?rujukan(?!\s+(?:balik|masuk|dari|dr\.?|masih\s+berlaku|(?:yg|yang)\s+sebelumnya|pl\b|posyandu\b|bidan\b|pkm\b|puskesmas\b|rs\w*\b|klinik\b)\b)(?:\s+(?:baru|kontrol|habis|sudah\s+habis))?(?:\s+(?:ke\s+|di\s+)?(?:rs\w*|rumah\s+sakit|puskesmas|klinik|faskes)\b[^.,;\n]*)?|(?:rencana\s+)?rujuk(?!\s+(?:masuk|balik|baik\s+dari)\b)(?:\s+(?:ke\s+)?(?:rs\w*|rumah\s+sakit|puskesmas|klinik|faskes)\b[^.,;\n]*)?)\b/i,
        term_id: 'Rencana rujukan',
        snomed_code: '3457005',
        snomed_display: 'Patient referral',
        genericReferral: true,
    },
    {
        regex: /\b(?:kontrol|cek|pemeriksaan)\s+(?:tensi|tekanan\s+darah)\b|\bblood\s+prea?ss?ure\s+check\b/i,
        term_id: 'Pemeriksaan tekanan darah',
        snomed_code: '46973005',
        snomed_display: 'Blood pressure taking',
    },
    {
        regex: /\b(?:kontrol|ontrol|periksa|perikisa|periks|priksa|cek|pemeriksaan|permeriksaan)\s+(?:ibu\s+)?(?:hamil|kehamilan|anc)\b|\banc\b/i,
        term_id: 'Pemeriksaan kehamilan (ANC)',
        snomed_code: '424525001',
        snomed_display: 'Antenatal care',
    },
    {
        regex: /\b(?:periksa|kontrol)\s+(?:setelah\s+melahirkan|pasca\s+melahirkan|nifas)\b/i,
        term_id: 'Pemeriksaan pasca melahirkan (nifas)',
        snomed_code: '384634009',
        snomed_display: 'Postnatal maternal examination',
    },
    {
        regex: /\b(?:promil|program\s+hamil|program\s+kehamilan)\b/i,
        term_id: 'Konseling program hamil',
        snomed_code: '737360004',
        snomed_display: 'Preconception counseling',
    },
    {
        regex: /\b(?:(?:surat\s+(?:keterangan\s+)?)?(?:calon\s+pengantin|catin|caten)|cek\s+pkg\s+(?:untuk\s+)?(?:persiapan\s+)?menikah)\b/i,
        term_id: 'Konseling / pemeriksaan calon pengantin',
        snomed_code: '86515003',
        snomed_display: 'Premarital counseling',
    },
    {
        regex: /\bcek\s+(?:golda|golongan\s+darah)\b/i,
        term_id: 'Cek golongan darah',
        snomed_code: '44608003',
        snomed_display: 'Blood group typing',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin|pro)\s+)?(?:cek|kontrol|pemeriksaan|periksa)\s+(?:gula(?:\s+darah)?|gds|gdp)\b/i,
        term_id: 'Cek gula darah',
        snomed_code: '36048009',
        snomed_display: 'Glucose measurement',
    },
    {
        regex: /\b(?:rencana\s+|mau\s+|ingin\s+)?cek(?:\s+ulang)?\s+kolesterol\b/i,
        term_id: 'Cek kolesterol',
        snomed_code: '77068002',
        snomed_display: 'Cholesterol measurement',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+)?(?:(?:tes|cek|skrining|konseling)\s+(?:ulang\s+)?(?:hiv|vct)|(?:untuk|utk)\s+vct|(?:ambil|mengambil)\s+hasil\s+(?:pemeriksaan\s+)?(?:hiv|vct))\b/i,
        term_id: 'Skrining / tes HIV (VCT)',
        snomed_code: '171121004',
        snomed_display: 'HIV screening',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+)?(?:cek(?:\s+ulang)?\s+(?:tpha|titer\s+sifilis)|skrining\s+sifilis)\b/i,
        term_id: 'Skrining sifilis / TPHA',
        snomed_code: '391366006',
        snomed_display: 'Treponema screening test',
    },
    {
        regex: /\b(?:(?:mau|ingin|rencana)\s+)?(?:akses|memulai|start|lanjut|mendapatkan|ambil(?:\s+obat)?)\s+prep\b/i,
        term_id: 'Profilaksis pra-pajanan (PrEP)',
        snomed_code: '1137457009',
        snomed_display: 'Pre-exposure prophylaxis',
    },
    {
        regex: /\b(?:ambil|mengambil|minum)\s+(?:dosis\s+)?(?:obat\s+)?meth?adone?\b/i,
        term_id: 'Terapi rumatan metadon',
        snomed_code: '1375995004',
        snomed_display: 'Methadone therapy',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+)?(?:cek|periksa)(?:\s+ulang)?\s+(?:dl|darah\s+lengkap)\b/i,
        term_id: 'Cek darah lengkap (DL)',
        snomed_code: '26604007',
        snomed_display: 'Complete blood count',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+)?(?:cek|periksa)(?:\s+ulang)?\s+urin\w*\b/i,
        term_id: 'Pemeriksaan urin',
        snomed_code: '27171005',
        snomed_display: 'Urinalysis',
    },
    {
        regex: /\b(?:swab|cek|tes)\s+antigen\b/i,
        term_id: 'Tes swab antigen',
        snomed_code: '312504002',
        snomed_display: 'Antigen test',
    },
    {
        regex: /\bmant(?:oux|ok)\s*test?\b/i,
        term_id: 'Tes Mantoux (tuberkulin)',
        snomed_code: '424489006',
        snomed_display: 'Mantoux test',
    },
    {
        regex: /\bpap\s*smear\b/i,
        term_id: 'Pemeriksaan Pap smear',
        snomed_code: '440623000',
        snomed_display:
            'Microscopic examination of cervical Papanicolaou smear',
    },
    {
        regex: /\b(?:rencana\s+|mau\s+|ingin\s+|konsul(?:tasi)?\s+hasil\s+)?(?:(?:cek|melakukan\s+pemeriksaan)\s+(?:lab|leb|laboratorium|darah|fungsi\s+ginjal)|(?:tes|cek|skrining)\s+ims|periksa\s+darah\s+ibu\s+hamil|(?:ambil|mengambil)\s+hasil\s+(?:pemeriksaan\s+)?(?:lab|laboratorium)|hasil\s+lab)\b/i,
        term_id: 'Cek laboratorium',
        snomed_code: '15220000',
        snomed_display: 'Laboratory test',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin|kontrol)\s+)?(?:suntik\s+kb(?:\s+\d+\s+bulan)?|kb\s+(?:suntik\s+)?\d+\s*(?:bulan|bln)|(?:lepas|pasang|cabut)(?:\s+dan\s+(?:pasang|lepas))?\s+(?:implant|implan|iud)|iud|\bkb\b)\b/i,
        term_id: 'Rencana KB',
        snomed_code: '389095005',
        snomed_display: 'Contraception care',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin|akan|pro)\s+(?:(?:mencabut|cabut|melakukan\s+pencabutan)\s+gigi\w*|dicabut)|(?:mencabut|cabut|pencabutan)\s+gigi\w*)\b/i,
        term_id: 'Rencana cabut gigi',
        snomed_code: '55162003',
        snomed_display: 'Tooth extraction',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+)?(?:(?:menambal|tambal|nambal)\s+gigi\w*|melal?ukan\s+tambalan\b)/i,
        term_id: 'Penambalan gigi',
        snomed_code: '173307000',
        snomed_display: 'Restoration of tooth',
    },
    {
        regex: /\b(?:scalling|scaling|(?:membersihkan|bersihkan|bersihin)\s+(?:karang\s+)?gigi\w*)\b/i,
        term_id: 'Scaling gigi',
        snomed_code: '1260193009',
        snomed_display: 'Scaling of teeth',
    },
    {
        regex: /\b(?:(?:periksa|pemeriksaan|pemeriksan|preksa|priksa|kontrol|cek|skrining|mengecek|memeriksakan|perawatan(?:\s+pada)?|melanjutkan\s+perawatan(?:\s+pada)?)\s+(?:kesehatan\s+|keadaan\s+)?gigi\w*|gigi\s+perawatan\s+behel|perawatan\s+behel)\b/i,
        term_id: 'Pemeriksaan / perawatan gigi',
        snomed_code: '122856003',
        snomed_display: 'Oral examination',
    },
    {
        regex: /\b(?:periksa|cek)\s+mata\b/i,
        term_id: 'Pemeriksaan mata',
        snomed_code: '36228007',
        snomed_display: 'Ophthalmic examination and evaluation',
    },
    {
        regex: /\b(?:periksa|cek)\s+telinga\b/i,
        term_id: 'Pemeriksaan telinga',
        snomed_code: '225670007',
        snomed_display: 'Examination of ear',
    },
    {
        regex: /\b(?:px|periksa|cek)\s+tht\b/i,
        term_id: 'Pemeriksaan THT',
        snomed_code: '113028003',
        snomed_display: 'Ear, nose and throat examination',
    },
    {
        regex: /\b(?:pro\s+)?tindik(?:\s+telinga)?\b/i,
        term_id: 'Tindik telinga',
        snomed_code: '177594004',
        snomed_display: 'Piercing of ear lobe',
    },
    {
        regex: /\bganti\s+(?:selang\s+kencing|kateter(?:\s+urin)?)\b/i,
        term_id: 'Ganti selang kateter urin',
        snomed_code: '176192000',
        snomed_display: 'Change of urethral catheter',
    },
    {
        regex: /\b(?:do\s+inj(?:ection)?|wants\s+to\s+do\s+injection|suntik\s+(?:streptomic\w*|sifilis)|injeksi\s+rutin\s+tb)\b/i,
        term_id: 'Tindakan injeksi',
        snomed_code: '59108006',
        snomed_display: 'Injection',
    },
    {
        regex: /\b(?:(?:rencana|mau|ingin)\s+rawat\s+luka|(?:kontrol|konrol)\s*luka|rawat\s+luka|ganti\s+perban|wound\s+care|f\.?\s*up\s+(?:open\s+)?wound)\b[^.,;\n]*/i,
        term_id: 'Perawatan luka',
        snomed_code: '225358003',
        snomed_display: 'Wound care',
    },
    {
        regex: /\bfisioterapi\b/i,
        term_id: 'Fisioterapi',
        snomed_code: '91251008',
        snomed_display: 'Physical therapy procedure',
    },
    {
        regex: /\b(?:usg|evaluasi\s+folikel)\b/i,
        term_id: 'Pemeriksaan USG',
        snomed_code: '16310003',
        snomed_display: 'Ultrasonography',
    },
    {
        regex: /\b(?:ingin\s+|mau\s+|rencana\s+)?timbang(?:\s+(?:berat\s+badan|bb|rutin|dan\s+ukur\s+tb))?\b/i,
        term_id: 'Penimbangan berat badan',
        snomed_code: '39857003',
        snomed_display: 'Weighing patient',
    },
    {
        regex: /\b(?:cek|pengecekan|periksa)\s+ttv\b/i,
        term_id: 'Pemeriksaan tanda vital (TTV)',
        snomed_code: '61746007',
        snomed_display: 'Taking patient vital signs',
    },
    {
        regex: /\b(?:sdidtk|posyandu(?:\s+(?:rutin|balita|anak))?)\b(?!\s+lansia\b)/i,
        term_id: 'Pemeriksaan posyandu / tumbuh kembang',
        snomed_code: '281010000',
        snomed_display: 'Child development checks',
    },
    {
        regex: /\b(?:posyandu\s+lansia|(?:cek|skrining)\s+kesehatan|pemeriksaan\s+kesehatan(?:\s+rutin)?|pemeriksaan\s+calon\s+jamaah\s+haji|cek\s+bayi\s+baru\s+lahir|check\s*-?\s*up|\bmcu\b|\bckg\b|\bcek\s+pkg\b)\b/i,
        term_id: 'Pemeriksaan kesehatan (MCU)',
        snomed_code: '275926002',
        snomed_display: 'Screening - health check',
    },
    {
        regex: /\b(?:(?:ambil|mbil|mengambil|pengambilan|mencari|minta|mulai\s+akses)\s+(?:(?:resep\s+)?obat(?:\s+(?:prb|arv|tb|tbc))?|arv|dosis)|obat(?:\s+pasien)?\s+diambil(?:kan)?\s+oleh|start\s+arv|(?:melanjutkan|melanutkn)\s+pengobatan\s+(?:tb|tbc)|obat(?:nya)?\s+(?:sudah\s+)?habis|kontrol\s+obat\s+habis)\b/i,
        term_id: 'Pengambilan / perpanjangan resep obat',
        snomed_code: '103742009',
        snomed_display: 'Renewal of prescription',
    },
    {
        regex: /\b(?:konsultasi(?:\s+(?:kesehatan|tumbuh\s+kembang|online))?|\bkonsul\b)\b/i,
        term_id: 'Konsultasi medis',
        snomed_code: '11429006',
        snomed_display: 'Consultation',
        generic: true,
    },
    {
        regex: /(?<!\bkartu\s+)\b(?:kontrol(?:\s+(?:rutin|lanjutan|kesehatan|prb|post\s+sc|tumbuh\s+kembang))?|kunjungan\s+prolanis|(?:melanjutkan|lanjut)\s+(?:perawatan|pengobatan|terapi))\b/i,
        term_id: 'Kunjungan kontrol / lanjutan',
        snomed_code: '185389009',
        snomed_display: 'Follow-up visit',
        generic: true,
    },
];

const IMMUNIZATION_CLAUSE_RE =
    /\b(?:imunisasi|imunusasi|imunisaasi|imuniasi|imunsasi|imunisadi|imunisai|imunis\w*|pro\s*imun\w*|\bimun\b|vaksin\w*|for\s+vacc|\bvacc\b|pcv\s*\d*|bcg|polio|dtp|campak|vaxigrip|infanrix|pentabio|\bvar\b|rabies|\btd\s*\d\b)\b/i;
const PAST_COMPLETED_PLAN_RE =
    /\b(?:(?:sudah|sdh|udah|telah|sebelumnya|kemarin|sempat|pernah)\s+(?:sempat\s+|pernah\s+)?(?:mencari|kontrol|periksa|berobat|cek|ambil|mengambil|rujuk|rawat\s+luka|dicabut|ditambal|suntik|injeksi|ke\s+poli)|(?:riwayat|riw\.?)\s+(?:suntik|injeksi|rawat\s+luka|cabut|tambal|cek|periksa|tes|ambil|terapi)|surat\s+rujukan\s+masih\s+berlaku)\b/i;
const NON_PLAN_KB_CONTEXT_RE =
    /\b(?:(?:tidak|tdk|tak|belum|blm)\s+(?:memakai|pakai|ikut|menggunakan)\s+kb|(?:karena|karna|krn|akibat|efek)\s+(?:memakai|pakai|penggunaan|suntik)\s+kb|haid\s+terakhir.*kb)\b/i;
const RELAPSE_OBAT_HABIS_RE =
    /\b(?:keluhan\s+kembali|muncul\s+kembali|timbul\s+kembali|kambuh|setelah\s+obat\s+habis)\b/i;
const POST_EXTRACTION_DENTAL_RE = /\bhabis\s+di\s*cabut\b/i;
const ACTIVE_SYMPTOM_IN_CLAUSE_RE =
    /\b(?:bengkak|bengak|gatal\w*|gatla\w*|gataul|panas(?!\s*$)|demam|demma|dmam|batuk\w*|btuk|btauk|pilek|pilk|pielk|bapil\w*|pusing|psuing|psing|puisng|uyun|nyeri|nyrei|nyei|nyerui|melilit|keluar\s+darah|(?:kanan|kiri)(?:sakit|nyeri|bengkak|gatal|luka)|(?:mengeluh\s+)?sakit\s+(?:kepala|gigi|gusi|perut|mata|telinga|tenggorok\w*|pinggang|punggung|sendi|kaki|badan|menelan|dari\b|pada\b|di\b)|(?:gigi|gusi|kaki|lutut|tangan|kepala|perut|dada|mata|telinga|pinggang|punggung)(?:\s+(?:yang|yg))?\s+sakit|(?:yang|yg)\s+(?:masih\s+)?(?:sakit|nyeri|bengkak|gatal|berdarah)|skt\s+(?:kepala|gigi|gusi|perut|mata|telinga|tenggorok\w*|pinggang|punggung|sendi|kaki|badan)|mual|nual|muntah|muntnah|diare|daire|mencret|sesak|sesek|keputihan|keutihan|kabur|kabbur|buram|kesemutan|goyang|berlubang|brlubang|berdarah|pendarahan|mimisan|telat\s+haid|kuning|amandel|amamndel|bisul\w*|lemas|lemes|meriang|mriang|sariawan|ruam|bintik|bentol|menggigil|mengi|kram|keseleo|terkilir|jatuh|terjatuh|tertimpa|terbentur|tertusuk|tersengat|kembung|mulas|mules|patah|pecah|bernanah|nanah|suara\s+hilang|serak|abses|cacar|varicela|pegal|benjolan|bau\s+mulut|dada\s+terasa\s+berat|terasa\s+berat|digigit|di\s+gigit|kll|lbp|chf|hhd|bph|ppok|impaksi)\b/i;
const REFILL_CONTINUATION_CLAUSE_RE =
    /^(?:sisa\s+(?:obat|arv|tpt|inh|kotri\w*|dtg|prep|\d)\b|seharusnya\s+sisa\b|s\.?d\.?\s+tgl\b|obat\s+\S+.*(?:habis|sisa|masih|tidak\s+diminum|tidk\s+diminum)|(?:tpt|inh|kotri\w*|dtg|3\s*hp|vit\w*|b6|amlo\w*|captopril|metformin|prep|arv|flukonasol\w*|doksisiklin\w*|acyclovir|salep)\b.*(?:habis|sisa|\d+\s*tab|hilang|pcs)|(?:lupa\s+bawa\s+)?kartu\s+kontrol|kartu\s+kontrol\s+lupa|minum\s+jam\s+\d|bolong\s+(?:minum\s+)?obat|bolong\s+\d+\s*(?:hari|hr)|(?:pasien\s+)?(?:minta\s+obat|bolong\s+minum|sempat\s+transit|tidak\s+konsisten|minum\s+obat\s+tpt|arv\s+di\s+rs\w*|tidak\s+ambil\s+obat|telat\s+ambil\s+obat|harus\s+ambil\s+obat)|rencana\s+pulkam|pengobatan\s+inh|terakhir\s+minum\s+prep|mau\s+lanjut\s+prep|rejimen\s+harian|vitamin\s+dari\s+dokter\s+masih\s+ada)/i;
const PURE_NO_COMPLAINT_BRIDGE_RE =
    /^(?:(?:saat\s+ini\s+)?(?:keluhan\s*:?\s*(?:\(\s*-\s*\)|-|tidak\s+ada|tdk\s+ada)|(?:tidak\s+ada|tdk\s+ada)\s+keluhan))$/i;
const FACILITY_CONTINUATION_CLAUSE_RE =
    /^(?:(?:ke|di)\s+)?(?:rs\w*|rumah\s+sakit|klinik|puskesmas|pkm)\b/i;
const WOUND_OP_TIMING_CLAUSE_RE =
    /^(?:operasi|op|post\s+op|setelah|stlh|pasca|akibat|karena|karna|krn)\s+/i;
const ACUTE_RECENT_HISTORY_RE =
    /^riwayat\s+(?:demam|panas|batuk|pilek|mual|muntah|diare|pusing|nyeri|sakit|sesak|gatal)\b.*\b(?:sejak|sjk|kemarin|tadi|\d+\s*(?:jam|hari|hr)|di\s+lingkungan\s+kerja)\b/i;
const LAB_CONTINUATION_CLAUSE_RE =
    /^(?:(?:dan\s+)?(?:asam\s+urat|kolesterol|kolestrol|gula(?:\s+darah)?|trigliserid\w*|darah\s+rutin|hb|urin\w*|feses|sputum|dahak|hiv|vct|hbsag|sifilis|tcm|lipid))$/i;

type RawPlanClause = { text: string; start: number; end: number };

function splitRawPlanClauses(rawText: string): RawPlanClause[] {
    const splitter =
        /(?:[\r\n;]+|(?<!\d)(?<!\b(?:rsup|rsud|rs|dr|sp|ny|tn|an|no|riw|kel))\.(?:\s+|$)|,+(?!\s*(?:unspecified|binocular|type\s+\d|without|with|yang|yg)\b)|(?<=\b(?:tidak|tdk|tak)\s+ada\s+keluhan)\s+(?=[a-z(])|(?=\s+(?:(?:dan\s+)?(?:saat\s+ini\s+)?(?:tidak\s+ada|tdk\s+ada|tak\s+ada|tanpa)\s+keluhan|sisa\s+obat\b|(?:dan|dsan|serta|&)\s+(?:mengeluh\w*|mengatakan|keluhan\w*|ingin\s+kontrol|kontrol\s+(?:tensi|gula|luka|rutin)|cek\s+|periksa\s+|dada\s+terasa|benjolan|pusing|sakit|nyeri|batuk|pilek|demam|gatal|mual|muntah|sesak)|(?<!^(?:(?:klg\s+)?(?:pasien|pasein|px|os|ibu|bapak|anak)\s+)?(?:dtg|datang\w*)\s*)(?:dengan|dgn|dg)\s+keluhan|(?<!\b(?:dengan|dgn|dg|tidak\s+ada|tdk\s+ada|tak\s+ada|tanpa|obat\s+habis)\s+)keluhan(?:\s+(?:lain\w*|saat\s+ini|tambahan))?|pasien\s+membawa|(?:dan\s+)?(?:ingin|mau|rencana)\s+(?:mencabut|cabut|dicabut|menambal|tambal|ditambal|dirawat|cek|rujuk|rawat|kb))\b))/gi;

    // Precompute parenthesized character positions so commas inside "(tdf=1,3tc=3,aluvia=6)"
    // never split a medication/parenthetical note in half.
    const inParens = new Uint8Array(rawText.length);
    let depth = 0;
    for (let i = 0; i < rawText.length; i++) {
        const ch = rawText[i];
        if (ch === '(') depth += 1;
        if (depth > 0) inParens[i] = 1;
        if (ch === ')' && depth > 0) depth -= 1;
    }

    const clauses: RawPlanClause[] = [];
    let lastIndex = 0;
    const pushSlice = (rawStart: number, rawEnd: number) => {
        let s = rawStart;
        let e = rawEnd;
        while (s < e && /[\s,;.]/.test(rawText[s] ?? '')) s += 1;
        while (e > s && /[\s,;.]/.test(rawText[e - 1] ?? '')) e -= 1;
        // Strip leading standalone conjunction ("dan ", "serta ") from span start so chained
        // moves never leave orphaned "dan" mismatches.
        const leadConj = /^(?:dan|serta)\s+/i.exec(rawText.slice(s, e));
        if (leadConj) {
            s += leadConj[0].length;
        }
        if (e > s) {
            clauses.push({ text: rawText.slice(s, e), start: s, end: e });
        }
    };

    for (const m of rawText.matchAll(splitter)) {
        if (m.index === undefined) continue;
        if (inParens[m.index] === 1) continue;
        pushSlice(lastIndex, m.index);
        lastIndex = m.index + m[0].length;
    }
    pushSlice(lastIndex, rawText.length);
    return clauses;
}

/**
 * Deterministic 0-ms cross-field recommendation detector.
 * Flags high-confidence misplaced clinical entries (e.g. "alergi udara dingin" typed
 * inside Keluhan tambahan, or "riwayat SNH" typed inside Keluhan) so clinicians get
 * a 1-click button to move them to the right SATUSEHAT-valid panel.
 */
export function detectCrossFieldSuggestions(
    currentArea: 'complaint' | 'personal_history' | 'education',
    rawText: string | null | undefined,
    compiled: CompiledDomainEntry[],
    normalizer?: CompiledClinicalNormalizer,
    options?: {
        complaintGlossary?: CompiledComplaintGlossary;
        currentDomainMatchedCount?: number;
    },
): CrossFieldSuggestion[] {
    const text = (rawText ?? '').trim();
    if (!text) return [];

    const suggestions: CrossFieldSuggestion[] = [];
    const seen = new Set<string>();

    const pushMatches = (
        domain: SnomedClinicalDomain,
        targetPanel: CrossFieldSuggestion['target_panel'],
        targetLabel: string,
        subText: string,
    ) => {
        // Prefer literal raw matching first so source_span matches the clinician's text verbatim
        // (e.g. "CKD", "SNH", "HT") and stripMovedPhrase removes it cleanly without leftovers.
        const rawRes = mapClinicalDomainTextWithGlossary(
            domain,
            subText,
            compiled,
            undefined,
        );
        const res = rawRes.items.some(
            (i) => i.status === 'matched' && i.snomed_code,
        )
            ? rawRes
            : mapClinicalDomainTextWithGlossary(
                  domain,
                  subText,
                  compiled,
                  normalizer,
              );
        for (const item of res.items) {
            if (
                item.status !== 'matched' ||
                !item.snomed_code ||
                !item.snomed_display ||
                item.assertion === 'absent'
            ) {
                continue;
            }
            let literalSpan = item.source_span;
            if (!subText.toLowerCase().includes(literalSpan.toLowerCase())) {
                const spanLower = literalSpan.toLowerCase();
                if (!spanLower.includes(' ')) {
                    let bestTok: string | null = null;
                    let bestDist = 3;
                    for (const tok of subText.match(/[A-Za-z0-9]+/g) ?? []) {
                        const d = boundedDamerauLevenshtein(
                            tok.toLowerCase(),
                            spanLower,
                            2,
                        );
                        if (d < bestDist) {
                            bestDist = d;
                            bestTok = tok;
                        }
                    }
                    if (bestTok) literalSpan = bestTok;
                }
            }
            const key = `${targetPanel}:${item.snomed_code}`;
            if (seen.has(key)) continue;
            seen.add(key);
            suggestions.push({
                target_panel: targetPanel,
                target_label: targetLabel,
                domain,
                source_span: literalSpan,
                term_id: item.term_id,
                snomed_code: item.snomed_code,
                snomed_display: item.snomed_display,
            });
        }
    };

    // 1. Allergy substance typed inside Keluhan, Riwayat, or Edukasi (scoped strictly to the
    //    clause starting at "alergi" so preceding "riwayat terapi pct, alergi -" NEVER leaks).
    if (ALLERGY_CUE_RE.test(text)) {
        const idx = text.search(ALLERGY_CUE_RE);
        const rawTail = idx >= 0 ? text.slice(idx) : text;
        const allergyClause =
            rawTail.split(/(?:[\r\n;.,]+)/)[0]?.trim() ?? rawTail;
        if (!ALLERGY_NEGATED_CUE_RE.test(allergyClause)) {
            pushMatches(
                'allergy_substance',
                'allergy',
                'Alergi pasien',
                allergyClause,
            );
        }
    }

    // 2. Care plan / visit intent ("kontrol luka jahit pada kaki kanan", "memperpanjang rujukan",
    //    "ambil obat ARV, sisa obat habis", "cek golda/lab", "tambal gigi", "fisioterapi") typed
    //    inside Keluhan. Operates per raw clause and coalesces adjacent refill/lab continuation
    //    clauses so moving to Rencana NEVER chops a sentence, swallows acute symptoms, or strands
    //    orphaned stock details ("sisa obat arv habis kemarin, tpt habis sabtu yll").
    const planCoveredSpans: string[] = [];
    if (currentArea === 'complaint') {
        const textHasImmunization = IMMUNIZATION_CLAUSE_RE.test(text);
        const rawClauses = splitRawPlanClauses(text);
        const ALLOW_SYMPTOM_PLAN_CODES = new Set([
            '55162003',
            '173307000',
            '1260193009',
        ]);
        const REFILL_PARENT_CODES = new Set([
            '103742009',
            '185389009',
            '1137457009',
            '1375995004',
        ]);
        const LAB_PARENT_CODES = new Set([
            '36048009',
            '77068002',
            '15220000',
            '171121004',
            '391366006',
            '26604007',
            '27171005',
        ]);

        for (let ci = 0; ci < rawClauses.length; ci++) {
            const clauseObj = rawClauses[ci];
            if (!clauseObj) continue;
            const rawClause = clauseObj.text;
            if (
                IMMUNIZATION_CLAUSE_RE.test(rawClause) ||
                PAST_COMPLETED_PLAN_RE.test(rawClause) ||
                (textHasImmunization && /\bkontrol\s+bayi\b/i.test(rawClause))
            ) {
                continue;
            }
            const normClause = normalizer
                ? normalizeClinicalText(rawClause, normalizer)
                : rawClause;
            const clauseForSymptomCheck = rawClause.replace(
                /\b(?:(?:air|minyak|kuah|mie|mi|kopi|teh|susu|knalpot)\s+panas)\b/gi,
                ' ',
            );
            const hasActiveSymptom =
                ACTIVE_SYMPTOM_IN_CLAUSE_RE.test(clauseForSymptomCheck) ||
                ACTIVE_SYMPTOM_IN_CLAUSE_RE.test(
                    normalizer
                        ? normalizeClinicalText(
                              clauseForSymptomCheck,
                              normalizer,
                          )
                        : clauseForSymptomCheck,
                );

            let matchedSpecificPlan = false;
            let matchedSpecificReferral = false;
            let matchedPattern: (typeof PLAN_PATTERNS)[number] | null = null;
            for (const p of PLAN_PATTERNS) {
                if (p.generic && (matchedSpecificPlan || hasActiveSymptom)) {
                    continue;
                }
                if (p.genericReferral && matchedSpecificReferral) continue;
                const m = p.regex.exec(rawClause) ?? p.regex.exec(normClause);
                if (!m) continue;
                if (
                    p.snomed_code === '389095005' &&
                    NON_PLAN_KB_CONTEXT_RE.test(rawClause)
                ) {
                    continue;
                }
                if (
                    p.snomed_code === '103742009' &&
                    RELAPSE_OBAT_HABIS_RE.test(rawClause)
                ) {
                    continue;
                }
                if (
                    p.snomed_code === '122856003' &&
                    POST_EXTRACTION_DENTAL_RE.test(rawClause)
                ) {
                    continue;
                }
                if (
                    hasActiveSymptom &&
                    !p.specificReferral &&
                    !p.genericReferral &&
                    !ALLOW_SYMPTOM_PLAN_CODES.has(p.snomed_code)
                ) {
                    // Never suggest ripping a mixed clause out of Keluhan if it also carries an
                    // unseparated acute symptom (e.g. "ANC RUTIN SKT PINGGANG", "kontrol luka bengkak").
                    continue;
                }
                if (!p.generic) matchedSpecificPlan = true;
                if (p.specificReferral) matchedSpecificReferral = true;
                matchedPattern = p;
                break;
            }

            if (!matchedPattern) continue;

            // Coalesce immediately following refill-stock or lab-analyte continuation clauses
            // so moving "pasien dtg untuk ambil obat arv, sisa obat arv habis kemarin, tpt habis sabtu yll"
            // or "kontrol gula, asam urat, kolesterol" keeps all related details together cleanly.
            let spanEnd = clauseObj.end;
            let nextIdx = ci + 1;
            while (nextIdx < rawClauses.length) {
                const nextObj = rawClauses[nextIdx];
                if (!nextObj) break;
                const nextText = nextObj.text;
                if (
                    REFILL_PARENT_CODES.has(matchedPattern.snomed_code) &&
                    PURE_NO_COMPLAINT_BRIDGE_RE.test(nextText)
                ) {
                    const afterBridge = rawClauses[nextIdx + 1];
                    if (
                        afterBridge &&
                        REFILL_CONTINUATION_CLAUSE_RE.test(afterBridge.text)
                    ) {
                        spanEnd = afterBridge.end;
                        ci = nextIdx + 1;
                        nextIdx += 2;
                        continue;
                    }
                }
                if (
                    /\b(?:keluhan|riwayat|rpd|batuk|diare|demam)\b/i.test(
                        nextText,
                    ) ||
                    ACTIVE_SYMPTOM_IN_CLAUSE_RE.test(nextText)
                ) {
                    break;
                }
                const isRefillCont =
                    REFILL_PARENT_CODES.has(matchedPattern.snomed_code) &&
                    REFILL_CONTINUATION_CLAUSE_RE.test(nextText);
                const isLabCont =
                    LAB_PARENT_CODES.has(matchedPattern.snomed_code) &&
                    LAB_CONTINUATION_CLAUSE_RE.test(nextText);
                const isFacilityCont =
                    Boolean(
                        matchedPattern.specificReferral ||
                        matchedPattern.genericReferral,
                    ) && FACILITY_CONTINUATION_CLAUSE_RE.test(nextText);
                const isWoundTimingCont =
                    matchedPattern.snomed_code === '225358003' &&
                    WOUND_OP_TIMING_CLAUSE_RE.test(nextText);
                if (
                    !isRefillCont &&
                    !isLabCont &&
                    !isFacilityCont &&
                    !isWoundTimingCont
                ) {
                    break;
                }
                spanEnd = nextObj.end;
                ci = nextIdx;
                nextIdx += 1;
            }

            const finalSpan = text.slice(clauseObj.start, spanEnd).trim();
            const key = `plan:${matchedPattern.snomed_code}`;
            if (seen.has(key)) continue;
            seen.add(key);
            planCoveredSpans.push(finalSpan.toLowerCase());
            suggestions.push({
                target_panel: 'plan',
                target_label: 'Rencana',
                domain: 'education',
                source_span: finalSpan,
                term_id: matchedPattern.term_id,
                snomed_code: matchedPattern.snomed_code,
                snomed_display: matchedPattern.snomed_display,
            });
        }
    }

    // 3. Personal history ("riwayat HT / SNH / DM") typed inside Keluhan or Edukasi.
    //    Inspect every riwayat/RPD cue independently, stop at non-RPD comma boundaries, skip
    //    therapy/lifestyle/trauma/contact histories, and NEVER move acute RPS symptoms
    //    ("riwayat demam", "riwayat batuk", "setiap makan muntah") to Riwayat penyakit dahulu.
    if (currentArea !== 'personal_history' && HISTORY_CUE_RE.test(text)) {
        for (const hm of text.matchAll(HISTORY_CUE_GLOBAL_RE)) {
            if (hm.index === undefined) continue;
            const rawTail = text.slice(hm.index);
            const hardChunk =
                rawTail
                    .split(
                        /(?:[\r\n;]+|\.\s+|\b(?:sekarang|skrg|saat\s+ini|keluhan|kontrol|cek|periksa|minta|rencana|ambil\s+obat|rujuk\w*|melanjutkan|rpo|all?ergi|namun|tetapi|tapi|setiap\s+makan|badan\s+terasa|dan\s+terasa)\b)/i,
                    )[0]
                    ?.trim() ?? rawTail;
            if (
                NON_RPD_RIWAYAT_RE.test(hardChunk) ||
                THIRD_PARTY_HISTORY_RE.test(hardChunk) ||
                ACUTE_RECENT_HISTORY_RE.test(hardChunk)
            ) {
                continue;
            }
            const commaSegs = hardChunk
                .split(/,+/)
                .map((s) => s.trim())
                .filter(Boolean);
            const keptSegs: string[] = [];
            for (let si = 0; si < commaSegs.length; si++) {
                const seg = commaSegs[si];
                if (!seg) continue;
                if (si === 0) {
                    keptSegs.push(seg);
                    continue;
                }
                const words = seg.split(/\s+/).filter(Boolean);
                if (
                    words.length > 3 ||
                    /\b(?:sejak|sjk|tadi|kemarin|hari|minggu|terasa|sakit|nyeri|demam|batuk|pilek|mual|muntah|diare|luka|tidak\s+memakai|anak|di\s+lingkungan)\b/i.test(
                        seg,
                    )
                ) {
                    break;
                }
                keptSegs.push(seg);
            }
            const histClause = keptSegs.join(', ');
            const histLower = histClause.toLowerCase();
            const coveredByPlan = planCoveredSpans.some((ps) =>
                ps.includes(histLower),
            );
            if (coveredByPlan) continue;

            const beforeCount = suggestions.length;
            pushMatches(
                'personal_history',
                'history_past',
                'Riwayat penyakit dahulu',
                histClause,
            );
            // Strip acute RPS symptom codes (Fever/Cough/Vomiting/Wound/etc.) from history_past
            // suggestions so acute illness narratives stay in Keluhan Utama.
            for (let i = suggestions.length - 1; i >= beforeCount; i--) {
                const sug = suggestions[i];
                if (
                    sug &&
                    sug.target_panel === 'history_past' &&
                    ACUTE_RPS_ONLY_CODES.has(sug.snomed_code)
                ) {
                    seen.delete(`history_past:${sug.snomed_code}`);
                    suggestions.splice(i, 1);
                }
            }
        }
    }

    // 4. Education ("KIE minum obat teratur") typed inside Keluhan or Riwayat
    if (currentArea !== 'education' && EDUCATION_CUE_RE.test(text)) {
        const idx = text.search(EDUCATION_CUE_RE);
        const tail = idx >= 0 ? text.slice(idx) : text;
        pushMatches('education', 'education', 'Edukasi', tail);
    }

    // 4. Acute symptom/complaint typed inside Edukasi or Riwayat (gentle: only when current domain has 0 matches
    //    and no educational/conditional instruction phrasing or empty/negated history placeholder is present)
    if (
        currentArea !== 'complaint' &&
        (options?.currentDomainMatchedCount ?? 0) === 0 &&
        options?.complaintGlossary &&
        !EDUCATION_INSTRUCTION_RE.test(text) &&
        !ALLERGY_CUE_RE.test(text) &&
        !HISTORY_EMPTY_TOKEN_RE.test(text.replace(/^[-*\s.,]+|[-*\s.,]+$/g, ''))
    ) {
        const comp = mapComplaintTextWithGlossary(
            'additional_complaint',
            text,
            options.complaintGlossary,
            normalizer,
        );
        for (const item of comp.items) {
            if (
                item.status !== 'matched' ||
                !item.snomed_code ||
                !item.snomed_display ||
                item.snomed_code === '248264000' ||
                item.assertion === 'absent'
            ) {
                continue;
            }
            const key = `additional_complaint:${item.snomed_code}`;
            if (seen.has(key)) continue;
            seen.add(key);
            suggestions.push({
                target_panel: 'additional_complaint',
                target_label: 'Keluhan tambahan',
                domain: 'personal_history',
                source_span: item.source_span,
                term_id: item.term_id,
                snomed_code: item.snomed_code,
                snomed_display: item.snomed_display,
            });
        }
    }

    return suggestions.slice(0, 5);
}
