import { describe, expect, test } from 'bun:test';
import {
    compileGlossary,
    mapComplaintTextWithGlossary,
    type GlossaryEntry,
} from '../../../src/clinical/snomed/snomed.atomic.ts';
import { compileClinicalNormalizer } from '../../../src/clinical/snomed/snomed.normalizer.ts';

const SAMPLE_GLOSSARY: GlossaryEntry[] = [
    {
        phrase_id: 'bapil',
        term_id: 'batuk',
        snomed_code: '49727002',
        snomed_display: 'Cough',
        assertion_override: null,
        priority: 25,
    },
    {
        phrase_id: 'bapil',
        term_id: 'pilek',
        snomed_code: '64531003',
        snomed_display: 'Nasal discharge',
        assertion_override: null,
        priority: 25,
    },
    {
        phrase_id: 'batuk',
        term_id: 'batuk',
        snomed_code: '49727002',
        snomed_display: 'Cough',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'pilek',
        term_id: 'pilek',
        snomed_code: '64531003',
        snomed_display: 'Nasal discharge',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'demam',
        term_id: 'demam',
        snomed_code: '386661006',
        snomed_display: 'Fever',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'panas',
        term_id: 'demam',
        snomed_code: '386661006',
        snomed_display: 'Fever',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'demem',
        term_id: 'demam',
        snomed_code: '386661006',
        snomed_display: 'Fever',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'tidak ada keluhan tambahan',
        term_id: 'tidak ada keluhan',
        snomed_code: '248264000',
        snomed_display: 'No complaints',
        assertion_override: 'present',
        priority: 40,
    },
    {
        phrase_id: 'gigi berlubang',
        term_id: 'gigi berlubang',
        snomed_code: '80967001',
        snomed_display: 'Dental caries',
        assertion_override: null,
        priority: 20,
    },
    {
        phrase_id: 'digigit anjing',
        term_id: 'luka gigitan hewan',
        snomed_code: '399907009',
        snomed_display: 'Animal bite wound',
        assertion_override: null,
        priority: 20,
    },
    {
        phrase_id: 'tidak nyaman saat makan',
        term_id: 'sulit makan',
        snomed_code: '110292000',
        snomed_display: 'Difficulty eating',
        assertion_override: 'present',
        priority: 30,
    },
    {
        phrase_id: 'nyeri ulu hati',
        term_id: 'nyeri ulu hati',
        snomed_code: '79922009',
        snomed_display: 'Epigastric pain',
        assertion_override: null,
        priority: 20,
    },
    {
        phrase_id: 'merasa tidak nyaman',
        term_id: 'tidak nyaman',
        snomed_code: '247347003',
        snomed_display: 'Discomfort',
        assertion_override: 'present',
        priority: 20,
    },
    {
        phrase_id: 'nyeri uluhati',
        term_id: 'nyeri ulu hati',
        snomed_code: '79922009',
        snomed_display: 'Epigastric pain',
        assertion_override: null,
        priority: 20,
    },
    {
        phrase_id: 'gusi bengkak',
        term_id: 'gusi bengkak',
        snomed_code: '309685001',
        snomed_display: 'Swollen gums',
        assertion_override: null,
        priority: 85,
    },
    {
        phrase_id: 'bengkak',
        term_id: 'bengkak',
        snomed_code: '65124004',
        snomed_display: 'Swelling',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'perdarahan',
        term_id: 'perdarahan',
        snomed_code: '131148009',
        snomed_display: 'Bleeding',
        assertion_override: null,
        priority: 190,
    },
    {
        phrase_id: 'gula darah tidak terkontrol',
        term_id: 'gula darah tidak terkontrol',
        snomed_code: '80394007',
        snomed_display: 'Hyperglycemia',
        assertion_override: 'present',
        priority: 95,
    },
    {
        phrase_id: 'muntah muntah',
        term_id: 'muntah',
        snomed_code: '422400008',
        snomed_display: 'Vomiting',
        assertion_override: null,
        priority: 195,
    },
    {
        phrase_id: 'sesak',
        term_id: 'sesak napas',
        snomed_code: '267036007',
        snomed_display: 'Dyspnea',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'luka',
        term_id: 'luka',
        snomed_code: '416462003',
        snomed_display: 'Wound',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'sakit tenggorokan',
        term_id: 'sakit tenggorokan',
        snomed_code: '162397003',
        snomed_display: 'Throat pain',
        assertion_override: null,
        priority: 60,
    },
    {
        phrase_id: 'muntah',
        term_id: 'muntah',
        snomed_code: '422400008',
        snomed_display: 'Vomiting',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'diare',
        term_id: 'diare',
        snomed_code: '62315008',
        snomed_display: 'Diarrhea',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'gatal',
        term_id: 'gatal',
        snomed_code: '418290006',
        snomed_display: 'Itching',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'meriang',
        term_id: 'meriang',
        snomed_code: '367391008',
        snomed_display: 'Feels off-colour',
        assertion_override: null,
        priority: 40,
    },
    {
        phrase_id: 'sakit kepala',
        term_id: 'nyeri kepala',
        snomed_code: '25064002',
        snomed_display: 'Headache',
        assertion_override: null,
        priority: 60,
    },
    {
        phrase_id: 'nyeri perut',
        term_id: 'nyeri perut',
        snomed_code: '21522001',
        snomed_display: 'Abdominal pain',
        assertion_override: null,
        priority: 60,
    },
    {
        phrase_id: 'nyeri',
        term_id: 'nyeri',
        snomed_code: '22253000',
        snomed_display: 'Pain',
        assertion_override: null,
        priority: 10,
    },
    {
        phrase_id: 'tidak ada keluhan',
        term_id: 'tidak ada keluhan',
        snomed_code: '248264000',
        snomed_display: 'No complaints',
        assertion_override: 'present',
        priority: 40,
    },
];

