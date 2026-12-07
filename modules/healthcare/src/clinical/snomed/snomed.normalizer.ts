/**
 * Layer 1A + 1B clinical text normalizer:
 * 1. Abbreviation expansion from `sim_ref_snomed_abbreviation` master (0 ms, Rp 0).
 * 2. Bounded Damerau-Levenshtein typo correction (edit distance <= 1 for 5-7 chars,
 *    <= 2 for >= 8 chars) against the loaded glossary vocabulary, with strict medical
 *    safety locks so opposite clinical terms (e.g. hipertensi/hipotensi, amoxicillin/ampicillin)
 *    are NEVER conflated.
 */

const CRITICAL_PREFIX_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ['hiper', 'hipo'],
    ['hyper', 'hypo'],
    ['taki', 'bradi'],
    ['tachy', 'brady'],
    ['amox', 'ampi'],
    ['kanan', 'kiri'],
    ['akut', 'kronis'],
    ['positif', 'negatif'],
    ['sistol', 'diastol'],
    ['intra', 'ekstra'],
    ['pre', 'post'],
];

// High-frequency Indonesian general words & clinical non-glossary words that MUST NEVER
// be mutated into a glossary symptom/disease word by edit-distance typo correction
// (e.g. "sejak" -> "sesak", "mulai" -> "mulas", "lupa" -> "luka", "lepas" -> "lemas",
// "kasur" -> "kabur", "kembang" -> "kembung", "serak" -> "sesak", "akses" -> "abses").
const COMMON_INDONESIAN_WORDS = new Set([
    'sejak',
    'dari',
    'belakang',
    'mulai',
    'kali',
    'terjatuh',
    'kuku',
    'baik',
    'berjalan',
    'polio',
    'perpanjang',
    'agak',
    'lupa',
    'tetapi',
    'lepas',
    'kemaluan',
    'profil',
    'daerah',
    'tambalan',
    'kasur',
    'kembang',
    'lebah',
    'tambah',
    'paku',
    'laka',
    'care',
    'calon',
    'teman',
    'utus',
    'kemasukan',
    'pasir',
    'baba',
    'akses',
    'terlambat',
    'akan',
    'alas',
    'ludah',
    'bersihkan',
    'suhu',
    'data',
    'bidan',
    'serak',
    'begah',
    'kepaha',
    'pusling',
    'lesi',
    'berhubung',
    'berlebih',
    'krim',
    'main',
    'bernafas',
    'dibagikan',
    'karena',
    'kemarin',
    'semalam',
    'selama',
    'sebelum',
    'setelah',
    'sekitar',
    'seluruh',
    'tangan',
    'kaki',
    'bawah',
    'kanan',
    'kiri',
    'atas',
    'depan',
    'tengah',
    'dalam',
    'luar',
    'malam',
    'pagi',
    'siang',
    'sore',
    'minggu',
    'bulan',
    'tahun',
    'menit',
    'detik',
    'lama',
    'baru',
    'sering',
    'jarang',
    'kadang',
    'masih',
    'sudah',
    'belum',
    'tidak',
    'bukan',
    'tanpa',
    'hanya',
    'cuma',
    'juga',
    'lagi',
    'saja',
    'atau',
    'namun',
    'akibat',
    'untuk',
    'dengan',
    'pada',
    'oleh',
    'sampai',
    'hingga',
    'antara',
    'seperti',
    'bahwa',
    'ketika',
    'saat',
    'waktu',
    'tempat',
    'rumah',
    'sakit',
    'dokter',
    'klinik',
    'obat',
    'resep',
    'kartu',
    'surat',
    'hasil',
    'motor',
    'mobil',
    'sepeda',
    'kursi',
    'meja',
    'lantai',
    'kamar',
    'mandi',
    'tidur',
    'makan',
    'minum',
    'jalan',
    'duduk',
    'bangun',
    'kerja',
    'sekolah',
    'olahraga',
    'angkat',
    'berat',
    'ringan',
    'sedang',
    'besar',
    'kecil',
    'panjang',
    'pendek',
    'tinggi',
    'rendah',
    'banyak',
    'sedikit',
    'kurang',
    'lebih',
    'penuh',
    'kosong',
    'habis',
    'sisa',
    'ulang',
    'rutin',
    'biasa',
    'normal',
    'stabil',
    'aktif',
    'pasif',
    'cepat',
    'lambat',
    'keras',
    'lunak',
    'kasar',
    'halus',
    'kering',
    'basah',
    'panas',
    'dingin',
    'hangat',
    'merah',
    'putih',
    'kuning',
    'hijau',
    'hitam',
    'biru',
    'bening',
    'keruh',
    'kental',
    'encer',
    'cair',
    'padat',
    'asam',
    'pahit',
    'manis',
    'asin',
    'pedas',
    'goreng',
    'bakar',
    'rebus',
    'kukus',
    'mentah',
    'matang',
    'berdenyut',
    'tertimpa',
    'terkena',
    'terbentur',
    'tergores',
    'tertusuk',
    'tersengat',
    'terkilir',
    'menjalar',
    'muncul',
    'timbul',
    'hilang',
    'sembuh',
    'membaik',
    'memberat',
    'berkurang',
    'membesar',
    'mengecil',
    'keluar',
    'masuk',
    'naik',
    'turun',
    'balik',
    'bawa',
    'membawa',
    'pakai',
    'memakai',
    'minum',
    'beli',
    'pinjam',
    'ambil',
    'mengambil',
    'mencari',
    'minta',
    'perlu',
    'ingin',
    'butuh',
    'harus',
    'bisa',
    'dapat',
    'mampu',
    'susah',
    'sulit',
    'mudah',
    'enak',
    'nyaman',
    'tenang',
    'sedih',
    'marah',
    'takut',
    'bingung',
    'sadar',
    'fokus',
    'jelas',
    'gratis',
    'sehat',
    'hamil',
    'lahir',
    'bayi',
    'anak',
    'lansia',
    'suami',
    'istri',
    'orang',
    'keluarga',
    'tetangga',
    'kakek',
    'nenek',
    'bapak',
    'bagian',
    'sebelah',
    'samping',
    'ujung',
    'pangkal',
    'kulit',
    'otot',
    'tulang',
    'sendi',
    'darah',
    'lendir',
    'dahak',
    'nanah',
    'keringat',
    'kotoran',
    'lubang',
    'bekas',
    'jahit',
    'jahitan',
    'perban',
    'salep',
    'tetes',
    'sirup',
    'tablet',
    'kapsul',
    'puyer',
    'suntik',
    'infus',
    'operasi',
    'rawat',
    'inap',
    'kontrol',
    'periksa',
    'rujukan',
    'poli',
    'makin',
    'atap',
    'bantu',
    'pogi',
    'bahnya',
    'riawat',
    'cari',
    'diarea',
    'dibersihkan',
    'pencegahan',
    'penurunan',
    'putra',
    'nadi',
    'berkas',
    'bias',
    'tahu',
    'maka',
    'medika',
    'pasa',
    'keringatan',
    'mengwi',
    'badung',
    'denpasar',
    'kuta',
    'ubud',
    'gianyar',
    'tabanan',
    'bangli',
    'buleleng',
    'karangasem',
    'klungkung',
    'jembrana',
    'abiansemal',
    'petang',
    'jimbaran',
    'sanur',
    'canggu',
    'seminyak',
    'buka',
    'beda',
    'tambahkan',
    'shoulder',
    'disorders',
    'rotavac',
    'kotrimoksasole',
]);

