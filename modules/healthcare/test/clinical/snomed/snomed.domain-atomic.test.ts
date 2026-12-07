import { describe, expect, test } from 'bun:test';
import {
    compileDomainGlossary,
    detectCrossFieldSuggestions,
    extractAllergySubstancesText,
    mapClinicalDomainTextWithGlossary,
    type DomainGlossaryEntry,
} from '../../../src/clinical/snomed/snomed.domain-atomic.ts';

const fixtureGlossary: DomainGlossaryEntry[] = [
    {
        domain: 'personal_history',
        phrase_id: 'snh',
        term_id: 'Stroke non-hemoragik',
        snomed_code: '422504002',
        snomed_display: 'Ischemic stroke',
        assertion_override: null,
        priority: 200,
    },
    {
        domain: 'personal_history',
        phrase_id: 'ht',
        term_id: 'Hipertensi',
        snomed_code: '38341003',
        snomed_display: 'High blood pressure',
        assertion_override: 'present',
        priority: 140,
    },
    {
        domain: 'allergy_substance',
        phrase_id: 'babi',
        term_id: 'Daging babi',
        snomed_code: '226934003',
        snomed_display: 'Pork',
        assertion_override: 'present',
        priority: 170,
    },
    {
        domain: 'allergy_substance',
        phrase_id: 'udang',
        term_id: 'Udang',
        snomed_code: '278840001',
        snomed_display: 'Shrimp',
        assertion_override: 'present',
        priority: 170,
    },
    {
        domain: 'education',
        phrase_id: 'kie kontrol rutin',
        term_id: 'Edukasi kontrol rutin',
        snomed_code: '185389009',
        snomed_display: 'Follow-up visit',
        assertion_override: 'present',
        priority: 190,
    },
    {
        domain: 'education',
        phrase_id: 'minum obat teratur',
        term_id: 'Edukasi minum obat teratur',
        snomed_code: '967006',
        snomed_display: 'Medication education',
        assertion_override: 'present',
        priority: 185,
    },
    {
        domain: 'education',
        phrase_id: 'jaga kebersihan luka',
        term_id: 'Edukasi perawatan dan kebersihan luka',
        snomed_code: '370846005',
        snomed_display: 'Wound healing and wound care education',
        assertion_override: 'present',
        priority: 190,
    },
];

const compiled = compileDomainGlossary(fixtureGlossary);

