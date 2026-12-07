import { describe, expect, test } from 'bun:test';
import {
    BoundedLruCache,
    aggregateClinicPatterns,
    cleanClinicalText,
    computeClinicPriorScore,
    computeRecencyDecay,
    normalizeSectionKey,
    normalizeSymptomKey,
    rankIcd10WithClinicPriors,
    scorePatientHistoryPriors,
} from '../../../src/clinical/clinic-patterns/clinic-patterns.scoring.ts';
import type {
    ClinicIcd10Prior,
    LexicalIcd10Candidate,
    PatientHistoryDiagnosis,
    RawClinicalCase,
} from '../../../src/clinical/clinic-patterns/clinic-patterns.schema.ts';

describe('clinic-patterns normalization and text cleaning', () => {
    test('normalizeSectionKey normalizes poli names and falls back to wildcard', () => {
        expect(normalizeSectionKey('  Poli  Umum / BP  ')).toBe('poli umum bp');
        expect(normalizeSectionKey('')).toBe('*');
        expect(normalizeSectionKey(null)).toBe('*');
        expect(normalizeSectionKey(undefined)).toBe('*');
    });

    test('normalizeSymptomKey keeps dots for ICD-10 codes and strips punctuation', () => {
        expect(normalizeSymptomKey('  Batuk, Pilek!  ')).toBe('batuk pilek');
        expect(normalizeSymptomKey('J06.9')).toBe('j06.9');
    });

    test('cleanClinicalText filters noise, short strings, and placeholders', () => {
        expect(cleanClinicalText(null)).toBeNull();
        expect(cleanClinicalText('   ')).toBeNull();
        expect(cleanClinicalText('-')).toBeNull();
        expect(cleanClinicalText('--')).toBeNull();
        expect(cleanClinicalText('sama')).toBeNull();
        expect(cleanClinicalText('Kontrol')).toBeNull();
        expect(cleanClinicalText('abc')).toBeNull();
        expect(
            cleanClinicalText('  Istirahat cukup   dan minum air hangat  '),
        ).toBe('Istirahat cukup dan minum air hangat');
    });
});

describe('clinic-patterns scoring and recency decay', () => {
    test('computeRecencyDecay decays by half each half-life and stays in [0, 1]', () => {
        expect(computeRecencyDecay(0, 90)).toBe(1);
        expect(computeRecencyDecay(-5, 90)).toBe(1);
        expect(computeRecencyDecay(90, 90)).toBeCloseTo(0.5, 6);
        expect(computeRecencyDecay(180, 90)).toBeCloseTo(0.25, 6);
        expect(computeRecencyDecay(1000, 90)).toBeGreaterThanOrEqual(0);
    });

    test('computeClinicPriorScore uses Wilson lower bound with recency decay bounded [0, 1]', () => {
        expect(computeClinicPriorScore(0, 10, 1)).toBe(0);
        expect(computeClinicPriorScore(5, 0, 1)).toBe(0);

        const smallSample = computeClinicPriorScore(2, 2, 1);
        const largeSample = computeClinicPriorScore(40, 40, 1);
        expect(largeSample).toBeGreaterThan(smallSample);
        expect(largeSample).toBeLessThanOrEqual(1);
        expect(smallSample).toBeGreaterThan(0);

        const decayed = computeClinicPriorScore(40, 40, 0.5);
        expect(decayed).toBeCloseTo(largeSample * 0.5, 6);
    });
});

describe('rankIcd10WithClinicPriors', () => {
    const baseLexical: LexicalIcd10Candidate[] = [
        {
            kode: 'J00',
            kode_bpjs: 'J00',
            nama: 'Acute nasopharyngitis [common cold]',
            grup_icd: 'J00-J06',
            non_spesialis: true,
            skdr: false,
            score: 0.6,
        },
        {
            kode: 'J06.9',
            kode_bpjs: 'J06.9',
            nama: 'Acute upper respiratory infection, unspecified',
            grup_icd: 'J00-J06',
            non_spesialis: true,
            skdr: false,
            score: 0.5,
        },
    ];

    test('boosts clinic-preferred ICD-10 above slightly higher lexical score', () => {
        const priors: ClinicIcd10Prior[] = [
            {
                section_key: 'poli umum',
                symptom_key: 'batuk pilek',
                icd10_code: 'J06.9',
                icd10_name: 'Acute upper respiratory infection, unspecified',
                support_count: 42,
                total_for_key: 50,
                wilson_score: 0.71,
                recency_weight: 0.92,
                last_seen_at: '2026-12-01T00:00:00Z',
            },
        ];

        const ranked = rankIcd10WithClinicPriors(baseLexical, priors);
        expect(ranked[0]?.kode).toBe('J06.9');
        expect(ranked[0]?.clinic_support_count).toBe(42);
        expect(ranked[0]?.clinic_prior_score).toBeGreaterThan(0.6);
        expect(ranked[0]?.combined_score).toBeGreaterThan(
            ranked[1]?.combined_score ?? 0,
        );
    });

    test('injects high-prior clinic ICD-10 missed by lexical search', () => {
        const priors: ClinicIcd10Prior[] = [
            {
                section_key: 'poli umum',
                symptom_key: 'ambil obat arv',
                icd10_code: 'B20',
                icd10_name:
                    'Human immunodeficiency virus [HIV] disease resulting in infectious and parasitic diseases',
                support_count: 18,
                total_for_key: 20,
                wilson_score: 0.69,
                recency_weight: 0.95,
                last_seen_at: '2026-12-02T00:00:00Z',
            },
        ];

        const ranked = rankIcd10WithClinicPriors([], priors);
        expect(ranked).toHaveLength(1);
        expect(ranked[0]?.kode).toBe('B20');
        expect(ranked[0]?.clinic_support_count).toBe(18);
        expect(ranked[0]?.combined_score).toBeGreaterThan(0.5);
    });
});