function isSingleAdjacentTransposition(a: string, b: string): boolean {
    if (a.length !== b.length || a.length < 4) return false;
    let firstDiff = -1;
    let foundSwap = false;
    for (let i = 0; i < a.length; i++) {
        if (a.charCodeAt(i) !== b.charCodeAt(i)) {
            if (firstDiff === -1) {
                firstDiff = i;
            } else if (i === firstDiff + 1 && !foundSwap) {
                if (
                    a.charCodeAt(firstDiff) !== b.charCodeAt(i) ||
                    a.charCodeAt(i) !== b.charCodeAt(firstDiff)
                ) {
                    return false;
                }
                foundSwap = true;
            } else {
                return false;
            }
        }
    }
    return foundSwap;
}

function isSingleInsertionOrDeletion(shorter: string, longer: string): boolean {
    if (longer.length !== shorter.length + 1) return false;
    let i = 0;
    let j = 0;
    let skipped = false;
    while (i < shorter.length && j < longer.length) {
        if (shorter.charCodeAt(i) === longer.charCodeAt(j)) {
            i += 1;
            j += 1;
        } else if (!skipped) {
            skipped = true;
            j += 1;
        } else {
            return false;
        }
    }
    return true;
}

function violatesMedicalSafetyLock(
    inputWord: string,
    candidateWord: string,
): boolean {
    for (const [a, b] of CRITICAL_PREFIX_PAIRS) {
        if (
            (inputWord.startsWith(a) && candidateWord.startsWith(b)) ||
            (inputWord.startsWith(b) && candidateWord.startsWith(a))
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance with early exit
 * when distance exceeds `maxDist`. Handles insertion, deletion, substitution, and
 * adjacent transposition (e.g. `gatla` -> `gatal`, `makn` -> `makan`).
 */
export function boundedDamerauLevenshtein(
    a: string,
    b: string,
    maxDist: number,
): number {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    if (a === b) return 0;

    let prevPrev = new Array<number>(lb + 1).fill(0);
    let prev = new Array<number>(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;

    for (let i = 1; i <= la; i++) {
        const curr = new Array<number>(lb + 1);
        curr[0] = i;
        let rowMin = i;
        const ca = a.charCodeAt(i - 1);

        for (let j = 1; j <= lb; j++) {
            const cb = b.charCodeAt(j - 1);
            const cost = ca === cb ? 0 : 1;
            let best = Math.min(
                (prev[j] ?? maxDist + 1) + 1, // deletion
                (curr[j - 1] ?? maxDist + 1) + 1, // insertion
                (prev[j - 1] ?? maxDist + 1) + cost, // substitution
            );
            if (
                i > 1 &&
                j > 1 &&
                ca === b.charCodeAt(j - 2) &&
                a.charCodeAt(i - 2) === cb
            ) {
                const trans = (prevPrev[j - 2] ?? maxDist + 1) + 1;
                if (trans < best) best = trans;
            }
            curr[j] = best;
            if (best < rowMin) rowMin = best;
        }

        if (rowMin > maxDist) return maxDist + 1;
        prevPrev = prev;
        prev = curr;
    }

    return prev[lb] ?? maxDist + 1;
}

export type CompiledClinicalNormalizer = {
    abbreviations: ReadonlyMap<string, string>;
    vocabByFirstChar: ReadonlyMap<string, readonly string[]>;
    vocabSet: ReadonlySet<string>;
    vocabFreq: ReadonlyMap<string, number>;
};

export function compileClinicalNormalizer(
    abbreviations: ReadonlyArray<{ short_form: string; expanded_form: string }>,
    glossaryPhrases: readonly string[],
): CompiledClinicalNormalizer {
    const abbrMap = new Map<string, string>();
    for (const row of abbreviations) {
        const k = row.short_form.trim().toLowerCase();
        const v = row.expanded_form.trim().toLowerCase();
        if (k && v) abbrMap.set(k, v);
    }

    const vocabSet = new Set<string>();
    const vocabFreq = new Map<string, number>();
    const addWords = (text: string) => {
        for (const tok of text.toLowerCase().split(/[^a-z0-9]+/)) {
            if (tok.length >= 4 && !/\d/.test(tok)) {
                vocabSet.add(tok);
                vocabFreq.set(tok, (vocabFreq.get(tok) ?? 0) + 1);
            }
        }
    };
    for (const phrase of glossaryPhrases) addWords(phrase);
    for (const expanded of abbrMap.values()) addWords(expanded);

    const byFirst = new Map<string, string[]>();
    for (const word of vocabSet) {
        const first = word[0];
        if (!first) continue;
        const list = byFirst.get(first);
        if (list) list.push(word);
        else byFirst.set(first, [word]);
    }

    return {
        abbreviations: abbrMap,
        vocabByFirstChar: byFirst,
        vocabSet,
        vocabFreq,
    };
}

function correctSingleWord(
    lowerWord: string,
    normalizer: CompiledClinicalNormalizer,
): string {
    if (lowerWord.length < 4 || /\d/.test(lowerWord)) return lowerWord;
    if (normalizer.vocabSet.has(lowerWord)) return lowerWord;
    if (COMMON_INDONESIAN_WORDS.has(lowerWord)) return lowerWord;

    const first = lowerWord[0];
    if (!first) return lowerWord;
    const bucket = normalizer.vocabByFirstChar.get(first);
    if (!bucket || bucket.length === 0) return lowerWord;

    // Precision-first typo rules:
    // - For words < 10 chars: NEVER allow character substitutions (which corrupt Indonesian
    //   minimal pairs like "sejak"->"sesak", "lupa"->"luka", "lepas"->"lemas", "serak"->"sesak",
    //   "mulai"->"mulas", "kasur"->"kabur"). Only allow exact adjacent transpositions
    //   (e.g. "gatla"->"gatal", "demma"->"demam", "nyrei"->"nyeri") or 1-char deletion/insertion
    //   against >=5-char targets (e.g. "btuk"->"batuk", "diigigit"->"digigit").
    // - For long technical words (>= 11 chars, e.g. "ciproploxasin", "toksoplamosis",
    //   "amoxsisilina"): allow Damerau-Levenshtein <= 2 (distance 2 requires length >= 11
    //   so 10-char Indonesian words like "pencegahan" or "penurunaan" never mutate into
    //   unrelated words like "penyerahan" or "penggunaan").
    const isLongTechnical = lowerWord.length >= 11;
    const maxDist = isLongTechnical ? 2 : 1;
    let bestDist = maxDist + 1;
    let tiedCandidates: string[] = [];

    for (const cand of bucket) {
        if (Math.abs(cand.length - lowerWord.length) > maxDist) continue;
        if (violatesMedicalSafetyLock(lowerWord, cand)) continue;

        let d = maxDist + 1;
        if (isLongTechnical) {
            d = boundedDamerauLevenshtein(lowerWord, cand, maxDist);
        } else if (isSingleAdjacentTransposition(lowerWord, cand)) {
            d = 1;
        } else if (
            cand.length >= 5 &&
            lowerWord.length === cand.length - 1 &&
            isSingleInsertionOrDeletion(lowerWord, cand)
        ) {
            d = 1;
        } else if (
            cand.length >= 5 &&
            lowerWord.length === cand.length + 1 &&
            isSingleInsertionOrDeletion(cand, lowerWord)
        ) {
            d = 1;
        }

        if (d <= maxDist) {
            if (d < bestDist) {
                bestDist = d;
                tiedCandidates = [cand];
            } else if (d === bestDist && !tiedCandidates.includes(cand)) {
                tiedCandidates.push(cand);
            }
        }
    }

    if (tiedCandidates.length === 1) return tiedCandidates[0] ?? lowerWord;
    if (tiedCandidates.length > 1) {
        // Jika satu kata kanonik dominan (>= 3x frekuensi glosarium dibanding kandidat kedua,
        // mis. "demam" vs sinonim kolokial "demem"), pilih kata dominan tersebut.
        const ranked = tiedCandidates
            .map((word) => ({
                word,
                freq: normalizer.vocabFreq.get(word) ?? 1,
            }))
            .sort((a, b) => b.freq - a.freq);
        const top = ranked[0];
        const second = ranked[1];
        if (top && second && top.freq >= second.freq * 3) {
            return top.word;
        }
    }

    // Never guess if two different clinical words tie at similar frequency.
    return lowerWord;
}

/**
 * Applies Layer 1A (abbreviation expansion) + Layer 1B (bounded typo correction)
 * token-by-token while preserving punctuation and separators.
 */
export function normalizeClinicalText(
    rawText: string,
    normalizer: CompiledClinicalNormalizer,
): string {
    if (!rawText.trim()) return rawText;

    // Handle slash shorthand like `u/kontrol` -> `untuk kontrol`, `ba/pil` -> `batuk pilek`,
    // and Indonesian reduplication (`meriang2` -> `meriang`).
    const pre = rawText
        .replace(/(?<![a-z0-9])u\s*\/\s*/gi, 'untuk ')
        .replace(/(?<![a-z0-9])ba\s*[-/]\s*pil(?![a-z0-9])/gi, 'batuk pilek')
        .replace(/\b([a-z]{4,})2\b/gi, '$1');

    return pre.replace(/[A-Za-z0-9]+/g, (token) => {
        const lower = token.toLowerCase();
        const expanded = normalizer.abbreviations.get(lower);
        if (expanded) return expanded;
        return correctSingleWord(lower, normalizer);
    });
}