describe('snomed.domain-atomic Layer 1 matcher', () => {
    test('resolves dirty legacy allergy placeholders in 0 ms without AI escalation', () => {
        for (const raw of [
            'Makanan:-|Obat:Tidak Ada,undefined,null|Umum:-',
            'Makanan:*|Obat:undefined,null|Umum:*',
            'Makanan:disangkal|Umum:disangkal',
            'Makanan:taa|Obat:taa|Umum:taa',
        ]) {
            expect(extractAllergySubstancesText(raw).empty).toBe(true);
            const res = mapClinicalDomainTextWithGlossary(
                'allergy_substance',
                raw,
                compiled,
            );
            expect(res.needsAi).toBe(false);
            expect(res.items).toHaveLength(1);
            expect(res.items[0]?.assertion).toBe('absent');
            expect(res.items[0]?.snomed_code).toBeNull();
        }
    });

    test('extracts real allergens from mixed pipe-delimited allergy string without AI', () => {
        const res = mapClinicalDomainTextWithGlossary(
            'allergy_substance',
            'Makanan:- babi, udang|Obat:tidak|Umum:-',
            compiled,
        );
        expect(res.needsAi).toBe(false);
        expect(res.items.map((i) => i.snomed_code)).toEqual([
            '226934003',
            '278840001',
        ]);
    });

    test('maps Indonesian SNH shorthand to Ischemic stroke (422504002), not hearing loss', () => {
        const res = mapClinicalDomainTextWithGlossary(
            'personal_history',
            'riwayat SNH dan HT',
            compiled,
        );
        expect(res.needsAi).toBe(false);
        expect(res.items.map((i) => i.snomed_code)).toEqual([
            '422504002',
            '38341003',
        ]);
    });

    test('maps composite high-frequency Edukasi phrases deterministically without AI', () => {
        const res = mapClinicalDomainTextWithGlossary(
            'education',
            'KIE kontrol rutin, minum obat teratur, jaga kebersihan luka',
            compiled,
        );
        expect(res.needsAi).toBe(false);
        expect(res.items.map((i) => i.snomed_code)).toEqual([
            '185389009',
            '967006',
            '370846005',
        ]);
    });

    test('escalates to AI when meaningful clinical residual text remains', () => {
        const res = mapClinicalDomainTextWithGlossary(
            'personal_history',
            'riwayat HT dan post ORIF fraktur zygoma',
            compiled,
        );
        expect(res.items.map((i) => i.snomed_code)).toEqual(['38341003']);
        expect(res.needsAi).toBe(true);
    });

    test('detects misplaced allergy/history/education in Keluhan without false positives on negated allergy', () => {
        const allergyHit = detectCrossFieldSuggestions(
            'complaint',
            'gatal-gatal karena alergi udang',
            compiled,
        );
        expect(allergyHit).toHaveLength(1);
        expect(allergyHit[0]?.target_panel).toBe('allergy');
        expect(allergyHit[0]?.snomed_code).toBe('278840001');

        const negatedAllergy = detectCrossFieldSuggestions(
            'complaint',
            'batuk pilek, alergi (-)',
            compiled,
        );
        expect(negatedAllergy).toHaveLength(0);

        const historyHit = detectCrossFieldSuggestions(
            'complaint',
            'pusing sejak pagi, riwayat SNH dan HT',
            compiled,
        );
        expect(historyHit.map((s) => s.snomed_code)).toEqual([
            '422504002',
            '38341003',
        ]);
        expect(historyHit[0]?.target_panel).toBe('history_past');

        const allergyInHistory = detectCrossFieldSuggestions(
            'personal_history',
            'riwayat alergi udang sejak kecil',
            compiled,
        );
        expect(allergyInHistory[0]?.target_panel).toBe('allergy');
        expect(allergyInHistory[0]?.snomed_code).toBe('278840001');

        // Immunization has its own separate form and must NOT be suggested to move to Rencana
        const planImmunization = detectCrossFieldSuggestions(
            'complaint',
            'kunjungan sehat. rencana imunisasi',
            compiled,
        );
        expect(planImmunization).toHaveLength(0);

        const planDental = detectCrossFieldSuggestions(
            'complaint',
            'Px datang ingin menambal gigi',
            compiled,
        );
        expect(planDental[0]?.target_panel).toBe('plan');
        expect(planDental[0]?.snomed_code).toBe('173307000');

        const planReferralAndLab = detectCrossFieldSuggestions(
            'complaint',
            'kontrol memperpanjang rujukan ke poli jantung, cek golda',
            compiled,
        );
        expect(planReferralAndLab.map((s) => s.snomed_code)).toEqual([
            '183519002',
            '44608003',
        ]);
        expect(planReferralAndLab.every((s) => s.target_panel === 'plan')).toBe(
            true,
        );
    });

    test('maps specialty referrals to specific SNOMED referral services without redundant generic Patient referral', () => {
        const internalMed = mapClinicalDomainTextWithGlossary(
            'education',
            'Rujukan ke poli penyakit dalam; Rencana rujukan',
            compiled,
        );
        expect(internalMed.items.map((i) => i.snomed_code)).toEqual([
            '306110004',
        ]);

        const neuro = mapClinicalDomainTextWithGlossary(
            'education',
            'Rujuk ke poli saraf',
            compiled,
        );
        expect(neuro.items.map((i) => i.snomed_code)).toEqual(['183521007']);

        const eye = mapClinicalDomainTextWithGlossary(
            'education',
            'Rujuk poli mata',
            compiled,
        );
        expect(eye.items.map((i) => i.snomed_code)).toEqual(['183543004']);

        const genericOnly = mapClinicalDomainTextWithGlossary(
            'education',
            'Rencana rujukan',
            compiled,
        );
        expect(genericOnly.items.map((i) => i.snomed_code)).toEqual([
            '3457005',
        ]);

        const withHospital = detectCrossFieldSuggestions(
            'complaint',
            'melanjutkan pengobatan ke Poli Penyakit dalam RS surya husada Denpasar',
            compiled,
        );
        expect(withHospital).toHaveLength(1);
        expect(withHospital[0]?.snomed_code).toBe('306110004');
        expect(withHospital[0]?.source_span).toBe(
            'melanjutkan pengobatan ke Poli Penyakit dalam RS surya husada Denpasar',
        );

        const genericWithHospital = detectCrossFieldSuggestions(
            'complaint',
            'perpanjang rujukan ke RS Surya Husada Denpasar',
            compiled,
        );
        expect(genericWithHospital).toHaveLength(1);
        expect(genericWithHospital[0]?.snomed_code).toBe('3457005');
        expect(genericWithHospital[0]?.source_span).toBe(
            'perpanjang rujukan ke RS Surya Husada Denpasar',
        );
    });

    test('preserves full clause context on cross-field moves and avoids partial-span mutilation', () => {
        // Wound care move MUST carry the entire clause so moving to Rencana leaves Keluhan clean
        const woundPlan = detectCrossFieldSuggestions(
            'complaint',
            'kontrol luka jahit pada kaki kanan',
            compiled,
        );
        expect(woundPlan).toHaveLength(1);
        expect(woundPlan[0]?.target_panel).toBe('plan');
        expect(woundPlan[0]?.snomed_code).toBe('225358003');
        expect(woundPlan[0]?.source_span).toBe(
            'kontrol luka jahit pada kaki kanan',
        );

        // Immunization must NEVER be suggested to move to Rencana
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'KONTROL IMUNISASI BCG',
                compiled,
            ),
        ).toHaveLength(0);

        // Active symptom prefixed by "kontrol" must NOT trigger generic Follow-up visit move
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'kontrol bengkak pada kuku ibu jari tangan kiri',
                compiled,
            ),
        ).toHaveLength(0);

        // Past-completed visit action must NOT trigger a new Rencana move
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'Diare sejak tadi pagi, sudah sempat mencari SKS tgl 11 bulan ini',
                compiled,
            ),
        ).toHaveLength(0);

        // Incoming referral letter ("rujukan dr spog") for lab test emits ONLY Laboratory test
        const incomingRefLab = detectCrossFieldSuggestions(
            'complaint',
            'rencana cek lab ibu hamil rujukan dr spog dan keluhan saat ini masih mual',
            compiled,
        );
        expect(incomingRefLab).toHaveLength(1);
        expect(incomingRefLab[0]?.snomed_code).toBe('15220000');
        expect(incomingRefLab[0]?.source_span).toBe(
            'rencana cek lab ibu hamil rujukan dr spog',
        );

        // "poli interne" and "Kontrol rutin ke poli Urologi" map to specialty referral codes
        const interne = detectCrossFieldSuggestions(
            'complaint',
            'Melanjutkan terapi ke poli interne rs bali jimbaran',
            compiled,
        );
        expect(interne[0]?.snomed_code).toBe('306110004');
        const uro = detectCrossFieldSuggestions(
            'complaint',
            'Kontrol rutin ke poli Urologi RSD Mangusada dengan hyperplasia prostat, keluhan (-)',
            compiled,
        );
        expect(uro).toHaveLength(1);
        expect(uro[0]?.snomed_code).toBe('306201000');
        expect(uro[0]?.source_span).toBe(
            'Kontrol rutin ke poli Urologi RSD Mangusada dengan hyperplasia prostat',
        );

        // ARV / medication refill coalesces trailing stock/schedule clauses so nothing orphans
        const arvRefill = detectCrossFieldSuggestions(
            'complaint',
            'pasien dtg untuk ambil obat arv , sisa obat arv habis kemarin , tpt habis sabtu yll',
            compiled,
        );
        expect(arvRefill).toHaveLength(1);
        expect(arvRefill[0]?.snomed_code).toBe('103742009');
        expect(arvRefill[0]?.source_span).toBe(
            'pasien dtg untuk ambil obat arv , sisa obat arv habis kemarin , tpt habis sabtu yll',
        );

        // Parenthesized medication stock list never splits mid-parenthesis
        const parenRefill = detectCrossFieldSuggestions(
            'complaint',
            'mau ambil obat,sisa obat s/d 16/6/2021(tdf=1,3tc=3,aluvia=6),keluhan tdk ada',
            compiled,
        );
        expect(parenRefill).toHaveLength(1);
        expect(parenRefill[0]?.source_span).toBe(
            'mau ambil obat,sisa obat s/d 16/6/2021(tdf=1,3tc=3,aluvia=6)',
        );

        // Lab analyte list coalesces together cleanly
        const labList = detectCrossFieldSuggestions(
            'complaint',
            'kontrol gula, asam urat, kolesterol, keluhan tidak ada',
            compiled,
        );
        expect(labList).toHaveLength(1);
        expect(labList[0]?.source_span).toBe(
            'kontrol gula, asam urat, kolesterol',
        );

        // Mixed plan + symptom splits cleanly so acute symptoms are NEVER swallowed
        const ancWithHeadache = detectCrossFieldSuggestions(
            'complaint',
            'ibu rencana periksa hamil rutin dan mengatakan pusing dari kemarin',
            compiled,
        );
        expect(ancWithHeadache).toHaveLength(1);
        expect(ancWithHeadache[0]?.source_span).toBe(
            'ibu rencana periksa hamil rutin',
        );

        // Unsplittable mixed symptom + plan ("ANC RUTIN SKT PINGGANG", "periksa gigi sakit") does NOT move
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'ANC RUTIN SKT PINGGANG',
                compiled,
            ),
        ).toHaveLength(0);
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'periksa gigi sakit',
                compiled,
            ),
        ).toHaveLength(0);

        // Trailing negated past history ("riwayat HT-, asma-") and incoming referral ("rujuk balik dari ...") do NOT trigger moves
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'mual+, riwayat HT-',
                compiled,
            ),
        ).toHaveLength(0);
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'Px rujuk balik dari Rs Mangusada dg dx HHD',
                compiled,
            ),
        ).toHaveLength(0);
    });

    test('blocks 5k audit false positives (alergi -, riwayat leaks, relapse obat habis, KB history) and detects Puskesmas visits', () => {
        const extendedCompiled = compileDomainGlossary([
            ...fixtureGlossary,
            {
                domain: 'allergy_substance',
                phrase_id: 'pct',
                term_id: 'Parasetamol',
                snomed_code: '387517004',
                snomed_display: 'Paracetamol',
                assertion_override: 'present',
                priority: 170,
            },
            {
                domain: 'personal_history',
                phrase_id: 'demam',
                term_id: 'Demam',
                snomed_code: '386661006',
                snomed_display: 'Fever',
                assertion_override: null,
                priority: 100,
            },
            {
                domain: 'personal_history',
                phrase_id: 'batuk',
                term_id: 'Batuk',
                snomed_code: '49727002',
                snomed_display: 'Cough',
                assertion_override: null,
                priority: 100,
            },
            {
                domain: 'personal_history',
                phrase_id: 'muntah',
                term_id: 'Muntah',
                snomed_code: '422400008',
                snomed_display: 'Vomiting',
                assertion_override: null,
                priority: 100,
            },
        ]);

        // 1. CRITICAL SAFETY: "riwayat terapi pct , alergi -" MUST NEVER suggest Paracetamol allergy
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'bisul pada kanan sejak 4 hari, keluhan lain tidak ada riwayat terapi pct , alergi -',
                extendedCompiled,
            ),
        ).toHaveLength(0);

        // 2. Non-RPD "riwayat" and acute RPS symptoms MUST NEVER leak into history_past
        for (const text of [
            'PASIEN DIKELUHKAN batuk, pilek demma sejak kemarin, riwayat minum obat tidak mau membaik, setiap makan muntah',
            'saat batuk nyeri dada hingga ke punggung, riwayat TB disangkal, riwayat batuk di lingkungan kerja',
            'nyeri saat awal benjolan, ma/mi dbn, , riwayat batuk lama disangkal',
            'pasien mengeluh batuk , pilek rdang tenggorokan sejak kemarin riwayat demam',
        ]) {
            expect(
                detectCrossFieldSuggestions(
                    'complaint',
                    text,
                    extendedCompiled,
                ),
            ).toHaveLength(0);
        }

        // 3. Relapse "obat habis keluhan kembali", KB history, typo incoming referral, and immunization typos MUST NOT move
        for (const text of [
            'leher masih terasa sakit, kaku +, sudah sempat kesini, obat habis keluhan kembali.',
            'sakit perut disebelah kanan sejak tadi malam, tidak memakai kb --> seminggu yll pp test negatif',
            'haid terakhir 2 thn krn pakai KB suntik 3 bulan',
            'pasien rujuk baik dari rsd mangusda dengan dignosa, pain in throat and chest (R07)',
            'pasien rujukan poli KIA untuk imunisadi TD4',
            'KONTROL BAYI BARU LAHIR, IMUNISASI BCG DAN POLIO 1',
            'KONTROL TENSI KAKI KIRISAKIT SEJAK SEBULAN',
        ]) {
            expect(
                detectCrossFieldSuggestions(
                    'complaint',
                    text,
                    extendedCompiled,
                ),
            ).toHaveLength(0);
        }

        // 4. High-frequency Puskesmas visits detected in 0 ms
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'pasien datang untuk cek VCT',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('171121004');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'pasien datang untuk ambil dosis methadone',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('1375995004');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'pasien dtg untuk akses prep , sisa obat prep 11 tab',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('1137457009');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'Mencari surat keterangan calon pengantin',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('86515003');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'mencari surat sehak untuk mendaki',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('103695000');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'ganti selang kencing',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('176192000');

        // 5. Deep 1k audit fixes:
        //    - "posyandu lansia" -> Screening - health check (275926002), NEVER Child development checks (281010000)
        //    - "SURAT RUJUKAN BALIK" -> NEVER Patient referral (3457005)
        //    - "kontrol bbl bayi tampak kuning" -> NEVER swallowed by Follow-up visit (185389009)
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'posyandu lansia',
                extendedCompiled,
            )[0]?.snomed_code,
        ).toBe('275926002');
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'PASIEN DATANG MEMBAWA SURAT RUJUKAN BALIK UNTUK AMBIL OBAT RUTIN',
                extendedCompiled,
            ).some((s) => s.snomed_code === '3457005'),
        ).toBe(false);
        expect(
            detectCrossFieldSuggestions(
                'complaint',
                'kontrol bbl bayi tampak kuning seluruh tubuh',
                extendedCompiled,
            ),
        ).toHaveLength(0);
    });
});
