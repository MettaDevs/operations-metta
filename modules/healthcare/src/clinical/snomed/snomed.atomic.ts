import type {
    ClinicalAssertion,
    ComplaintSnomedItem,
    ComplaintSourceField,
} from './snomed.schema.ts';
import {
    normalizeClinicalText,
    type CompiledClinicalNormalizer,
} from './snomed.normalizer.ts';
import {
    matchAmbiguousClauseComplaint,
    matchAmbiguousStandaloneComplaint,
    type CompiledAmbiguousMap,
} from './snomed.decision-gate.ts';

export type GlossaryEntry = {
    phrase_id: string;
    term_id: string;
    snomed_code: string;
    snomed_display: string;
    assertion_override: ClinicalAssertion | null;
    priority: number;
};

type CompiledGlossaryGroup = {
    phrase_id: string;
    pattern: RegExp;
    priority: number;
    entries: GlossaryEntry[];
};

const LIST_NEGATION_PREFIX_RE =
    /^(?:tidak\s+ada|tdk\s+ada|tanpa|disangkal|belum\s+ada|tidak\s+ditemukan|(?:(?:pasien|px|os|ibu|bapak|anak)\s+)?(?:tidak|tdk|tak)\s+(?:mengeluh(?:kan)?|merasa(?:kan)?))\b/i;
const NO_COMPLAINTS_PREFIX_RE =
    /^(?:(?:tidak\s+ada|tdk\s+ada|tanpa)\s+keluhan(?:\s+(?:lain\w*|tambahan|tmbhan|saat\s+ini|sekarang|berarti|spesifik|khusus|sakit))?\s*$|keluhan\s+lain\w*\s+(?:disangkal|tidak\s+ada|tdk\s+ada|-|\(\s*-\s*\)))/i;
const NEGATED_NAMED_COMPLAINT_PREFIX_RE =
    /^(?:tidak\s+ada|tdk\s+ada|tanpa)\s+keluhan\s+(?!(?:lain\w*|tambahan|tmbhan|saat\s+ini|sekarang|berarti|spesifik|khusus)(?:\s|$)|sakit\s*$)/i;
const CONTRAST_PIVOT_RE = /^(?:tapi|tp|tetapi|namun|hanya|cuma|melainkan)\b/i;
const NEGATION_INLINE_RE =
    /\(\s*-\s*\)|\b(?:tidak\s+ada|tdk\s+ada|tidak|tdk|tanpa|disangkal|negatif|bukan|belum\s+ada)\b|(?:[a-z0-9:]|\s)-\s*$/i;
// Indonesian positive clinical idioms whose wording includes a negation word
// (e.g. "tidak nyaman", "tidak bisa tidur", "gula darah tidak terkontrol", "demam tidak turun").
// Masking these before clause-level negation detection stops them from falsely flipping
// neighboring symptoms in the same clause to `absent` (Disangkal).
const LEXICALIZED_POSITIVE_NEG_RE =
    /\b(?:(?:merasa\s+)?(?:tidak|tdk|tak|gak|ga|gk)\s+nyaman(?:\s+saat\s+makan)?|(?:tidak|tdk|tak|gak|ga|gk)\s+enak(?:\s+badan)?|(?:tidak|tdk|tak|gak|ga|gk)\s+(?:bisa|dapat|mampu)\s+(?:tidur|bab|bak|kencing|berkemih|makan|menelan|jalan|berjalan|duduk|berdiri|bergerak|mengunyah|membuka\s+mulut)|(?:tidak|tdk|tak|gak|ga|gk)\s+(?:mau|nafsu)\s+makan|(?:tidak|tdk|tak|gak|ga|gk)\s+(?:teratur|terkontrol|normal|jelas|lancar|keluar|tuntas|puas|sembuh|membaik|turun|hilang|berkurang|reda|sadar|fokus|nyenyak|stabil|teraba|terdengar|menjalar|berdahak|disertai\s+dahak|berbau|berlendir|dipicu(?:\s+oleh\s+\w+)*|sebanyak\s+ini|separah\s+ini|seperti\s+ini)|(?:tidak|tdk|tak|gak|ga|gk)\s+(?:menstruasi|haid|mens|datang\s+bulan|bab|bak|kencing)|(?:belum|blm)\s+(?:bab|bak|haid|menstruasi|mens|sembuh|membaik|turun|hilang|berkurang|reda|tidur|makan|buang\s+air))\b/gi;
const NON_FEVER_PANAS_RE =
    /\b(?:(?:air|minyak|kuah|mie|mi|kopi|teh|susu|makan(?:an)?|minum(?:an)?|knalpot|besi|setrika|kompor|panci|wajan|uap|cuaca|matahari|sinar|benda|oli|aspal)\s+panas|panas\s+(?:matahari|cuaca|terik))\b/gi;
const FAMILY_CONTACT_NEG_CLAUSE_RE =
    /^(?:riwayat\s+)?keluarga\s+.+(?:-|\(\s*-\s*\)|disangkal|tidak\s+ada|tdk\s+ada)\s*$/i;
const THIRD_PARTY_CONTACT_CLAUSE_RE =
    /(?:\b(?:kontak(?:\s+erat)?(?:\s+dengan)?|tertular\s+dari|di\s+lingkungan\s+kerja)\b.*\b(?:teman|rekan|tetangga|pasien|suami|istri|ayah|ibu|anak|orang\s+tua|keluarga|batuk|tb|tbc)\b|\b(?:teman\s+kerja|rekan\s+kerja|tetangga|suami|istri|ayah|ibu\s+pasien)\s+(?:yang\s+|yg\s+)?(?:batuk|positif|sakit|tb|tbc|hiv|sifilis|merokok)\b|\briwayat\s+batuk\s+di\s+lingkungan\s+kerja\b)/i;
const PAST_DRUG_SIDE_EFFECT_CLAUSE_RE =
    /\b(?:(?:dulu\s+pernah|pernah)\s+(?:minum|akses|konsumsi|pakai)\b.*\b(?:jadi\s+(?:di)?stop|dihentikan|berhenti\s+(?:minum|konsumsi))|jadi\s+(?:di)?stop(?:\s+(?:minum|akses|konsumsi|pakai))?)\b/i;
const NORMAL_BP_UPDATE_RE =
    /\btensi(?:\s+darah(?:nya)?)?\s+(?:sudah\s+|sdh\s+)?normal\b/i;
const CURRENT_NO_COMPLAINTS_TEXT_RE =
    /(?:\b(?:sekarang|skrg|saat\s+ini|hari\s+ini|sudah|sdh)\s+(?:tidak|tdk|tak)\s+ada\s+keluhan\b|\bkeluhan\s*:?\s*(?:tidak\s+ada|tdk\s+ada|tidaka\s+ada|-(?=\s|$|[,.;])))/i;
