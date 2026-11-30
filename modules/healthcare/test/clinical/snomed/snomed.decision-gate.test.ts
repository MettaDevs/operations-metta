import { describe, expect, test } from 'bun:test';
import {
    compileGlossary,
    mapComplaintTextWithGlossary,
} from '../../../src/clinical/snomed/snomed.atomic.ts';
import {
    applyAnatomicalHallucinationGate,
    applyAssertionGroundingGate,
    applyLateralityFidelityGate,
    compileAmbiguousPhraseRows,
    matchAmbiguousClauseComplaint,
    matchAmbiguousStandaloneComplaint,
} from '../../../src/clinical/snomed/snomed.decision-gate.ts';
import type { ComplaintSnomedItem } from '../../../src/clinical/snomed/snomed.schema.ts';

describe('snomed.decision-gate', () => {
    test('longest-phrase-first beats generic short glossary word even when generic has higher priority', () => {
        const compiled = compileGlossary([
            {
                phrase_id: 'nyeri',
                term_id: 'Nyeri',
                snomed_code: '22253000',
                snomed_display: 'Pain',
                assertion_override: null,
                priority: 110,
            },
            {
                phrase_id: 'nyeri ulu hati',
                term_id: 'Nyeri ulu hati',
                snomed_code: '79922009',
                snomed_display: 'Epigastric pain',
                assertion_override: null,
                priority: 85,
            },
            {
                phrase_id: 'nyeri perut',
                term_id: 'Nyeri perut',
                snomed_code: '21522001',
                snomed_display: 'Abdominal pain',
                assertion_override: null,
                priority: 75,
            },
        ]);

        const uluHati = mapComplaintTextWithGlossary(
            'chief_complaint',
            'nyeri ulu hati',
            compiled,
        );
        expect(uluHati.items[0]?.snomed_code).toBe('79922009');

        const perut = mapComplaintTextWithGlossary(
            'chief_complaint',
            'nyeri perut',
            compiled,
        );
        expect(perut.items[0]?.snomed_code).toBe('21522001');
    });

    test('abstains on DB-driven polysemous standalone complaints with verified candidates in 0 ms', () => {
        const ambiguousMap = compileAmbiguousPhraseRows([
            {
                phrase_id: 'radang',
                snomed_code: '405737000',
                preferred_term: 'Pharyngitis',
                label_id: 'Radang tenggorokan (faringitis)',
                reason: 'Istilah "radang" ambigu tanpa lokasi.',
            },
            {
                phrase_id: 'radang',
                snomed_code: '90176007',
                preferred_term: 'Tonsillitis',
                label_id: 'Radang amandel (tonsilitis)',
                reason: 'Istilah "radang" ambigu tanpa lokasi.',
            },
        ]);

        const radang = matchAmbiguousStandaloneComplaint(
            'chief_complaint',
            'radang',
            ambiguousMap,
        );
        expect(radang?.status).toBe('needs_review');
        expect(radang?.snomed_code).toBeNull();
        expect(radang?.candidates?.map((c) => c.kode)).toEqual([
            '405737000',
            '90176007',
        ]);

        const specific = matchAmbiguousStandaloneComplaint(
            'chief_complaint',
            'radang tenggorokan',
            ambiguousMap,
        );
        expect(specific).toBeNull();
    });

    test('downgrades contradicted laterality to needs_review with corrected side first', async () => {
        const wrongSideItem: ComplaintSnomedItem = {
            source_field: 'chief_complaint',
            source_span: 'mata sebelah kiri ada benjolan kecil',
            term_id: 'Benjolan mata',
            assertion: 'present',
            status: 'matched',
            snomed_code: '15746441000119107',
            snomed_display: 'Mass of right eye',
            reason: null,
            method: 'closed_pool_llm',
        };

        const gated = await applyLateralityFidelityGate(
            wrongSideItem,
            'mata sebelah kiri ada benjolan kecil',
            async () => ({
                candidates: [
                    {
                        kode: '15746361000119101',
                        preferred_term: 'Mass of left eye',
                        fsn: 'Mass of left eye (finding)',
                        exact_match: true,
                        score: 1,
                    },
                ],
            }),
        );
        expect(gated.status).toBe('needs_review');
        expect(gated.snomed_code).toBeNull();
        expect(gated.candidates?.[0]?.kode).toBe('15746361000119101');

        const rightSideOk = await applyLateralityFidelityGate(
            wrongSideItem,
            'mata sebelah kanan ada benjolan kecil',
            async () => ({ candidates: [] }),
        );
        expect(rightSideOk.status).toBe('matched');
        expect(rightSideOk.snomed_code).toBe('15746441000119107');
    });

    test('blocks extrinsic organ hallucinations from AI candidates and matches when organ is absent in text', () => {
        const hallucinatedReview: ComplaintSnomedItem = {
            source_field: 'additional_complaint',
            source_span: 'atas kanan',
            term_id: 'bagian atas kanan',
            assertion: 'present',
            status: 'needs_review',
            snomed_code: null,
            snomed_display: null,
            reason: 'Lokasi belum jelas.',
            method: 'closed_pool_llm',
            candidates: [
                {
                    kode: '301717006',
                    preferred_term: 'Right upper quadrant pain',
                },
                {
                    kode: '316981000119103',
                    preferred_term: 'Pain of right upper arm',
                },
            ],
        };
        const gatedReview = applyAnatomicalHallucinationGate(
            hallucinatedReview,
            'pxz datang untuk atas kanan , dan sekasrang tdk sakit',
        );
        expect(gatedReview.status).toBe('narrative_only');
        expect(gatedReview.candidates).toBeUndefined();

        const hallucinatedTooth: ComplaintSnomedItem = {
            source_field: 'additional_complaint',
            source_span: 'tdk sakit',
            term_id: 'tidak sakit',
            assertion: 'absent',
            status: 'matched',
            snomed_code: '698006004',
            snomed_display: 'Pain in tooth pulp',
            reason: null,
            method: 'closed_pool_llm',
        };
        const gatedTooth = applyAnatomicalHallucinationGate(
            hallucinatedTooth,
            'pxz datang untuk atas kanan , dan sekasrang tdk sakit',
        );
        expect(gatedTooth.status).toBe('narrative_only');
        expect(gatedTooth.snomed_code).toBeNull();

        // When the organ IS mentioned in the field text, the match stays intact
        const groundedAbdomen = applyAnatomicalHallucinationGate(
            {
                ...hallucinatedReview,
                status: 'matched',
                snomed_code: '301717006',
                snomed_display: 'Right upper quadrant pain',
                candidates: undefined,
            },
            'nyeri perut kanan atas sejak kemarin',
        );
        expect(groundedAbdomen.status).toBe('matched');
        expect(groundedAbdomen.snomed_code).toBe('301717006');
    });

    test('grounds Layer 2 assertions so onset duration ("sejak 1 minggu yll") never flips to resolved', () => {
        const wrongResolved: ComplaintSnomedItem = {
            source_field: 'chief_complaint',
            source_span: 'jempol kiri tertimpa kursi sejak 1minngu yll',
            term_id: 'Cedera jempol kiri',
            assertion: 'resolved',
            status: 'matched',
            snomed_code: '126453931000119100',
            snomed_display: 'Injury of left thumb',
            reason: 'Sudah 1 minggu lalu.',
            method: 'closed_pool_llm',
        };
        expect(
            applyAssertionGroundingGate(
                wrongResolved,
                'jempol kiri tertimpa kursi sejak 1minngu yll',
            ).assertion,
        ).toBe('present');

        // Explicit resolution cue preserves `resolved`
        expect(
            applyAssertionGroundingGate(
                wrongResolved,
                'jempol kiri tertimpa kursi 1 minggu lalu, sekarang sudah sembuh',
            ).assertion,
        ).toBe('resolved');

        // Fabricated `absent` without any negation cue flips back to `present`
        expect(
            applyAssertionGroundingGate(
                { ...wrongResolved, assertion: 'absent' },
                'jempol kiri tertimpa kursi sejak 1minngu yll',
            ).assertion,
        ).toBe('present');
    });

    test('triggers clause-level ambiguity for present contextual phrases but never for negated phrases', () => {
        const ambigMap = compileAmbiguousPhraseRows([
            {
                phrase_id: 'radang',
                snomed_code: '405737000',
                preferred_term: 'Pharyngitis',
                label_id: 'Radang tenggorokan',
                reason: 'Istilah radang ambigu.',
            },
            {
                phrase_id: 'radang',
                snomed_code: '90176007',
                preferred_term: 'Tonsillitis',
                label_id: 'Radang amandel',
                reason: 'Istilah radang ambigu.',
            },
            {
                phrase_id: 'nyeri',
                snomed_code: '22253000',
                preferred_term: 'Pain',
                label_id: 'Nyeri umum',
                reason: 'Lokasi nyeri belum disebutkan.',
            },
        ]);

        const radangHit = matchAmbiguousClauseComplaint(
            'chief_complaint',
            'radang sejak lusa',
            'present',
            ambigMap,
        );
        expect(radangHit?.status).toBe('needs_review');
        expect(radangHit?.candidates).toHaveLength(2);

        const negatedNyeri = matchAmbiguousClauseComplaint(
            'chief_complaint',
            'nyeri (-)',
            'absent',
            ambigMap,
        );
        expect(negatedNyeri).toBeNull();
    });
});