describe('aggregateClinicPatterns', () => {
    test('caps ICD-10 priors and note patterns to top-K per group and enforces minSupport', () => {
        const now = new Date('2026-12-04T00:00:00Z');
        const cases: RawClinicalCase[] = [];

        // 7 distinct ICD-10 codes for the same symptom, each with >= 2 support.
        const codes = [
            'J06.9',
            'J00',
            'J02.9',
            'J03.9',
            'J20.9',
            'R05',
            'J04.0',
        ];
        codes.forEach((code, idx) => {
            const count = 8 - idx;
            for (let i = 0; i < count; i++) {
                cases.push({
                    section_name: 'Poli Umum',
                    symptom_keys: ['Batuk Pilek'],
                    icd10_code: code,
                    icd10_name: `Diagnosis ${code}`,
                    education: `Edukasi kanonik ${code} istirahat cukup`,
                    plan:
                        i % 2 === 0
                            ? '-'
                            : `Kontrol ulang bila memberat ${code}`,
                    nursing_care: `D.0001 Bersihan Jalan Napas Tidak Efektif ${code}`,
                    nursing_actions: `Observasi frekuensi napas dan saturasi ${code}`,
                    observed_at: '2026-12-01T08:00:00Z',
                    education_snomed_code: '409073007',
                    education_snomed_display: 'Education',
                });
            }
        });

        // Single-occurrence case that must be excluded by default minSupport=2.
        cases.push({
            section_name: 'Poli Umum',
            symptom_keys: ['Batuk Pilek'],
            icd10_code: 'Z99.9',
            icd10_name: 'Rare one-off',
            education: 'Hanya sekali muncul',
            observed_at: '2026-12-03T08:00:00Z',
        });

        const bundle = aggregateClinicPatterns(cases, { now, maxPerKey: 5 });

        const poliUmumPriors = bundle.icd10Priors.filter(
            (p) =>
                p.section_key === 'poli umum' &&
                p.symptom_key === 'batuk pilek',
        );
        expect(poliUmumPriors).toHaveLength(5);
        expect(poliUmumPriors[0]?.icd10_code).toBe('J06.9');
        expect(poliUmumPriors.some((p) => p.icd10_code === 'Z99.9')).toBe(
            false,
        );

        const wildcardPriors = bundle.icd10Priors.filter(
            (p) => p.section_key === '*' && p.symptom_key === 'batuk pilek',
        );
        expect(wildcardPriors).toHaveLength(5);

        const eduTemplates = bundle.notePatterns.filter(
            (n) =>
                n.section_key === 'poli umum' &&
                n.note_kind === 'education' &&
                n.trigger_key === 'batuk pilek',
        );
        expect(eduTemplates).toHaveLength(5);
        expect(eduTemplates[0]?.snomed_code).toBe('409073007');

        // Noise plan '-' must never appear in notePatterns.
        expect(bundle.notePatterns.some((n) => n.canonical_text === '-')).toBe(
            false,
        );
    });
});

