import type {
    ClinicalDomainSnomedItem,
    ComplaintSnomedItem,
    ComplaintSourceField,
    DomainSnomedSourceField,
    SnomedClinicalDomain,
    SnomedFindingCandidate,
    SnomedReviewCandidate,
} from './snomed.schema.ts';

export type AmbiguousPhraseEntry = {
    phrase_id: string;
    reason: string;
    candidates: SnomedReviewCandidate[];
};

export type CompiledAmbiguousMap = ReadonlyMap<string, AmbiguousPhraseEntry>;

export function normalizeStandaloneKey(rawText: string): string {
    return rawText
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function compileAmbiguousPhraseRows(
    rows: ReadonlyArray<{
        phrase_id: string;
        snomed_code: string;
        preferred_term: string;
        label_id: string;
        reason: string;
    }>,
): CompiledAmbiguousMap {
    const map = new Map<string, AmbiguousPhraseEntry>();
    for (const row of rows) {
        const key = normalizeStandaloneKey(row.phrase_id);
        if (!key) continue;
        let entry = map.get(key);
        if (!entry) {
            entry = { phrase_id: key, reason: row.reason, candidates: [] };
            map.set(key, entry);
        }
        if (
            entry.candidates.length < 4 &&
            !entry.candidates.some((c) => c.kode === row.snomed_code)
        ) {
            entry.candidates.push({
                kode: row.snomed_code,
                preferred_term: row.preferred_term,
                label_id: row.label_id,
            });
        }
    }
    return map;
}

const AMBIG_CLAUSE_NOISE_RE =
    /^(?:(?:pasien|px|os|ibu|bapak|anak)\s+)?(?:dtg|datang\w*)?\s*(?:dengan\s+|dgn\s+|dg\s+)?(?:keluhan\s+|mengeluh(?:kan)?\s+|ada\s+|terasa\s+)+/i;
const AMBIG_CLAUSE_TAIL_RE =
    /\s+(?:(?:sejak|sjk|dari|selama|sudah|sdh)\s+.*|\(\s*[+-]\s*\)|[+-])$/i;

export function matchAmbiguousStandaloneComplaint(
    sourceField: ComplaintSourceField,
    rawText: string,
    ambiguousMap: CompiledAmbiguousMap,
): ComplaintSnomedItem | null {
    const trimmed = rawText.trim();
    if (!trimmed) return null;
    const key = normalizeStandaloneKey(trimmed);
    const rule = ambiguousMap.get(key);
    if (!rule || rule.candidates.length < 2) return null;

    return {
        source_field: sourceField,
        source_span: trimmed,
        term_id: trimmed,
        assertion: 'present',
        status: 'needs_review',
        snomed_code: null,
        snomed_display: null,
        reason: rule.reason,
        method: 'literal_gate',
        candidates: rule.candidates,
    };
}

export function matchAmbiguousClauseComplaint(
    sourceField: ComplaintSourceField,
    clauseSpan: string,
    assertion: ComplaintSnomedItem['assertion'],
    ambiguousMap: CompiledAmbiguousMap,
): ComplaintSnomedItem | null {
    if (assertion !== 'present') return null;
    const trimmed = clauseSpan.trim();
    if (!trimmed) return null;
    const stripped = trimmed
        .replace(AMBIG_CLAUSE_NOISE_RE, '')
        .replace(AMBIG_CLAUSE_TAIL_RE, '')
        .trim();
    const key = normalizeStandaloneKey(stripped);
    let rule = key ? ambiguousMap.get(key) : undefined;
    if (!rule) {
        for (const phrase of [
            'masuk angin',
            'panas dalam',
            'keluhan lambung',
        ]) {
            if (key.includes(phrase)) {
                rule = ambiguousMap.get(phrase);
                if (rule) break;
            }
        }
    }
    if (
        !rule &&
        /\bradang\b/i.test(key) &&
        !/\bradang\s+(?:tenggorokan|amandel|sendi|gusi|telinga|usus|paru|mata|kulit)\b/i.test(
            key,
        )
    ) {
        const wordCount = key.split(/\s+/).filter(Boolean).length;
        if (wordCount <= 3) {
            rule = ambiguousMap.get('radang');
        }
    }
    if (!rule || rule.candidates.length < 2) return null;

    return {
        source_field: sourceField,
        source_span: trimmed,
        term_id: stripped || trimmed,
        assertion,
        status: 'needs_review',
        snomed_code: null,
        snomed_display: null,
        reason: rule.reason,
        method: 'literal_gate',
        candidates: rule.candidates,
    };
}

export function matchAmbiguousStandaloneDomain(
    domain: SnomedClinicalDomain,
    rawText: string,
    ambiguousMap: CompiledAmbiguousMap,
    sourceField?: DomainSnomedSourceField,
): ClinicalDomainSnomedItem | null {
    const trimmed = rawText.trim();
    if (!trimmed) return null;
    const key = normalizeStandaloneKey(trimmed);
    const rule = ambiguousMap.get(key);
    if (!rule || rule.candidates.length < 2) return null;

    return {
        domain,
        ...(sourceField ? { source_field: sourceField } : {}),
        source_span: trimmed,
        term_id: trimmed,
        assertion: 'present',
        status: 'needs_review',
        snomed_code: null,
        snomed_display: null,
        reason: rule.reason,
        method: 'literal_gate',
        candidates: rule.candidates,
    };
}

const LEFT_INPUT_RE = /\b(?:kiri|sinistra|left)\b/i;
const RIGHT_INPUT_RE = /\b(?:kanan|dextra|right)\b/i;

export async function applyLateralityFidelityGate(
    item: ComplaintSnomedItem,
    fieldText: string,
    searchFindings: (
        query: string,
        limit: number,
    ) => Promise<{ candidates: SnomedFindingCandidate[] }>,
): Promise<ComplaintSnomedItem> {
    if (
        item.status !== 'matched' ||
        !item.snomed_code ||
        !item.snomed_display
    ) {
        return item;
    }

    const display = item.snomed_display;
    const hasLeftDisplay = /\bleft\b/i.test(display);
    const hasRightDisplay = /\bright\b/i.test(display);
    const hasLeftInput = LEFT_INPUT_RE.test(fieldText);
    const hasRightInput = RIGHT_INPUT_RE.test(fieldText);

    const contradictsLeft = hasLeftDisplay && hasRightInput && !hasLeftInput;
    const contradictsRight = hasRightDisplay && hasLeftInput && !hasRightInput;
    if (!contradictsLeft && !contradictsRight) return item;

    const correctedQuery = contradictsLeft
        ? display.replace(/\bleft\b/gi, 'right')
        : display.replace(/\bright\b/gi, 'left');
    const neutralQuery = display
        .replace(/\b(?:left|right)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    const candidates: SnomedReviewCandidate[] = [];
    for (const q of [correctedQuery, neutralQuery]) {
        if (!q) continue;
        const found = await searchFindings(q, 3);
        for (const cand of found.candidates) {
            if (cand.kode === item.snomed_code) continue;
            if (candidates.some((x) => x.kode === cand.kode)) continue;
            candidates.push({
                kode: cand.kode,
                preferred_term: cand.preferred_term,
            });
            if (candidates.length >= 3) break;
        }
        if (candidates.length >= 3) break;
    }
    candidates.push({
        kode: item.snomed_code,
        preferred_term: item.snomed_display,
    });

    return {
        ...item,
        status: 'needs_review',
        snomed_code: null,
        snomed_display: null,
        reason: contradictsLeft
            ? 'Teks menyebut sisi kanan, tetapi kode SNOMED menunjuk sisi kiri. Pilih sisi yang benar.'
            : 'Teks menyebut sisi kiri, tetapi kode SNOMED menunjuk sisi kanan. Pilih sisi yang benar.',
        candidates: candidates.slice(0, 4),
    };
}

// Universal anatomical-fidelity rules: an LLM-suggested SNOMED finding that names a
// specific organ/body-site (e.g. "Right upper quadrant pain", "Pain of right upper arm",
// "Pain in tooth pulp") MUST be backed by a corresponding organ cue in the field text.
const ANATOMICAL_EVIDENCE_RULES: ReadonlyArray<{
    displayRe: RegExp;
    inputCueRe: RegExp;
}> = [
    {
        displayRe:
            /\b(?:quadrant|abdomen|abdominal|stomach|epigastric|belly|gastric)\b/i,
        inputCueRe:
            /\b(?:perut|abdom\w*|lambung|maag\w*|magh?|ulu\s*hati|epigast\w*|mulas|mules|kembung|kuadran|stomach)\b/i,
    },
    {
        displayRe:
            /\b(?:upper\s+arm|forearm|arm|shoulder|elbow|wrist|hand|finger)\b/i,
        inputCueRe:
            /\b(?:lengan|tangan|bahu|pundak|siku|pergelangan\s+tangan|jari|arm|hand|shoulder|elbow|wrist|finger)\b/i,
    },
    {
        displayRe:
            /\b(?:tooth|teeth|dental|pulp|dentin|gingiv\w*|gum|gums|molar|incisor|jaw)\b/i,
        inputCueRe:
            /\b(?:gigi\w*|gg|gusi|pulpa|geraham|taring|rahang|mahkota|akar|karies|caries|tambal|cabut|tooth|teeth|dental|gum|jaw)\b/i,
    },
    {
        displayRe:
            /\b(?:lower\s+limb|leg|thigh|calf|knee|ankle|foot|feet|toe|heel)\b/i,
        inputCueRe:
            /\b(?:kaki|tungkai|paha|betis|lutut?|tumit|pergelangan\s+kaki|telapak\s+kaki|leg|foot|knee|ankle|thigh|calf)\b/i,
    },
    {
        displayRe:
            /\b(?:chest|thorac\w*|cardiac|heart|lung|pulmon\w*|breast|mammary)\b/i,
        inputCueRe:
            /\b(?:dada|jantung|paru|payudara|sesak|napas|nafas|batuk|chest|thorac\w*|cardiac|heart|lung|breast)\b/i,
    },
    {
        displayRe:
            /\b(?:eye|eyelid|ocular|periorbital|conjunctiv\w*|cornea|retina|visual|vision)\b/i,
        inputCueRe:
            /\b(?:mata|kelopak|penglihatan|pandangan|kabur|buram|belek\w*|eye|ocular|vision|visual|conjunctiv\w*)\b/i,
    },
    {
        displayRe:
            /\b(?:ear|aural|otitis|tympanic|auditory|tinnitus|hearing)\b/i,
        inputCueRe:
            /\b(?:telinga|kuping|pendengaran|berdenging|berdengung|congek|ear|otit\w*|aural|hearing)\b/i,
    },
    {
        displayRe:
            /\b(?:throat|pharyn\w*|tonsil\w*|laryn\w*|swallow\w*|esophag\w*)\b/i,
        inputCueRe:
            /\b(?:tenggorok\w*|amandel|tonsil\w*|telan|menelan|radang|serak|throat|pharyn\w*|swallow\w*)\b/i,
    },
    {
        displayRe: /\b(?:headache|migraine|head|scalp|forehead|temple)\b/i,
        inputCueRe:
            /\b(?:kepala|kpl|pusing|migrain\w*|cephalg\w*|dahi|kening|pelipis|kulit\s+kepala|head|scalp)\b/i,
    },
    {
        displayRe: /\b(?:neck|cervical|nuchal)\b/i,
        inputCueRe: /\b(?:leher|tengkuk|neck|cervical)\b/i,
    },
    {
        displayRe: /\b(?:back|lumbar|spine|spinal|flank|buttock|gluteal)\b/i,
        inputCueRe:
            /\b(?:punggung|pinggang|tulang\s+belakang|bokong|pantat|lbp|back|lumbar|spine)\b/i,
    },
    {
        displayRe:
            /\b(?:urin\w*|bladder|kidney|renal|pelvic|vagin\w*|uter\w*|prostat\w*|penis|scrot\w*|testic\w*)\b/i,
        inputCueRe:
            /\b(?:kencing|kemih|bak|anyang|ginjal|panggul|vagina|keputihan|haid|mens\w*|rahim|prostat|urin\w*|bladder|kidney|pelvic)\b/i,
    },
];

export function isHallucinatedOrganDisplay(
    displayText: string,
    fieldText: string,
): boolean {
    for (const rule of ANATOMICAL_EVIDENCE_RULES) {
        if (
            rule.displayRe.test(displayText) &&
            !rule.inputCueRe.test(fieldText)
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Strips extrinsic anatomical hallucinations from LLM complaint items and candidate pills.
 * Example: bare directional text "pxz datang untuk atas kanan" MUST NEVER emit
 * "Right upper quadrant pain", "Pain of right upper arm", or "Pain in tooth pulp".
 */
export function applyAnatomicalHallucinationGate(
    item: ComplaintSnomedItem,
    fieldText: string,
): ComplaintSnomedItem {
    const cleanCandidates = (item.candidates ?? []).filter(
        (c) => !isHallucinatedOrganDisplay(c.preferred_term, fieldText),
    );

    if (
        item.status === 'matched' &&
        item.snomed_display &&
        isHallucinatedOrganDisplay(item.snomed_display, fieldText)
    ) {
        return {
            ...item,
            status: 'narrative_only',
            snomed_code: null,
            snomed_display: null,
            reason: 'Teks tidak menyebut organ/lokasi anatomis secara jelas; dicatat sebagai narasi.',
            method: 'no_candidate_gate',
            candidates: undefined,
        };
    }

    if (item.status === 'needs_review') {
        if (
            (item.candidates?.length ?? 0) > 0 &&
            cleanCandidates.length === 0
        ) {
            return {
                ...item,
                status: 'narrative_only',
                snomed_code: null,
                snomed_display: null,
                reason: 'Keterangan lokasi/keluhan belum menyebut organ atau gejala spesifik; dicatat sebagai narasi.',
                method: 'no_candidate_gate',
                candidates: undefined,
            };
        }
        return {
            ...item,
            ...(cleanCandidates.length > 0
                ? { candidates: cleanCandidates }
                : { candidates: undefined }),
        };
    }

    return item;
}

const EXPLICIT_RESOLVED_CUE_RE =
    /\b(?:(?:sudah|sdh)\s+(?:hilang|sembuh|reda|turun|berhenti|membaik|berkurang|tidak|tdk|diangkat|baik|normal)|hilang\s+sendiri|(?:tidak|tdk)(?:\s+[a-z]+){0,3}\s+lagi|(?:seka?s?ra?ng|skrg|kini|saat\s+ini|hari\s+ini)\s+(?:(?:sudah|sdh)\s+)?(?:hilang|sembuh|reda|turun|berhenti|membaik|(?:tidak|tdk)\s+(?:terasa\s+)?(?:sakit|nyeri|demam|panas|batuk|pusing|mual|muntah|gatal|bengkak|sesak))|sembuh|mereda|membaik|diangkat|riwayat|dulu|pernah|bekas|post\s+op|pasca\s+op)\b/i;

const EXPLICIT_ABSENT_CUE_RE =
    /\(\s*-\s*\)|(?:[a-z0-9]|\s)-\s*(?:[,;.\s]|$)|\b(?:tidak|tdk|tak|gak|ga|gk|tanpa|disangkal|negatif|bukan|belum|nihil|none)\b/i;

/**
 * Prevents Layer 2 AI from misclassifying an active complaint with an onset duration
 * (e.g. "jempol kiri tertimpa kursi sejak 1minngu yll") as `resolved`, or fabricating
 * `absent` when no negation cue exists anywhere in the field text.
 */
export function applyAssertionGroundingGate(
    item: ComplaintSnomedItem,
    fieldText: string,
): ComplaintSnomedItem {
    if (
        item.assertion === 'resolved' &&
        !EXPLICIT_RESOLVED_CUE_RE.test(fieldText)
    ) {
        return {
            ...item,
            assertion: 'present',
            reason: null,
        };
    }
    if (
        item.assertion === 'absent' &&
        !EXPLICIT_ABSENT_CUE_RE.test(fieldText)
    ) {
        return {
            ...item,
            assertion: 'present',
            reason: null,
        };
    }
    return item;
}