const RIWAYAT_PREFIX_CLAUSE_RE =
    /\b(?:riwayat|riw\.?|rpd)\b(?!\s+(?:demam|panas|batuk|pilek|mual|muntah|diare|kejang)\s+(?:sejak|sjk|\d+\s*(?:jam|hari|hr)))/i;
const ORGAN_SCOPED_NO_COMPLAINT_RE =
    /\b(?:(?:bak|bab|kencing|gigi|mata|telinga)\s*(?:\/\s*(?:bab|bak))?\s+(?:tidak\s+ada|tdk\s+ada|tanpa)\s+(?:keluhan|masalah)|masalah\s+(?:kencing|bak|bab)\s+(?:tidak\s+ada|tdk\s+ada))\b/i;
const POLI_REFERRAL_ORGAN_MASK_RE =
    /\bpoli\s+(?:jantung|paru|mata|tht(?:-?kl)?|saraf|syaraf|kulit(?:\s+kelamin)?|gigi|jiwa|bedah|anak|kandungan|obgyn|penyakit\s+dalam|dalam|urologi|ortopedi|orthopedi|rehab(?:ilitasi)?\s*medik)\b/gi;
const TEMPORAL_UPDATE_RE =
    /\b(?:hari\s+ini|seka?s?ra?ng|skrg|saat\s+ini|kini|tadi\s+pagi)\b/i;
const STANDALONE_NO_COMPLAINTS_RE =
    /^(?:tidak\s+ada\s*\d*|tdk\s+ada|tak|taa|nihil|none|no\s+complaints?)$/i;
const MID_CLAUSE_NEG_SUBJECT_ONLY_RE =
    /^(?:pasien|pasin|px|os|kel(?:uhan)?(?:\s+(?:lain\w*|tambahan|tmbhan|saat\s+ini))?|tapi|tp|tetapi|namun|saat\s+ini|sekarang|skrg|datang|pasien\s+datang|px\s+datang|os\s+datang)$/i;
const NEG_JOIN_BLOCK = new Set([
    'tidak',
    'tdk',
    'tak',
    'tanpa',
    'bukan',
    'belum',
    'blm',
    'kurang',
    'yang',
    'yg',
]);
const WOUND_CARE_VISIT_CLAUSE_RE =
    /\b(?:(?:kontrol|konrol|rawat|perawatan|ganti\s+(?:perban|verban|balutan)|aff\s+(?:hecting|jahitan)|buka\s+jahit\w*|lepas\s+jahit\w*)\s+(?:luka|jahit\w*)|ganti\s+perban)\b/i;
const ACTIVE_WOUND_SYMPTOM_RE =
    /\b(?:berdarah|perdarahan|bernanah|nanah|nyeri|sakit|bengkak|gatal|infeksi|merah|kemerahan)\b/i;
const HILANG_TIMBUL_RE = /\bhilang\s+timbul\b/i;
const RELAPSE_RE =
    /\b(?:mulai\s+.+\s+lagi|kambuh(?:\s+lagi)?|muncul\s+lagi|timbul\s+lagi|(?:demam|panas|sakit|nyeri|batuk|pilek|mual|muntah|diare|sesak|pusing|gatal)\s+lagi|kembali\s+(?:demam|panas|sakit|nyeri|batuk|muncul|timbul|kambuh))\b/i;
const RESOLUTION_INLINE_RE =
    /\b(?:(?:sudah|sdh)\s+(?:hilang|sembuh|reda|turun|berhenti|membaik|berkurang|kering|tdk|tidak)|(?<!\b(?:tidak|tdk|tak|belum|blm|kurang|mau)\s+)membaik(?=\s|$|[,.;:])|(?:tidak|tdk)(?:\s+[a-z]+){0,3}\s+lagi|(?:kini|seka?s?ra?ng|skrg|saat\s+ini|hari\s+ini|kemarin)\s+(?:(?:sudah|sdh)\s+)?(?:hilang|sembuh|reda|turun|berhenti|membaik|kering|(?:tidak|tdk)\s+(?:terasa\s+)?(?:sakit|nyeri|demam|panas|batuk|pusing|mual|muntah|gatal|bengkak|sesak))|hilang\s+sendiri)\b/i;
const BARE_NEGATED_PAIN_RE =
    /(?<![a-z0-9])(?:tidak|tdk)\s+(?:terasa\s+)?(?:sakit|nyeri)(?![a-z0-9])/i;
const INCOMPLETE_DIRECTIONAL_INTRO_RE =
    /^(?:(?:px\w*|pasien|os)\s+)?(?:datang\s+)?(?:untuk|utk|mau|ingin|kontrol|periksa|cek)\s+(?:bagian\s+)?(?:(?:atas|bawah|depan|belakang|kanan|kiri|samping|tengah)\s*){1,4}$/i;
const POSITIVE_INLINE_RE = /\(\s*\+\s*\)|(?:\s|^)\+\s*$/;
const UNCERTAIN_RE = /\b(?:mungkin|curiga|suspek|diduga|kemungkinan)\b|\?/i;
const UNKNOWN_SHORTHAND_RE = /^\s*(?:bp|bapik|kp|ku)\s*[+-]?\s*$/i;