describe('BoundedLruCache concurrency and eviction', () => {
    test('evicts least-recently-used keys when exceeding maxEntries', () => {
        const cache = new BoundedLruCache<number>({
            maxEntries: 3,
            ttlMs: 60_000,
        });
        cache.set('a', 1);
        cache.set('b', 2);
        cache.set('c', 3);
        // Touch 'a' so 'b' becomes LRU.
        expect(cache.get('a')).toBe(1);
        cache.set('d', 4);
        expect(cache.size).toBe(3);
        expect(cache.get('b')).toBeUndefined();
        expect(cache.get('a')).toBe(1);
        expect(cache.get('c')).toBe(3);
        expect(cache.get('d')).toBe(4);
    });

    test('coalesces concurrent single-flight loads and bounds memory across 100 tenants', async () => {
        const cache = new BoundedLruCache<string>({
            maxEntries: 64,
            ttlMs: 60_000,
        });

        let sameKeyLoads = 0;
        const sameKeyPromises = Array.from({ length: 25 }, () =>
            cache.getOrLoad('tenant-hot|poli umum|batuk', async () => {
                sameKeyLoads += 1;
                await Bun.sleep(10);
                return 'coalesced-result';
            }),
        );
        const sameKeyResults = await Promise.all(sameKeyPromises);
        expect(sameKeyLoads).toBe(1);
        expect(sameKeyResults.every((r) => r === 'coalesced-result')).toBe(
            true,
        );

        // Simulate 120 concurrent distinct tenants hitting the cache.
        let tenantLoads = 0;
        const tenantPromises = Array.from({ length: 120 }, (_, i) =>
            cache.getOrLoad(`tenant-${i}|poli umum|demam`, async () => {
                tenantLoads += 1;
                return `val-${i}`;
            }),
        );
        const tenantResults = await Promise.all(tenantPromises);
        expect(tenantLoads).toBe(120);
        expect(tenantResults[0]).toBe('val-0');
        expect(tenantResults[119]).toBe('val-119');
        expect(cache.size).toBeLessThanOrEqual(64);
    });
});

describe('scorePatientHistoryPriors conditional weighting (anti-anchoring)', () => {
    test('boosts recent same-poli follow-up while keeping cross-poli chronic history as zero-boost context only', () => {
        const now = new Date('2026-12-04T10:00:00Z');
        const history: PatientHistoryDiagnosis[] = [
            // 5x chronic hypertension at Poli Umum
            ...Array.from({ length: 5 }, (_, idx) => ({
                icd10_code: 'I10',
                icd10_name: 'Essential (primary) hypertension',
                section_name: 'Poli Umum',
                chief_complaint: 'kontrol darah tinggi rutin',
                observed_at: `2026-11-${String(10 + idx).padStart(2, '0')}T08:00:00Z`,
            })),
            // 1x recent dental visit 10 days ago at Poli Gigi
            {
                icd10_code: 'K04.0',
                icd10_name: 'Pulpitis',
                section_name: 'Poli Gigi',
                chief_complaint: 'gigi geraham ngilu saat minum dingin',
                observed_at: '2026-11-24T08:00:00Z',
            },
        ];

        const priors = scorePatientHistoryPriors(history, {
            currentSectionName: 'Poli Gigi',
            currentComplaintText: 'gigi geraham masih ngilu',
            now,
        });

        const pulpitis = priors.find((p) => p.icd10_code === 'K04.0');
        const htn = priors.find((p) => p.icd10_code === 'I10');

        expect(pulpitis).toBeDefined();
        expect(pulpitis?.boost_score).toBeGreaterThan(0.15);
        expect(pulpitis?.boost_score).toBeLessThanOrEqual(0.35);
        expect(pulpitis?.same_section).toBe(true);

        // Cross-poli chronic hypertension MUST have 0 boost so it never hijacks Poli Gigi diagnosis
        expect(htn).toBeDefined();
        expect(htn?.boost_score).toBe(0);
        expect(htn?.is_chronic_context).toBe(true);

        const lexical: LexicalIcd10Candidate[] = [
            {
                kode: 'K02.9',
                kode_bpjs: null,
                nama: 'Dental caries, unspecified',
                grup_icd: null,
                non_spesialis: true,
                skdr: false,
                score: 0.72,
            },
            {
                kode: 'K04.0',
                kode_bpjs: null,
                nama: 'Pulpitis',
                grup_icd: null,
                non_spesialis: true,
                skdr: false,
                score: 0.68,
            },
        ];

        const ranked = rankIcd10WithClinicPriors(lexical, [], priors);
        expect(ranked[0]?.kode).toBe('K04.0');
        expect(ranked[0]?.patient_history_boost).toBeGreaterThan(0.15);
        // I10 must NOT be injected into dental candidates
        expect(ranked.some((r) => r.kode === 'I10')).toBe(false);
    });

    test('applies moderate recency-decayed boost when complaint overlaps even after 30 days', () => {
        const now = new Date('2026-12-04T10:00:00Z');
        const history: PatientHistoryDiagnosis[] = [
            {
                icd10_code: 'J45.9',
                icd10_name: 'Asthma, unspecified',
                section_name: 'Poli Umum',
                chief_complaint: 'sesak napas mengi kambuh malam hari',
                observed_at: '2026-09-20T08:00:00Z',
            },
        ];

        const priors = scorePatientHistoryPriors(history, {
            currentSectionName: 'UGD',
            currentComplaintText: 'sesak napas mengi kambuh sejak semalam',
            now,
        });

        expect(priors).toHaveLength(1);
        expect(priors[0]?.boost_score).toBeGreaterThan(0.05);
        expect(priors[0]?.boost_score).toBeLessThanOrEqual(0.35);
        expect(priors[0]?.complaint_overlap).toBeGreaterThanOrEqual(0.3);
    });
});