const compiled = compileGlossary(SAMPLE_GLOSSARY);

describe('snomed.atomic glossary matcher', () => {
    test('splits composite Indonesian shorthand and preserves inline negation', () => {
        const result = mapComplaintTextWithGlossary(
            'chief_complaint',
            'bapil 3 hari, demam (-)',
            compiled,
        );
        expect(result.unresolvedCount).toBe(0);
        expect(
            result.items.map((i) => [i.snomed_code, i.assertion, i.status]),
        ).toEqual([
            ['49727002', 'present', 'matched'],
            ['64531003', 'present', 'matched'],
            ['386661006', 'absent', 'matched'],
        ]);
    });

    test('propagates leading negation across comma-separated symptom lists', () => {
        const result = mapComplaintTextWithGlossary(
            'chief_complaint',
            'tidak ada panas, batuk, pilek',
            compiled,
        );
        expect(result.unresolvedCount).toBe(0);
        expect(result.items).toHaveLength(3);
        for (const item of result.items) {
            expect(item.assertion).toBe('absent');
            expect(item.status).toBe('matched');
        }
    });

    test('prevents double-negation on asymptomatic phrases via assertion_override', () => {
        const result = mapComplaintTextWithGlossary(
            'additional_complaint',
            'tidak ada keluhan tambahan',
            compiled,
        );
        expect(result.unresolvedCount).toBe(0);
        expect(result.items).toHaveLength(1);
        expect(result.items[0]?.snomed_code).toBe('248264000');
        expect(result.items[0]?.assertion).toBe('present');
    });

    test('classifies administrative visit reasons as narrative_only without unresolved penalty', () => {
        for (const text of [
            'kontrol luka',
            'mencari surat keterangan sehat',
            'imunisasi pcv 3',
        ]) {
            const result = mapComplaintTextWithGlossary(
                'chief_complaint',
                text,
                compiled,
            );
            expect(result.unresolvedCount).toBe(0);
            expect(result.items).toHaveLength(1);
            expect(result.items[0]?.status).toBe('narrative_only');
            expect(result.items[0]?.snomed_code).toBeNull();
        }
    });

    test('flags ambiguous clinical shorthand for clinician review', () => {
        const result = mapComplaintTextWithGlossary(
            'chief_complaint',
            'BP +',
            compiled,
        );
        expect(result.unresolvedCount).toBe(1);
        expect(result.items[0]?.status).toBe('needs_review');
    });

    test('maps real multi-clinic phrases including dental, dog bite, eating discomfort, and typos', () => {
        const result = mapComplaintTextWithGlossary(
            'chief_complaint',
            'gigi berlubang, digigit anjing liar pada kaki kiri, tidak nyaman saat makan, nyeri uluhati, demem',
            compiled,
        );
        expect(result.unresolvedCount).toBe(0);
        expect(result.items.map((i) => i.snomed_code)).toEqual([
            '80967001',
            '399907009',
            '110292000',
            '79922009',
            '386661006',
        ]);
        for (const item of result.items) {
            expect(item.assertion).toBe('present');
        }
    });

    test('merges trailing resolution modifier into preceding symptom as resolved', () => {
        const withComma = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Nyeri ulu hati sejak 2 hari lalu, tapi kemarin sudah hilang',
            compiled,
        );
        expect(withComma.unresolvedCount).toBe(0);
        expect(withComma.items).toHaveLength(1);
        expect(withComma.items[0]?.snomed_code).toBe('79922009');
        expect(withComma.items[0]?.assertion).toBe('resolved');
        expect(withComma.items[0]?.source_span).toBe(
            'Nyeri ulu hati sejak 2 hari lalu, tapi kemarin sudah hilang',
        );

        const withoutComma = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Nyeri ulu hati sejak 2 hari lalu tapi kemarin sudah hilang',
            compiled,
        );
        expect(withoutComma.unresolvedCount).toBe(0);
        expect(withoutComma.items).toHaveLength(1);
        expect(withoutComma.items[0]?.assertion).toBe('resolved');
    });

    test('handles mixed resolved and active symptoms in one complaint without duplicates', () => {
        const namedResolved = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Demam dan batuk 3 hari, tapi demam sudah turun',
            compiled,
        );
        expect(namedResolved.unresolvedCount).toBe(0);
        expect(
            namedResolved.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['386661006', 'resolved'],
            ['49727002', 'present'],
        ]);

        const sequential = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Demam 3 hari, sekarang sudah turun, tapi masih batuk',
            compiled,
        );
        expect(sequential.unresolvedCount).toBe(0);
        expect(
            sequential.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['386661006', 'resolved'],
            ['49727002', 'present'],
        ]);
    });

    test('does not mark intermittent (hilang timbul) or contrast-negated symptoms as resolved', () => {
        const intermittent = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Nyeri ulu hati hilang timbul sejak 1 minggu',
            compiled,
        );
        expect(intermittent.items).toHaveLength(1);
        expect(intermittent.items[0]?.assertion).toBe('present');

        const contrastNeg = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Nyeri ulu hati, tapi tidak ada demam',
            compiled,
        );
        expect(
            contrastNeg.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['79922009', 'present'],
            ['386661006', 'absent'],
        ]);
    });

    test('flags unresolvedCount when clinical cues remain after partial glossary match', () => {
        const res = mapComplaintTextWithGlossary(
            'additional_complaint',
            'px merasa tidak nyaman dengan gigi yang sakit dibagian bawah belakang kanan',
            compiled,
        );
        expect(res.items[0]?.snomed_code).toBe('247347003');
        expect(res.unresolvedCount).toBeGreaterThan(0);
    });

    test('does not leak negation across sentence-ending periods', () => {
        const res = mapComplaintTextWithGlossary(
            'chief_complaint',
            'nyeri menelan sjk 3 hari. batuk (-) pilek (-). demam (-)',
            compiled,
        );
        const byCode = new Map(
            res.items.map((item) => [item.snomed_code, item.assertion]),
        );
        expect(byCode.get('49727002')).toBe('absent');
        expect(byCode.get('64531003')).toBe('absent');
        expect(byCode.get('386661006')).toBe('absent');
        // First sentence has no negation, so it must never become absent.
        expect(
            res.items.find((i) =>
                i.source_span.toLowerCase().includes('nyeri menelan'),
            )?.assertion,
        ).toBe('present');
    });

    test('maps kunjungan sehat, taa, and typo variants to 248264000 (No complaints)', () => {
        const wellCompiled = compileGlossary([
            {
                phrase_id: 'kunjungan sehat',
                term_id: 'Kunjungan sehat (tanpa keluhan)',
                snomed_code: '248264000',
                snomed_display: 'No complaints',
                assertion_override: 'present',
                priority: 190,
            },
            {
                phrase_id: 'tidak ada keluhan',
                term_id: 'Tidak ada keluhan',
                snomed_code: '248264000',
                snomed_display: 'No complaints',
                assertion_override: 'present',
                priority: 190,
            },
            {
                phrase_id: 'kel taa',
                term_id: 'Tidak ada keluhan',
                snomed_code: '248264000',
                snomed_display: 'No complaints',
                assertion_override: 'present',
                priority: 190,
            },
        ]);
        const norm = compileClinicalNormalizer(
            [{ short_form: 'taa', expanded_form: 'tidak ada keluhan' }],
            ['kunjungan sehat', 'keluhan', 'tidak ada keluhan'],
        );
        for (const text of [
            'kunjungan sehat',
            'kunjugnan sehat',
            'kunjungan seht',
            'kel taa',
            'taa',
            'tidak ada',
            'TAK',
        ]) {
            const res = mapComplaintTextWithGlossary(
                'chief_complaint',
                text,
                wellCompiled,
                norm,
            );
            expect(res.items[0]?.snomed_code).toBe('248264000');
            expect(res.items[0]?.assertion).toBe('present');
        }
    });

    test('does not falsely negate neighboring symptoms after lexicalized "tidak nyaman" and matches "gusi yang bengkak"', () => {
        const res = mapComplaintTextWithGlossary(
            'additional_complaint',
            'px merasa tidak nyaman dengan gusi yang bengkak dibagikan atas belakang kiri',
            compiled,
        );
        expect(
            res.items.map((i) => [i.snomed_code, i.assertion, i.status]),
        ).toEqual([
            ['247347003', 'present', 'matched'],
            ['309685001', 'present', 'matched'],
        ]);
    });

    test('preserves negation and resolution on ordinary symptoms and splits mid-clause negation cleanly', () => {
        const negatedBleed = mapComplaintTextWithGlossary(
            'chief_complaint',
            'perdarahan (-)',
            compiled,
        );
        expect(
            negatedBleed.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['131148009', 'absent']]);

        const resolvedVomit = mapComplaintTextWithGlossary(
            'chief_complaint',
            'muntah muntah sudah berhenti',
            compiled,
        );
        expect(
            resolvedVomit.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['422400008', 'resolved']]);

        const uncontrolledSugar = mapComplaintTextWithGlossary(
            'chief_complaint',
            'gula darah tidak terkontrol, demam (-)',
            compiled,
        );
        expect(
            uncontrolledSugar.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['80394007', 'present'],
            ['386661006', 'absent'],
        ]);

        const midClauseWithout = mapComplaintTextWithGlossary(
            'chief_complaint',
            'batuk tanpa demam',
            compiled,
        );
        expect(
            midClauseWithout.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['49727002', 'present'],
            ['386661006', 'absent'],
        ]);

        const mixedPosNeg = mapComplaintTextWithGlossary(
            'chief_complaint',
            'batuk (+) pilek (-)',
            compiled,
        );
        expect(
            mixedPosNeg.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['49727002', 'present'],
            ['64531003', 'absent'],
        ]);

        const negatedFeverOnly = mapComplaintTextWithGlossary(
            'chief_complaint',
            'tidak ada demam',
            compiled,
        );
        expect(
            negatedFeverOnly.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['386661006', 'absent']]);

        const incompleteDirectionalAndResolvedPain =
            mapComplaintTextWithGlossary(
                'additional_complaint',
                'pxz datang untuk atas kanan , dan sekasrang tdk sakit',
                compiled,
            );
        expect(incompleteDirectionalAndResolvedPain.unresolvedCount).toBe(0);
        expect(
            incompleteDirectionalAndResolvedPain.items.map((i) => [
                i.snomed_code,
                i.assertion,
                i.status,
            ]),
        ).toEqual([
            [null, 'present', 'narrative_only'],
            ['22253000', 'resolved', 'matched'],
        ]);
    });

    test('handles 1k real-clinic adversarial cases: no sejak->sesak, no wound-care leak, clean negation scope & relapse', () => {
        const norm = compileClinicalNormalizer(
            [],
            SAMPLE_GLOSSARY.map((g) => g.phrase_id),
        );

        // 1. "sejak" MUST NEVER mutate into "sesak" (Dyspnea)
        const crushedThumb = mapComplaintTextWithGlossary(
            'chief_complaint',
            'jempol kiri tertimpa kursi sejak 1minngu yll',
            compiled,
            norm,
        );
        expect(
            crushedThumb.items.some((i) => i.snomed_code === '267036007'),
        ).toBe(false);

        // 2. Wound-care follow-up visit must NOT leak acute Wound (416462003)
        const woundFollowup = mapComplaintTextWithGlossary(
            'chief_complaint',
            'kontrol luka jahit pada kaki kanan',
            compiled,
            norm,
        );
        expect(
            woundFollowup.items.some((i) => i.snomed_code === '416462003'),
        ).toBe(false);

        // 3. Attached trailing '-', mid-clause contrast, trailing disangkal across list, relapse
        const attachedDash = mapComplaintTextWithGlossary(
            'chief_complaint',
            'sakit tenggorokan -, MUNTAH-, pilek tdk ada, meriang',
            compiled,
            norm,
        );
        expect(
            attachedDash.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['162397003', 'absent'],
            ['422400008', 'absent'],
            ['64531003', 'absent'],
            ['367391008', 'present'],
        ]);

        const contrastOnly = mapComplaintTextWithGlossary(
            'chief_complaint',
            'tidak ada sesak hanya gatal dan nyeri',
            compiled,
            norm,
        );
        expect(
            contrastOnly.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['267036007', 'absent'],
            ['418290006', 'present'],
            ['22253000', 'present'],
        ]);

        const trailingDisangkalList = mapComplaintTextWithGlossary(
            'chief_complaint',
            'diare, nyeri perut disangkal',
            compiled,
            norm,
        );
        expect(
            trailingDisangkalList.items.map((i) => [
                i.snomed_code,
                i.assertion,
            ]),
        ).toEqual([
            ['62315008', 'absent'],
            ['21522001', 'absent'],
        ]);

        const namedNegatedComplaints = mapComplaintTextWithGlossary(
            'chief_complaint',
            'tidak ada keluhan sakit kepala hebat',
            compiled,
            norm,
        );
        expect(
            namedNegatedComplaints.items.map((i) => [
                i.snomed_code,
                i.assertion,
            ]),
        ).toEqual([['25064002', 'absent']]);

        const relapsedFever = mapComplaintTextWithGlossary(
            'chief_complaint',
            'demam sejak hari sabtu, sudah membaik kemarin hari senin mulai demam lagi',
            compiled,
            norm,
        );
        expect(
            relapsedFever.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['386661006', 'present']]);

        const woundNoPain = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Luka di kelamin tidak nyeri sejak 1 minggu lalu',
            compiled,
            norm,
        );
        expect(
            woundNoPain.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['416462003', 'present'],
            ['22253000', 'absent'],
        ]);

        // 4. 5k unseen audit regressions:
        //    - spaced reduplication ("gatal - gatal") must NEVER flip to absent
        //    - thermal "air panas"/"knalpot panas" must NEVER emit Fever (386661006)
        //    - "batuk tidak berdahak" must stay present (dry cough), NOT Cough absent
        //    - colon-dash "batuk :-, demam:-" must negate cleanly
        //    - conflicting same-code assertions in same field collapse to single truth
        //    - "BAK/ BAB tidak ada keluhan" must NOT emit global 248264000 alongside active pain
        const spacedRedup = mapComplaintTextWithGlossary(
            'chief_complaint',
            'gatal - gatal sejak 1 minggu',
            compiled,
            norm,
        );
        expect(
            spacedRedup.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['418290006', 'present']]);

        const hotWaterBurn = mapComplaintTextWithGlossary(
            'chief_complaint',
            'kontrol luka, setelah terkena air panas dan knalpot panas',
            compiled,
            norm,
        );
        expect(
            hotWaterBurn.items.some((i) => i.snomed_code === '386661006'),
        ).toBe(false);

        const dryCough = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Keluhan batuk tidak berdahak, demam:-',
            compiled,
            norm,
        );
        expect(dryCough.items.map((i) => [i.snomed_code, i.assertion])).toEqual(
            [
                ['49727002', 'present'],
                ['386661006', 'absent'],
            ],
        );

        const sameCodeTemporalResolve = mapComplaintTextWithGlossary(
            'chief_complaint',
            'diare sejak senin, hari ini diare -',
            compiled,
            norm,
        );
        expect(
            sameCodeTemporalResolve.items.map((i) => [
                i.snomed_code,
                i.assertion,
            ]),
        ).toEqual([['62315008', 'resolved']]);

        const organScopedNoComplaint = mapComplaintTextWithGlossary(
            'chief_complaint',
            'nyeri perut sejak 3 hari, BAK/ BAB tidak ada keluhan',
            compiled,
            norm,
        );
        expect(
            organScopedNoComplaint.items.map((i) => [
                i.snomed_code,
                i.assertion,
            ]),
        ).toEqual([['21522001', 'present']]);
    });

    test('handles 5k audit findings: conjunction negation back-prop, third-party contact, past drug side-effect, and healed/normal updates', () => {
        const extraCompiled = compileGlossary([
            ...SAMPLE_GLOSSARY,
            {
                phrase_id: 'mual',
                term_id: 'mual',
                snomed_code: '422587007',
                snomed_display: 'Nausea',
                assertion_override: null,
                priority: 40,
            },
            {
                phrase_id: 'pusing berputar',
                term_id: 'pusing berputar',
                snomed_code: '399153001',
                snomed_display: 'Vertigo',
                assertion_override: null,
                priority: 60,
            },
            {
                phrase_id: 'pusing',
                term_id: 'pusing',
                snomed_code: '40464003',
                snomed_display: 'Dizziness',
                assertion_override: null,
                priority: 40,
            },
            {
                phrase_id: 'tensi darah tinggi',
                term_id: 'hipertensi',
                snomed_code: '38341003',
                snomed_display: 'High blood pressure',
                assertion_override: null,
                priority: 60,
            },
        ]);

        // 1. Trailing "tidak ada" across "dan" negates both bare symptoms
        const conjNeg = mapComplaintTextWithGlossary(
            'chief_complaint',
            'demam tidak ada, mual dan muntah tidak ada',
            extraCompiled,
        );
        expect(conjNeg.items.map((i) => [i.snomed_code, i.assertion])).toEqual([
            ['386661006', 'absent'],
            ['422587007', 'absent'],
            ['422400008', 'absent'],
        ]);

        // 2. Leading "Pasien tidak mengeluhkan A, B, C atau pun D" negates entire list
        const leadingDenyList = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Pasien tidak mengeluhkan pusing berputar, sakit kepala, mual atau pun muntah',
            extraCompiled,
        );
        expect(
            leadingDenyList.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['399153001', 'absent'],
            ['25064002', 'absent'],
            ['422587007', 'absent'],
            ['422400008', 'absent'],
        ]);

        // 3. Third-party contact ("teman kerja yang batuk lama") must NEVER emit patient Cough
        const contactExposure = mapComplaintTextWithGlossary(
            'chief_complaint',
            'pernah kontak dengan teman kerja yang batuk lama',
            extraCompiled,
        );
        expect(
            contactExposure.items.some((i) => i.snomed_code === '49727002'),
        ).toBe(false);

        // 4. Past discontinued drug side effect ("pernah akses prep tapi pusing mual jadi distop") -> resolved
        const pastSideEffect = mapComplaintTextWithGlossary(
            'chief_complaint',
            'pernah akses prep tapi pusing mual jadi distop',
            extraCompiled,
        );
        expect(
            pastSideEffect.items
                .filter((i) => i.snomed_code)
                .map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['40464003', 'resolved'],
            ['422587007', 'resolved'],
        ]);

        // 5. Bare "membaik", "luka sdh kering", and "tensi darahnya normal" -> resolved
        const healedAndNormal = mapComplaintTextWithGlossary(
            'chief_complaint',
            'keluhan batuk : membaik, luka sdh kering',
            extraCompiled,
        );
        expect(
            healedAndNormal.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([
            ['49727002', 'resolved'],
            ['416462003', 'resolved'],
        ]);

        const normalBpToday = mapComplaintTextWithGlossary(
            'chief_complaint',
            '3 hari lalu hanya tensi darah tinggi, hari ini tensi darahnya normal',
            extraCompiled,
        );
        expect(
            normalBpToday.items
                .filter((i) => i.snomed_code === '38341003')
                .map((i) => i.assertion),
        ).toEqual(['resolved']);

        // 6. Deep 1k audit fixes:
        //    - "Demam, keluhan lain disangkal." NEVER emits 248264000 alongside Fever
        //    - "BAK tidak ada masalah" NEVER emits global 248264000
        //    - "rujukan ke poli jantung" NEVER leaks 56265001 Heart disease
        //    - "alergi -" NEVER flips to present even if glossary assertion_override='present'
        const feverNoOther = mapComplaintTextWithGlossary(
            'chief_complaint',
            'Demam, keluhan lain disangkal.',
            extraCompiled,
        );
        expect(
            feverNoOther.items.map((i) => [i.snomed_code, i.assertion]),
        ).toEqual([['386661006', 'present']]);

        const bakOk = mapComplaintTextWithGlossary(
            'chief_complaint',
            'demam, BAK tidak ada masalah',
            extraCompiled,
        );
        expect(bakOk.items.some((i) => i.snomed_code === '248264000')).toBe(
            false,
        );

        const poliCompiled = compileGlossary([
            ...extraCompiled.flatMap((g) => g.entries),
            {
                phrase_id: 'jantung',
                term_id: 'Penyakit jantung',
                snomed_code: '56265001',
                snomed_display: 'Heart disease',
                assertion_override: null,
                priority: 50,
            },
            {
                phrase_id: 'alergi',
                term_id: 'Alergi',
                snomed_code: '609328004',
                snomed_display: 'Allergy',
                assertion_override: 'present',
                priority: 50,
            },
        ]);
        const poliJantung = mapComplaintTextWithGlossary(
            'chief_complaint',
            'pasien datang untuk mencari rujukan ke poli jantung RS surya husada',
            poliCompiled,
        );
        expect(
            poliJantung.items.some((i) => i.snomed_code === '56265001'),
        ).toBe(false);

        const negatedAllergyOverride = mapComplaintTextWithGlossary(
            'chief_complaint',
            'demam, riwayat terapi - alergi -',
            poliCompiled,
        );
        expect(
            negatedAllergyOverride.items
                .filter((i) => i.snomed_code === '609328004')
                .map((i) => i.assertion),
        ).toEqual(['absent']);

        // 7. dev-windows1 19k mining findings:
        //    - "luka pada tangan dan kaki" keeps "dan kaki" attached (0 unresolved!)
        //    - "nafsu makan baik, tidur baik, gerak janin (+), polio 1, ipv, layanan ambulan" -> 0 unresolved
        //    - Poli Jiwa ("melihat bayangan", "mendengar suara") + slang ("lemes", "ambeyen")
        const handFootWound = mapComplaintTextWithGlossary(
            'chief_complaint',
            'luka pada tangan dan kaki',
            poliCompiled,
        );
        expect(handFootWound.unresolvedCount).toBe(0);
        expect(handFootWound.items.map((i) => i.snomed_code)).toEqual([
            '416462003',
        ]);

        const wellnessAndVisitItems = mapComplaintTextWithGlossary(
            'chief_complaint',
            'keluarga meminta layanan ambulan, nafsu makan baik, tidur baik, gerak janin (+), polio 1, ipv',
            poliCompiled,
        );
        expect(wellnessAndVisitItems.unresolvedCount).toBe(0);

        const jiwaAndSlangCompiled = compileGlossary([
            ...poliCompiled.flatMap((g) => g.entries),
            {
                phrase_id: 'melihat bayangan',
                term_id: 'Halusinasi visual',
                snomed_code: '64269007',
                snomed_display: 'Visual hallucinations',
                assertion_override: null,
                priority: 95,
            },
            {
                phrase_id: 'mendengar suara',
                term_id: 'Halusinasi auditorik',
                snomed_code: '45150006',
                snomed_display: 'Auditory hallucinations',
                assertion_override: null,
                priority: 95,
            },
            {
                phrase_id: 'lemas',
                term_id: 'Lemas',
                snomed_code: '84229001',
                snomed_display: 'Fatigue',
                assertion_override: null,
                priority: 50,
            },
        ]);
        const jiwaNorm = compileClinicalNormalizer(
            [{ short_form: 'lemes', expanded_form: 'lemas' }],
            ['melihat bayangan', 'mendengar suara', 'lemas'],
        );
        const jiwaRes = mapComplaintTextWithGlossary(
            'chief_complaint',
            'melihat bayangan, mendengar suara tanpa sumber, lemes',
            jiwaAndSlangCompiled,
            jiwaNorm,
        );
        expect(jiwaRes.unresolvedCount).toBe(0);
        expect(jiwaRes.items.map((i) => i.snomed_code)).toEqual([
            '64269007',
            '45150006',
            '84229001',
        ]);
    });

    test('menangani tidak ada keluhan sakit dan fragmen metadata dahak/darah/pingsan (0083)', () => {
        const noPainRes = mapComplaintTextWithGlossary(
            'chief_complaint',
            'tidak ada keluhan sakit',
            compiled,
        );
        expect(noPainRes.unresolvedCount).toBe(0);
        expect(noPainRes.items[0]?.snomed_code).toBe('248264000');

        const metaRes = mapComplaintTextWithGlossary(
            'chief_complaint',
            'batuk, dahak +, darah (-), pingsan (-), suhu tidak dicek',
            compiled,
        );
        expect(metaRes.unresolvedCount).toBe(0);
        expect(
            metaRes.items
                .filter((i) => i.status === 'matched')
                .map((i) => i.snomed_code),
        ).toEqual(['49727002']);
    });
});