// Administrative visit reasons that are not clinical findings (< 404684003).
const VISIT_REASON_RE =
    /\b(?:kontrol\w*|kotrol|kntrol|kontro\s+hamil|imunisasi|imunis\w*|pro\s*imun\w*|\bimun\b|vaksin\w*|for\s+vacc|\bvacc\b|\bv\.\s+[a-z]|pcv\s*\d*|polio\s*\d*|\bipv\b\s*\d*|hexa\w*\s*\d+|rota(?:virus|vac)?\s*\d+|vaxigrip|infanrix|promil|program\s+hamil|program\s+kehamilan|evaluasi\s+folikel|konsul\w*|preksa\s+gigi|priksa\s+(?:gigi|kehamilan)|posyandu|surat\s+(?:ket(?:erangan)?\s+)?(?:sehat|sehak|sakit|disabilitas)|suket\s+sehat|surat\s+keterangan|mencari\s+(?:sks|resep|obat|surat)|minta\s+(?:surat\s+)?(?:rujukan|obat)|\bsks\b|perpanjang\s+(?:surat\s+)?rujukan|rujukan|\brujuk\b|layanan\s+ambulan\w*|siaga\s+antar|prolanis|sdidtk|\bukk\b|caten|catin|calon\s+pengantin|calon\s+jamaah\s+haji|\bpkg\b|\bmcu\b|\bprb\b|\banc\b|\bpsa\b|perawatan\s+saluran\s+akar|perawatan\s+gigi|pasang\s+gigi\s+palsu|buat\s+gigi\s+palsu|check\s*-?\s*up|blood\s+prea?ss?ure\s+check|wound\s+care|f\.?up\s+open\s+wound|aff\s+(?:hecting|jahitan)|do\s+inj(?:ection)?|suntik\s+vitamin|suntik\s+streptom\w*|injeksi\s+rutin\s+tb|pro\s+tindik|\btindik\b|maintenance\s+program|kunjungan\s+online|suntik\s+kb|kb\s+suntik|(?:lepas|pasang)(?:\s+dan\s+(?:pasang|lepas))?\s+kb|ingin\s+kb|kb\s*\d+\s*bln|implant|implan|cek\s+(?:tensi|tekanan\s+darah|lab|gula|kolesterol|kesehatan|golongan|gigi|mata|telinga|vct|hiv|tpha|dl|urin\w*|antigen|ttv|fungsi\s+ginjal|dahak)|pengecekan\s+ttv|swab\s+antigen|mant(?:oux|ok)\s*test?|pap\s*smear|ganti\s+(?:selang\s+kencing|kateter)|mengecek\s+lipid|periksa\s+(?:hamil|kehamilan|gigi|mata|telinga|kesehatan|darah\s+ibu\s+hamil|setelah\s+melahirkan)|pemeriksaan\s+(?:gigi|kehamilan|hpv|tekanan\s+darah|gula\s+darah|asam\s+urat|kesehatan(?:\s+(?:rutin|gratis))?|personel\s+berkala)|memeriksakan\s+(?:gigi|keadaan\s+gigi)|membersihkan\s+karang\s+gigi|bersihkan\s+(?:karang\s+)?gigi\w*|menambal\s+gigi|nambal\s+gigi|tambalan|ganti\s+perban|perawatan\s+behel|fisioterapi|\busg\b|melanjutkan\s+terapi|ingin\s+(?:ditambal|dicabut|mencabut\w*|dirawat|dilakukan\s+perawatan)|ppia|var\s+(?:ke|iii|\d)|\bckg\b|timbang|homecare|kunjungan\s+sehat|informasi\s+kesehatan|\bphbs\b|perilaku\s+hidup\s+bersih|tumbuh\s+kembang|(?:ambil|mbil|mengambil)\s+(?:obat|arv|dosis|hasil)|start\s+arv|akses\s+prep|memulai\s+prep|meth?adone?|obat(?:nya)?\s+habis|obat\s+sudah\s+habis|sisa\s+obat|bolong\s+minum\s+obat|tanpa\s+obat|melanjutkan\s+perawatan|lanjutkan\s+perawatan|melanjutkan\s+pengobatan|melanutkn\s+pengobatan|lanjut\s+perawatan|mencabut\w*\s+gigi\w*|cabut\s+gigi|tambal\s+gigi|scalling|scaling|tes\s+(?:hiv|ims|vct)|skrining)\b/i;

const METADATA_ONLY_RE =
    /^(?:sejak(?:\s+kemarin|\s+\d+\s+(?:hari|minggu|bulan|tahun|jam)(?:\s+(?:smrs|yll|lalu))?)?|selama|sudah|sudah\s+berobat|belum\s+minum\s+obat|riwayat(?:\s+(?:penyakit|terapi))?\s*:?\s*[+-]?|riw\.?|riwayatterapi\s*:?\s*-?|rpo\s*:?.*|pajanan\s*:?.*|sering\s+telat\s+makan|(?:pasien|px|os)(?:\s+(?:datang|mengeluh\w*|mengatakan|memiliki|dengan|sudah\s+puasa|tidak\s+datang|saat\s+ini|dapat\s+tidur|mau\s+makan))?|saat\s+ini\s+(?:pasien|px|os)|hilang\s+timbul|tanpa\s+(?:sumber|pengaman|menggunakan\s+pengaman|kondom|gejala\s+gawat)|suhu\s+tidak\s+dicek|bukan\s+pemeriksaan\s+pasien\s+nyata|keluhan\s+ringan\s+satu\s+hari|(?:darah|lendir|pingsan)\s*(?:\(\s*-\s*\)|-\s*$)|dahak\s*(?:\(\s*\+\s*\)|\+\s*$)|(?:nafsu\s+)?makan(?:\s+(?:dan\s+)?minum)?\s+(?:baik|normal)|minum\s+(?:baik|normal)|tidur(?:\s+pasien)?\s+(?:baik|normal)|ma\s*\/?\s*mi\s*(?:\(\s*\+\s*\)\s*)?(?:\/?\s*\(\s*\+\s*\)\s*)?(?:baik|normal|dbn|n)|(?:bak|bab)\s*(?:\/|\s+dan\s+|\s+)(?:bab|bak)\s*(?:\(\s*\+\s*\)\s*)?(?:\/?\s*\(\s*\+\s*\)\s*)?(?:baik|normal|dbn|n)|(?:bab|bak)\s+(?:baik|normal|dbn)|(?:saat\s+ini\s+)?(?:pasien\s+)?mobilisasi\s+dibantu.*|gerak\s+(?:bayi|janin)\s+(?:aktif|baik|\(\s*\+\s*\))|keluar\s+air\s*\(\s*-\s*\)|kemaluan\s*\(\s*-\s*\)|tp\s*:?\s*\d*[\d/.-]*|lmp\s*:?.*|hpht\s*[;:]?.*|pp\s+test?\s*(?:hasil\s+positif)?\s*(?:\(\s*\+\s*\))?|keluhan(?:\s+(?:utama|tambahan|lain\w*))?\s*:?\s*-?|keluhan\s+lain(?:nya|ya)?\s+disangkal|chief\s+complaint\s*:|disease\s+now\s*:|td\s*=\s*\d+\s*\/\s*\d+|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d+\s*(?:hari|minggu|bulan|tahun|jam|kali)|-+|\.+)$/i;

const DUMMY_TEST_INPUT_RE =
    /^(?:tes(?:t(?:es)*)?(?:\s+[a-z])?|asd+|qwe+|xxx+|abc+|zzz+)$/i;

const COMPLEX_DISCOURSE_RE =
    /\b(?:tapi|tetapi|namun|sempat|setelah|sebelum|riwayat|bukan|kecuali|karena|akibat|seperti|hilang\s+timbul)\b/i;

const RESIDUAL_CLINICAL_CUE_RE =
    /\b(?:sakit|nyeri|bengkak|gatal|luka|darah|nanah|benjol\w*|kaku|goyang|patah|berlubang|lubang|sesak|batuk|demam|panas|mual|muntah|pusing|lemas|gemetar|pingsan|kabur|tumbuh|tunggak\w*|menjalar)\b/i;

