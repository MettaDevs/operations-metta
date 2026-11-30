import { describe, expect, test } from 'bun:test';
import {
    boundedDamerauLevenshtein,
    compileClinicalNormalizer,
    normalizeClinicalText,
} from '../../../src/clinical/snomed/snomed.normalizer.ts';

const normalizer = compileClinicalNormalizer(
    [
        { short_form: 'dgn', expanded_form: 'dengan' },
        { short_form: 'mnum', expanded_form: 'minum' },
        { short_form: 'snh', expanded_form: 'stroke non hemoragik' },
        {
            short_form: 'phbs',
            expanded_form: 'perilaku hidup bersih dan sehat',
        },
        { short_form: 'seefood', expanded_form: 'seafood' },
    ],
    [
        'ciprofloxacin',
        'amoksisilin',
        'amoxicillin',
        'ampicillin',
        'toksoplasmosis',
        'pemeriksaan',
        'hidrasi',
        'gatal',
        'makan',
        'hipertensi',
        'hipotensi',
        'takikardi',
        'bradikardi',
        'kontrol',
        'teratur',
    ],
);

describe('snomed.normalizer Layer 1A + 1B', () => {
    test('expands Indonesian clinical abbreviations and slash shorthand', () => {
        expect(
            normalizeClinicalText(
                'u/kontrol, mnum obat dgn teratur',
                normalizer,
            ),
        ).toBe('untuk kontrol, minum obat dengan teratur');
        expect(normalizeClinicalText('riwayat SNH', normalizer)).toBe(
            'riwayat stroke non hemoragik',
        );
        expect(normalizeClinicalText('KIE PHBS', normalizer)).toBe(
            'kie perilaku hidup bersih dan sehat',
        );
    });

    test('fixes real clinic typos via Bounded Damerau-Levenshtein without registering typos', () => {
        expect(boundedDamerauLevenshtein('gatla', 'gatal', 1)).toBe(1);
        expect(normalizeClinicalText('gatal-gatla seefood', normalizer)).toBe(
            'gatal-gatal seafood',
        );
        expect(normalizeClinicalText('ciproploxasin', normalizer)).toBe(
            'ciprofloxacin',
        );
        expect(
            normalizeClinicalText('hidrrasi dan pemeiksaan', normalizer),
        ).toBe('hidrasi dan pemeriksaan');
        expect(normalizeClinicalText('toksoplamosis', normalizer)).toBe(
            'toksoplasmosis',
        );
        expect(normalizeClinicalText('amoxsisilina', normalizer)).toBe(
            'amoksisilin',
        );
    });

    test('enforces medical safety locks so opposite clinical terms NEVER conflate', () => {
        const onlyHypertension = compileClinicalNormalizer([], ['hipertensi']);
        expect(normalizeClinicalText('hipotensi', onlyHypertension)).toBe(
            'hipotensi',
        );

        const onlyAmox = compileClinicalNormalizer([], ['amoxicillin']);
        expect(normalizeClinicalText('ampicillin', onlyAmox)).toBe(
            'ampicillin',
        );

        const onlyTachy = compileClinicalNormalizer([], ['takikardi']);
        expect(normalizeClinicalText('bradikardi', onlyTachy)).toBe(
            'bradikardi',
        );
    });

    test('does not guess when two glossary words tie at the same edit distance', () => {
        const tied = compileClinicalNormalizer([], ['demam', 'deham']);
        expect(normalizeClinicalText('denam', tied)).toBe('denam');
    });

    test('never corrupts common Indonesian minimal-pair words into symptoms (precision-first Layer 1B)', () => {
        const clinicLexicon = compileClinicalNormalizer(
            [],
            [
                'sesak',
                'dahi',
                'mulas',
                'luka',
                'lemas',
                'kabur',
                'kembung',
                'lelah',
                'abses',
                'lesu',
                'kram',
                'pusing',
                'makan',
                'asap',
                'buntu',
                'batuk',
                'pilek',
                'demam',
                'gatal',
                'nyeri',
                'diare',
            ],
        );
        // Must NEVER mutate general Indonesian words into clinical terms
        expect(
            normalizeClinicalText(
                'jempol kiri tertimpa kursi sejak 1minngu yll',
                clinicLexicon,
            ),
        ).toBe('jempol kiri tertimpa kursi sejak 1minngu yll');
        for (const safeWord of [
            'sejak',
            'dari',
            'mulai',
            'lupa',
            'lepas',
            'serak',
            'kasur',
            'kembang',
            'lebah',
            'akses',
            'lesi',
            'krim',
            'makin',
            'atap',
            'bantu',
            'cari',
            'diarea',
            'dibersihkan',
            'pencegahan',
            'mengwi',
            'putra',
            'berkas',
            'tahu',
            'maka',
            'keringatan',
        ]) {
            expect(normalizeClinicalText(safeWord, clinicLexicon)).toBe(
                safeWord,
            );
        }
        // Still fixes genuine transpositions, deletions, insertions, and slash shorthands
        expect(
            normalizeClinicalText(
                'demma, btauk, nyrei, daire, ba/pil (-)',
                clinicLexicon,
            ),
        ).toBe('demam, batuk, nyeri, diare, batuk pilek (-)');
    });
});