export function hasComplexClinicalPhrasing(
    rawText: string | null | undefined,
): boolean {
    const text = (rawText ?? '').trim();
    if (!text) return false;
    const words = text.split(/\s+/).filter(Boolean);
    return words.length >= 4 && COMPLEX_DISCOURSE_RE.test(text);
}

export function canonSnomedTerm(input: string): string {
    return input.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isLiteralSpan(sourceText: string, span: string): boolean {
    const cleanSource = sourceText.toLowerCase().replace(/\s+/g, ' ').trim();
    const cleanSpan = span.toLowerCase().replace(/\s+/g, ' ').trim();
    return cleanSpan.length > 0 && cleanSource.includes(cleanSpan);
}

function escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileGlossary(
    entries: GlossaryEntry[],
): CompiledGlossaryGroup[] {
    const grouped = new Map<string, GlossaryEntry[]>();
    for (const entry of entries) {
        const key = entry.phrase_id.trim().toLowerCase();
        if (!key) continue;
        const list = grouped.get(key) ?? [];
        list.push(entry);
        grouped.set(key, list);
    }

    const groups: CompiledGlossaryGroup[] = [];
    for (const [phrase_id, list] of grouped.entries()) {
        const maxPriority = list.reduce((m, e) => Math.max(m, e.priority), 0);
        const tokens = phrase_id.split(/\s+/).filter(Boolean);
        const flexibleSpaces = tokens
            .map((tok, i) => {
                const esc = escapeRegex(tok);
                if (i === tokens.length - 1) return esc;
                if (
                    NEG_JOIN_BLOCK.has(tok) ||
                    NEG_JOIN_BLOCK.has(tokens[i + 1] ?? '')
                ) {
                    return `${esc}\\s+`;
                }
                return `${esc}\\s+(?:(?:yang|yg)\\s+)?`;
            })
            .join('');
        groups.push({
            phrase_id,
            pattern: new RegExp(
                `(?<![a-z0-9])${flexibleSpaces}(?![a-z0-9])`,
                'i',
            ),
            priority: maxPriority,
            entries: list,
        });
    }

    // Maximal munch: longest phrases first so specific phrases (e.g. "nyeri ulu hati")
    // always beat generic substrings (e.g. "nyeri"), breaking ties by priority.
    groups.sort(
        (a, b) =>
            b.phrase_id.length - a.phrase_id.length ||
            b.priority - a.priority ||
            a.phrase_id.localeCompare(b.phrase_id),
    );
    return groups;
}

type ScopedClause = {
    sentenceIndex: number;
    span: string;
    assertion: ClinicalAssertion;
    isResolutionModifier: boolean;
    hasMixedSigns: boolean;
    joinedByConj: boolean;
};

function isResolutionPhrase(text: string): boolean {
    if (HILANG_TIMBUL_RE.test(text) || RELAPSE_RE.test(text)) return false;
    return RESOLUTION_INLINE_RE.test(text);
}

function mergeLiteralSpans(
    rawText: string,
    earlierSpan: string,
    laterSpan: string,
): string {
    const lowerRaw = rawText.toLowerCase();
    const startIdx = lowerRaw.indexOf(earlierSpan.toLowerCase());
    if (startIdx < 0) return earlierSpan;
    const endStart = lowerRaw.indexOf(
        laterSpan.toLowerCase(),
        startIdx + earlierSpan.length,
    );
    if (endStart < 0) return earlierSpan;
    return rawText.slice(startIdx, endStart + laterSpan.length).trim();
}

const EXPLICIT_MID_NEG_CONJ_RE =
    /^(?:tanpa|tidak\s+ada|tdk\s+ada|belum\s+ada|tidak\s+disertai|tdk\s+disertai)\b/i;
const NON_SPLIT_BEFORE_BARE_NEG_RE =
    /\b(?:gusi|gigi|mata|telinga|hidung|perut|kepala|dada|leher|tenggorok\w*|sudah|sdh|seka?s?ra?ng|skrg|kini|saat\s+ini)$/i;
const NON_SPLIT_BEFORE_TRAILING_SIGN_RE =
    /(?:\/|\b(?:sakit|nyeri|batuk|keringat|bab|bak|nafsu|makan|mual|riwayat|riw\w*|keluhan|penurunan|malam|siang|pagi|sore|suara|badan|ulu|rasa|setelah|sebelum|hari\s+ini|seka?s?ra?ng|skrg|saat\s+ini|kini))$/i;
const TRAILING_DISANGKAL_RE = /\bdisangkal(?:\s+oleh\s+[a-z\s]+)?\s*$/i;
const TRAILING_CONJ_NEGATION_RE =
    /\b(?:tidak\s+ada|tdk\s+ada|tak\s+ada|negatif)\s*$/i;
const BARE_ORGAN_ONLY_RE =
    /^(?:kaki|tangan|lengan|punggung|leher|paha|lutut|jari|wajah|kepala|dada|perut|pinggang|mata|telinga|gigi|gusi|kiri|kanan)(?:\s+(?:kiri|kanan|atas|bawah))?$/i;
const LOCATIVE_PREP_TAIL_RE = /\b(?:di|pada|pd|bagian|sebelah)\b/i;
const NON_BARE_SYMPTOM_CLAUSE_RE =
    /[+]|(?:\b(?:ada|masih|sempat|sejak|sjk|selama|dari|hari|minggu|mgg|bulan|bln|tahun|th|kemarin|tadi|pagi|siang|sore|malam|yll|lalu|pasien|px|os|mengeluh\w*|mengatakan|dikeluhkan|dirasakan|datang|muncul|timbul|setelah|sebelum)\b|\d+\s*x)/i;

function splitMidClauseParts(rawPart: string): string[] {
    // Collapse spaced Indonesian reduplication ("Mual - Mual" -> "Mual-Mual") and
    // strip bullet-list leading hyphens (e.g. "-nyeri kepala -mual (+)") before clause splitting.
    const safePart = rawPart
        .replace(/\b([a-z]{3,})\s+-\s+\1\b/gi, '$1-$1')
        .replace(/(^|\s)-(?=[a-z]{2,})/gi, '$1');

    // 1. Split after inline (+/-) or bare +/- signs followed by another clause word
    //    (e.g. "batuk (+) pilek (-)", "batuk + pilek -", "dahak + pilek + demam -")
    //    and before contrast pivots ("tapi", "tp", "tetapi", "namun", "hanya", "cuma")
    //    or trailing metadata/negated blocks ("rpo -", "riwayatterapi -", "alergi obat(-)", "keluhan lain", "riwayat dm +").
    const primarySplit = safePart
        .split(
            /(?<=\(\s*[+-]\s*\))\s+(?=[a-z])|(?<=\s[+-])\s+(?=[a-z])|(?=\s+(?:tapi|tp|tetapi|namun|hanya|cuma|melainkan|rpo|riwayat(?:\s+(?:terapi|dm|ht|penyakit))?|riw\.?\s*terapi|alergi(?:\s+obat)?|keluhan\s+lain)\b)/i,
        )
        .map((p) => p.trim())
        .filter(Boolean);

    const out: string[] = [];
    for (const piece of primarySplit) {
        let cursor = piece;
        let guard = 0;
        while (guard < 6) {
            guard += 1;
            // Split before mid-clause negation introducers ONLY when clinical tokens follow
            // (so "pilek tdk ada" stays together, while "batuk tanpa demam", "Luka di kelamin tidak nyeri",
            // "Diare tidak disertai darah", and "Gatal di badan Demam (-)" split cleanly).
            const match =
                /\s+(?:(?:tanpa|tidak\s+ada|tdk\s+ada|belum\s+ada|tidak\s+disertai|tdk\s+disertai)\s+(?=[a-z])|(?:tidak|tdk)\s+(?:nyeri|sakit|gatal|demam|panas|bengkak|berdarah|mual|muntah|batuk|pilek|sesak|pusing|mencret|diare)\b|[a-z]+\s*(?:\(\s*-\s*\)|:?\s*-\s*$))/i.exec(
                    cursor,
                );
            if (!match || match.index <= 0) {
                out.push(cursor);
                break;
            }
            const left = cursor.slice(0, match.index).trim();
            const right = cursor.slice(match.index).trim();
            // Don't split "diare tidak ada bolong dosis tdk ada" before "tidak ada" when
            // left is a bare symptom whose own trailing "tidak ada" collided with a following
            // clause that already carries its own trailing negation.
            if (
                /^(?:tidak\s+ada|tdk\s+ada)\s+/i.test(right) &&
                left.split(/\s+/).length <= 2 &&
                /\b(?:tidak\s+ada|tdk\s+ada|disangkal)\s*$|(?:[a-z0-9:]|\s)-\s*$/i.test(
                    right,
                )
            ) {
                out.push(`${left} tidak ada`);
                cursor = right
                    .replace(/^(?:tidak\s+ada|tdk\s+ada)\s+/i, '')
                    .trim();
                continue;
            }
            // Keep organ-scoped "BAK/ BAB tidak ada keluhan" together so it does not emit
            // a global 248264000 No complaints chip when acute symptoms exist in the same field.
            if (
                /^(?:tidak\s+ada|tdk\s+ada|tanpa)\s+keluhan\b/i.test(right) &&
                /\b(?:bak|bab|kencing|gigi|mata|telinga)$/i.test(left)
            ) {
                out.push(cursor);
                break;
            }
            const isExplicitConj = EXPLICIT_MID_NEG_CONJ_RE.test(right);
            const isTrailingSignRight =
                /^[a-z]+\s*(?:\(\s*-\s*\)|:?\s*-\s*$)/i.test(right);
            const blockLeftTail = isExplicitConj
                ? false
                : isTrailingSignRight
                  ? NON_SPLIT_BEFORE_TRAILING_SIGN_RE.test(left)
                  : NON_SPLIT_BEFORE_BARE_NEG_RE.test(left);
            if (
                !left ||
                !right ||
                MID_CLAUSE_NEG_SUBJECT_ONLY_RE.test(left) ||
                blockLeftTail
            ) {
                out.push(cursor);
                break;
            }
            // Don't split a single symptom's own trailing sign like "batuk (-)" or "sakit tenggorokan -"
            if (
                isTrailingSignRight &&
                left.split(/\s+/).length <= 2 &&
                !/\b(?:hari|malam|pagi|siang|sore|minggu|bulan|tahun|kemarin|tadi|yll|lalu|badan|tangan|kaki|wajah|kepala|perut|leher|dada|punggung|mata|telinga|gigi|gusi|luka|gatal|batuk|pilek|demam|panas|mual|muntah|pusing|diare|sesak|nyeri|sakit)\b/i.test(
                    left,
                )
            ) {
                out.push(cursor);
                break;
            }
            out.push(left);
            cursor = right;
        }
    }
    return out;
}

function splitScopedClauses(text: string): ScopedClause[] {
    // Split major sentences on newlines or semicolons first, then handle comma lists with scoped negation
    // such as "tidak ada panas, batuk, pilek" where leading negation applies across the list.
    const sentences = text
        .split(/(?:[\n;]+|(?<!\d)\.(?:\s+|$))/)
        .map((s) => s.trim())
        .filter(Boolean);

    const out: ScopedClause[] = [];
    for (
        let sentenceIndex = 0;
        sentenceIndex < sentences.length;
        sentenceIndex++
    ) {
        const sentence = sentences[sentenceIndex] ?? '';
        const rawTokens = sentence.split(
            /(,+|\s+(?:(?<!\b(?:tidak|tdk)\s+)disertai|dan|atau(?:\s+pun)?|maupun)\s+)/i,
        );
        // Merge "dan <bare organ>" back into the preceding locative clause
        // (e.g. "luka pada tangan dan kaki" stays 1 clause instead of stranding "kaki").
        const mergedTokens: string[] = [];
        for (let t = 0; t < rawTokens.length; t++) {
            const tok = rawTokens[t] ?? '';
            if (
                t % 2 === 1 &&
                /^\s+dan\s+$/i.test(tok) &&
                mergedTokens.length > 0 &&
                LOCATIVE_PREP_TAIL_RE.test(
                    mergedTokens[mergedTokens.length - 1] ?? '',
                ) &&
                BARE_ORGAN_ONLY_RE.test((rawTokens[t + 1] ?? '').trim())
            ) {
                const prev = mergedTokens.pop() ?? '';
                mergedTokens.push(`${prev}${tok}${rawTokens[t + 1] ?? ''}`);
                t += 1;
                continue;
            }
            mergedTokens.push(tok);
        }
        const partsWithSep: Array<{ text: string; joinedByConj: boolean }> = [];
        let pendingConj = false;
        for (let t = 0; t < mergedTokens.length; t++) {
            const tok = mergedTokens[t] ?? '';
            if (t % 2 === 1) {
                pendingConj = /\b(?:dan|atau(?:\s+pun)?|maupun)\b/i.test(tok);
                continue;
            }
            const trimmed = tok.trim();
            if (!trimmed) continue;
            const subParts = splitMidClauseParts(trimmed);
            for (let s = 0; s < subParts.length; s++) {
                const sub = subParts[s];
                if (!sub) continue;
                partsWithSep.push({
                    text: sub,
                    joinedByConj: s === 0 ? pendingConj : false,
                });
            }
            pendingConj = false;
        }

        const sentenceClauses: ScopedClause[] = [];
        let inheritedNegation = false;
        for (const { text: part, joinedByConj } of partsWithSep) {
            const partForNegation = part
                .replace(LEXICALIZED_POSITIVE_NEG_RE, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            const isResolution = isResolutionPhrase(part);
            const isContrastPivot = CONTRAST_PIVOT_RE.test(part);
            const isNoComplaintsPrefix = NO_COMPLAINTS_PREFIX_RE.test(part);
            const startsListNeg =
                !isNoComplaintsPrefix &&
                LIST_NEGATION_PREFIX_RE.test(partForNegation);
            const hasInlineNeg =
                !isResolution && NEGATION_INLINE_RE.test(partForNegation);
            const hasInlinePos = POSITIVE_INLINE_RE.test(part);
            const hasMixedSigns = hasInlinePos && hasInlineNeg;

            if (isContrastPivot) {
                inheritedNegation = false;
            }
            if (startsListNeg && !isResolution) {
                inheritedNegation = true;
            } else if (hasInlinePos || isResolution || isNoComplaintsPrefix) {
                inheritedNegation = false;
            }

            let assertion: ClinicalAssertion = 'present';
            if (isResolution) {
                assertion = 'resolved';
            } else if (hasInlineNeg || (inheritedNegation && !hasInlinePos)) {
                assertion = 'absent';
            } else if (UNCERTAIN_RE.test(part)) {
                assertion = 'uncertain';
            }

            sentenceClauses.push({
                sentenceIndex,
                span: part,
                assertion,
                isResolutionModifier: isResolution,
                hasMixedSigns,
                joinedByConj,
            });
        }

        // Back-propagate trailing "disangkal" across preceding bare symptom list items
        // (e.g. "diare, nyeri perut disangkal"), and trailing "tidak ada"/"tdk ada"/"negatif"
        // across bare symptom pairs joined by "dan"/"atau"/"maupun"
        // (e.g. "batuk dan pilek tidak ada", "mual dan muntah tidak ada").
        for (let k = 0; k < sentenceClauses.length; k++) {
            const cur = sentenceClauses[k];
            if (
                !cur ||
                cur.assertion !== 'absent' ||
                NO_COMPLAINTS_PREFIX_RE.test(cur.span)
            ) {
                continue;
            }
            const isDisangkalTail = TRAILING_DISANGKAL_RE.test(cur.span);
            const isConjNegTail =
                !isDisangkalTail &&
                cur.joinedByConj &&
                TRAILING_CONJ_NEGATION_RE.test(cur.span);
            if (!isDisangkalTail && !isConjNegTail) {
                continue;
            }
            for (let j = k - 1; j >= 0; j--) {
                const prev = sentenceClauses[j];
                if (!prev || prev.assertion !== 'present') break;
                const words = prev.span.split(/\s+/).filter(Boolean);
                if (
                    words.length === 0 ||
                    words.length > 3 ||
                    NON_BARE_SYMPTOM_CLAUSE_RE.test(prev.span)
                ) {
                    break;
                }
                prev.assertion = 'absent';
                if (isConjNegTail && !prev.joinedByConj) {
                    break;
                }
            }
        }
        out.push(...sentenceClauses);
    }
    return out;
}

export function mapComplaintTextWithGlossary(
    sourceField: ComplaintSourceField,
    rawText: string | null | undefined,
    compiledGlossary: CompiledGlossaryGroup[],
    normalizer?: CompiledClinicalNormalizer,
    ambiguousMap?: CompiledAmbiguousMap,
): { items: ComplaintSnomedItem[]; unresolvedCount: number } {
    const text = (rawText ?? '').trim();
    if (!text) return { items: [], unresolvedCount: 0 };
    if (DUMMY_TEST_INPUT_RE.test(text)) {
        return {
            items: [
                {
                    source_field: sourceField,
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
        };
    }

    if (STANDALONE_NO_COMPLAINTS_RE.test(text)) {
        return {
            items: [
                {
                    source_field: sourceField,
                    source_span: text,
                    term_id: 'Tidak ada keluhan',
                    assertion: 'present',
                    status: 'matched',
                    snomed_code: '248264000',
                    snomed_display: 'No complaints',
                    reason: 'Cocok pada glosarium SNOMED CT.',
                    method: 'exact_term_gate',
                },
            ],
            unresolvedCount: 0,
        };
    }

    if (ambiguousMap) {
        const ambiguousItem = matchAmbiguousStandaloneComplaint(
            sourceField,
            text,
            ambiguousMap,
        );
        if (ambiguousItem) {
            return { items: [ambiguousItem], unresolvedCount: 0 };
        }
    }

    const clauses = splitScopedClauses(text);
    const hasCurrentNoComplaints = CURRENT_NO_COMPLAINTS_TEXT_RE.test(text);
    const sentencesWithPastSideEffect = new Set<number>();
    const sentenceTextByIndex = new Map<number, string>();
    for (const c of clauses) {
        const prev = sentenceTextByIndex.get(c.sentenceIndex);
        sentenceTextByIndex.set(
            c.sentenceIndex,
            prev ? `${prev} ${c.span}` : c.span,
        );
    }
    for (const [sIdx, sText] of sentenceTextByIndex.entries()) {
        if (PAST_DRUG_SIDE_EFFECT_CLAUSE_RE.test(sText)) {
            sentencesWithPastSideEffect.add(sIdx);
        }
    }
    const items: ComplaintSnomedItem[] = [];
    const seenByCode = new Map<string, ComplaintSnomedItem>();
    const lastMatchedBySentence = new Map<number, ComplaintSnomedItem[]>();
    let unresolvedCount = 0;

    for (const clause of clauses) {
        if (FAMILY_CONTACT_NEG_CLAUSE_RE.test(clause.span)) {
            continue;
        }
        if (THIRD_PARTY_CONTACT_CLAUSE_RE.test(clause.span)) {
            items.push({
                source_field: sourceField,
                source_span: clause.span,
                term_id: clause.span,
                assertion: 'present',
                status: 'narrative_only',
                snomed_code: null,
                snomed_display: null,
                reason: 'Riwayat kontak/keluhan orang lain (bukan gejala aktif pasien).',
                method: 'literal_gate',
            });
            continue;
        }
        if (NORMAL_BP_UPDATE_RE.test(clause.span)) {
            const prevBp = seenByCode.get(`${sourceField}:38341003`);
            if (prevBp && prevBp.assertion === 'present') {
                prevBp.assertion = 'resolved';
                prevBp.source_span = mergeLiteralSpans(
                    text,
                    prevBp.source_span,
                    clause.span,
                );
                prevBp.reason =
                    'Tekanan darah sudah kembali normal hari ini (status klinis: resolved).';
            }
        }
        if (
            !isLiteralSpan(text, clause.span) &&
            !isLiteralSpan(
                text
                    .replace(/\b([a-z]{3,})\s+-\s+\1\b/gi, '$1-$1')
                    .replace(/(^|\s)-(?=[a-z]{2,})/gi, '$1'),
                clause.span,
            ) &&
            !/\btidak ada$/i.test(clause.span)
        ) {
            items.push({
                source_field: sourceField,
                source_span: clause.span,
                term_id: clause.span,
                assertion: clause.assertion,
                status: 'narrative_only',
                snomed_code: null,
                snomed_display: null,
                reason: 'Span tidak literal pada teks keluhan.',
                method: 'literal_gate',
            });
            unresolvedCount += 1;
            continue;
        }

        if (UNKNOWN_SHORTHAND_RE.test(clause.span)) {
            items.push({
                source_field: sourceField,
                source_span: clause.span,
                term_id: clause.span,
                assertion: clause.assertion,
                status: 'needs_review',
                snomed_code: null,
                snomed_display: null,
                reason: 'Singkatan klinis tidak jelas; butuh konfirmasi nakes.',
                method: 'literal_gate',
            });
            unresolvedCount += 1;
            continue;
        }

        if (clause.hasMixedSigns) {
            items.push({
                source_field: sourceField,
                source_span: clause.span,
                term_id: clause.span,
                assertion: clause.assertion,
                status: 'needs_review',
                snomed_code: null,
                snomed_display: null,
                reason: 'Tanda positif dan negatif tercampur dalam satu klausa.',
                method: 'literal_gate',
            });
            unresolvedCount += 1;
            continue;
        }

        const normalizedSpan = clause.span.replace(/\s+/g, ' ').trim();
        let remaining = normalizer
            ? normalizeClinicalText(normalizedSpan, normalizer)
            : normalizedSpan;
        // Pure wound-care follow-up clauses ("kontrol luka jahit pada kaki kanan", "rawat luka")
        // are administrative/care-plan visits, not acute Wound (416462003) findings; strip the
        // wound-care header so other co-mentioned symptoms (e.g. "kontrol luka + diare") still match.
        if (
            WOUND_CARE_VISIT_CLAUSE_RE.test(remaining) &&
            !ACTIVE_WOUND_SYMPTOM_RE.test(remaining)
        ) {
            remaining = remaining
                .replace(WOUND_CARE_VISIT_CLAUSE_RE, ' ')
                .replace(/\bluka\b/gi, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }
        // When "tidak ada keluhan <specific symptom>" names specific negated symptoms
        // (e.g. "tidak ada keluhan panas batuk pilek", "tidak ada keluhan sakit kepala hebat"),
        // strip the introducer so it does NOT emit a spurious 248264000 No complaints chip.
        if (NEGATED_NAMED_COMPLAINT_PREFIX_RE.test(remaining)) {
            remaining = remaining
                .replace(NEGATED_NAMED_COMPLAINT_PREFIX_RE, '')
                .trim();
        }
        // Mask environmental/thermal uses of "panas" ("air panas", "knalpot panas", "mie panas")
        // so burns/thermal exposures never falsely trigger Fever (386661006).
        if (NON_FEVER_PANAS_RE.test(remaining)) {
            remaining = remaining
                .replace(NON_FEVER_PANAS_RE, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }
        // Organ-scoped negative checks ("BAK/ BAB tidak ada keluhan", "BAK tidak ada masalah")
        // are not global No complaints.
        if (ORGAN_SCOPED_NO_COMPLAINT_RE.test(remaining)) {
            continue;
        }
        // Mask specialty clinic names ("poli jantung", "poli paru", etc.) in referral/visit clauses
        // so "poli jantung" never leaks as 56265001 Heart disease (present).
        if (POLI_REFERRAL_ORGAN_MASK_RE.test(remaining)) {
            remaining = remaining
                .replace(POLI_REFERRAL_ORGAN_MASK_RE, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }
        // Clause-level ambiguity check ("radang", "masuk angin", "panas dalam", "benjolan", etc.)
        if (ambiguousMap) {
            const ambigClauseItem = matchAmbiguousClauseComplaint(
                sourceField,
                clause.span,
                clause.assertion,
                ambiguousMap,
            );
            if (ambigClauseItem) {
                items.push(ambigClauseItem);
                unresolvedCount += 1;
                continue;
            }
        }
        const isPastDrugSideEffect =
            PAST_DRUG_SIDE_EFFECT_CLAUSE_RE.test(clause.span) ||
            (sentencesWithPastSideEffect.has(clause.sentenceIndex) &&
                !/\b(?:saat\s+ini|sekarang|skrg|hari\s+ini)\b/i.test(
                    clause.span,
                ));
        const isInactiveHistoryClause =
            hasCurrentNoComplaints &&
            RIWAYAT_PREFIX_CLAUSE_RE.test(clause.span);
        let matchedAny = false;
        const matchedThisClause: ComplaintSnomedItem[] = [];

        for (const group of compiledGlossary) {
            if (!group.pattern.test(remaining)) continue;
            matchedAny = true;
            remaining = remaining.replace(group.pattern, ' ');
            for (const entry of group.entries) {
                if (
                    entry.snomed_code === '248264000' &&
                    matchedThisClause.some((m) => m.snomed_code !== '248264000')
                ) {
                    continue;
                }
                const rawAssertion =
                    clause.assertion === 'absent' &&
                    entry.snomed_code !== '248264000'
                        ? 'absent'
                        : (entry.assertion_override ?? clause.assertion);
                const effectiveAssertion: ClinicalAssertion =
                    (isPastDrugSideEffect || isInactiveHistoryClause) &&
                    rawAssertion === 'present' &&
                    entry.snomed_code !== '248264000'
                        ? 'resolved'
                        : rawAssertion;
                const codeKey = `${sourceField}:${entry.snomed_code}`;
                const existing = seenByCode.get(codeKey);

                if (existing) {
                    // Never emit contradictory chips for the exact same SNOMED code in the same field:
                    // - present -> resolved ("Demam 3 hari, tapi demam sudah turun") => upgrade to resolved
                    // - resolved -> present ("batuk sudah berkurang, batuk+") => upgrade to present
                    // - present -> absent with temporal update ("diare sejak senin, hari ini diare -") => resolved
                    // - present -> absent without temporal update ("gatal seluruh badan, gatal dilipatan disangkal") => keep present
                    if (
                        existing.assertion === 'present' &&
                        effectiveAssertion === 'resolved'
                    ) {
                        existing.assertion = 'resolved';
                        existing.source_span = mergeLiteralSpans(
                            text,
                            existing.source_span,
                            clause.span,
                        );
                        existing.reason =
                            'Gejala sebelumnya sudah mereda/hilang (status klinis: resolved).';
                        matchedThisClause.push(existing);
                    } else if (
                        existing.assertion === 'resolved' &&
                        effectiveAssertion === 'present'
                    ) {
                        existing.assertion = 'present';
                        existing.source_span = mergeLiteralSpans(
                            text,
                            existing.source_span,
                            clause.span,
                        );
                        existing.reason = 'Cocok pada glosarium SNOMED CT.';
                        matchedThisClause.push(existing);
                    } else if (
                        existing.assertion === 'present' &&
                        effectiveAssertion === 'absent' &&
                        TEMPORAL_UPDATE_RE.test(clause.span)
                    ) {
                        existing.assertion = 'resolved';
                        existing.source_span = mergeLiteralSpans(
                            text,
                            existing.source_span,
                            clause.span,
                        );
                        existing.reason =
                            'Gejala sebelumnya sudah mereda/hilang hari ini (status klinis: resolved).';
                        matchedThisClause.push(existing);
                    } else if (
                        (existing.assertion === 'absent' ||
                            existing.assertion === 'uncertain') &&
                        effectiveAssertion === 'present'
                    ) {
                        existing.assertion = 'present';
                        existing.source_span = clause.span;
                        existing.reason = 'Cocok pada glosarium SNOMED CT.';
                        matchedThisClause.push(existing);
                    }
                    continue;
                }

                const item: ComplaintSnomedItem = {
                    source_field: sourceField,
                    source_span: clause.span,
                    term_id: entry.term_id,
                    assertion: effectiveAssertion,
                    status: 'matched',
                    snomed_code: entry.snomed_code,
                    snomed_display: entry.snomed_display,
                    reason:
                        effectiveAssertion === 'resolved'
                            ? 'Gejala sudah mereda/hilang (status klinis: resolved).'
                            : 'Cocok pada glosarium SNOMED CT.',
                    method: 'exact_term_gate',
                };
                seenByCode.set(codeKey, item);
                items.push(item);
                matchedThisClause.push(item);
            }
        }

        if (
            matchedThisClause.length === 0 &&
            BARE_NEGATED_PAIN_RE.test(remaining)
        ) {
            remaining = remaining.replace(BARE_NEGATED_PAIN_RE, ' ');
            const effectiveAssertion: ClinicalAssertion =
                clause.assertion === 'resolved' ? 'resolved' : 'absent';
            const codeKey = `${sourceField}:22253000`;
            if (!seenByCode.has(codeKey)) {
                const painItem: ComplaintSnomedItem = {
                    source_field: sourceField,
                    source_span: clause.span,
                    term_id:
                        effectiveAssertion === 'resolved'
                            ? 'sudah tidak sakit'
                            : 'tidak sakit',
                    assertion: effectiveAssertion,
                    status: 'matched',
                    snomed_code: '22253000',
                    snomed_display: 'Pain',
                    reason:
                        effectiveAssertion === 'resolved'
                            ? 'Nyeri sudah mereda/hilang (status klinis: resolved).'
                            : 'Nyeri disangkal pasien (status klinis: absent).',
                    method: 'exact_term_gate',
                };
                seenByCode.set(codeKey, painItem);
                items.push(painItem);
                matchedThisClause.push(painItem);
                matchedAny = true;
            }
        }

        if (matchedThisClause.length > 0) {
            lastMatchedBySentence.set(clause.sentenceIndex, matchedThisClause);
            // If meaningful clinical cue words still remain unconsumed in the same clause
            // (e.g. "px merasa tidak nyaman dengan gigi yang sakit" -> matched Discomfort, left "gigi yang sakit"),
            // flag unresolvedCount so Layer 2 AI catches the remaining clinical finding.
            const isNoComplaintsPainTail =
                NO_COMPLAINTS_PREFIX_RE.test(normalizedSpan) &&
                remaining.trim().toLowerCase() === 'sakit' &&
                matchedThisClause.some((m) => m.snomed_code === '248264000');
            if (
                !isNoComplaintsPainTail &&
                RESIDUAL_CLINICAL_CUE_RE.test(remaining)
            ) {
                unresolvedCount += 1;
            }
            continue;
        }

        // Trailing temporal resolution modifier without a new symptom name
        // (e.g. "Nyeri ulu hati sejak 2 hari lalu, tapi kemarin sudah hilang")
        // updates the immediately preceding matched symptom(s) in the same sentence to `resolved`.
        if (clause.isResolutionModifier) {
            const prevBatch = lastMatchedBySentence.get(clause.sentenceIndex);
            if (prevBatch && prevBatch.length > 0) {
                for (const prev of prevBatch) {
                    if (prev.assertion === 'present' && prev.snomed_code) {
                        prev.assertion = 'resolved';
                        prev.source_span = mergeLiteralSpans(
                            text,
                            prev.source_span,
                            clause.span,
                        );
                        prev.reason =
                            'Gejala sebelumnya sudah mereda/hilang (status klinis: resolved).';
                    }
                }
                continue;
            }
        }

        if (
            !matchedAny &&
            !METADATA_ONLY_RE.test(normalizedSpan) &&
            normalizedSpan.length >= 3
        ) {
            const isVisitReason = VISIT_REASON_RE.test(normalizedSpan);
            const isIncompleteDirectional =
                INCOMPLETE_DIRECTIONAL_INTRO_RE.test(normalizedSpan);
            items.push({
                source_field: sourceField,
                source_span: clause.span,
                term_id: clause.span,
                assertion: clause.assertion,
                status: 'narrative_only',
                snomed_code: null,
                snomed_display: null,
                reason: isVisitReason
                    ? 'Alasan kunjungan/kontrol (bukan gejala klinis).'
                    : isIncompleteDirectional
                      ? 'Keterangan arah/lokasi tanpa organ atau gejala spesifik (narasi saja).'
                      : 'Belum ada di glosarium lokal; gunakan Asisten AI untuk pemetaan lanjutan.',
                method: 'no_candidate_gate',
            });
            if (!isVisitReason && !isIncompleteDirectional)
                unresolvedCount += 1;
        }
    }

    // Never emit 248264000 (No complaints) alongside active clinical findings in the same field
    // (e.g. "Demam, keluhan lain disangkal." or "KUNJUNGAN SEHAT + BAYI KUNING").
    const hasActiveClinicalFinding = items.some(
        (i) =>
            i.status === 'matched' &&
            i.snomed_code &&
            i.snomed_code !== '248264000' &&
            i.assertion === 'present',
    );
    const filteredItems = hasActiveClinicalFinding
        ? items.filter((i) => i.snomed_code !== '248264000')
        : items;

    return { items: filteredItems, unresolvedCount };
}
