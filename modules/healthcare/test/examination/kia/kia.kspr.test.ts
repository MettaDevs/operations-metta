import { describe, expect, test } from 'bun:test';
import type { VisitLabSummaryOrder } from '../../../src/laboratory/order/lab-order.satusehat.ts';
import {
    computeGestationalAge,
    computeHplNaegele,
    computeKspr,
    computePrePregnancyBmi,
    computePreeclampsiaScreening,
    ksprFactors,
    ksprInitialScore,
    mapLabSummariesToAnc,
    suggestKunjunganKf,
} from '../../../src/examination/kia/kia.kspr.ts';

describe('KIA Poedji Rochjati KSPR & Buku Pink helpers', () => {
    test('KSPR factor catalog includes groups I, II, III with initial score 2', () => {
        expect(ksprInitialScore).toBe(2);
        expect(ksprFactors.some((f) => f.group === 'I')).toBe(true);
        expect(ksprFactors.some((f) => f.group === 'II')).toBe(true);
        expect(ksprFactors.some((f) => f.group === 'III')).toBe(true);
        expect(ksprFactors.length).toBeGreaterThanOrEqual(20);
    });

    test('computeKspr classifies KRR, KRT, KRST and deduplicates/filters codes', () => {
        expect(computeKspr([])).toEqual({
            score: 2,
            category: 'Kehamilan Risiko Rendah (KRR)',
            color: '#16a34a',
            validCodes: [],
        });

        expect(
            computeKspr(['unknown_code', 'primi_muda', 'primi_muda']),
        ).toEqual({
            score: 6,
            category: 'Kehamilan Risiko Tinggi (KRT)',
            color: '#eab308',
            validCodes: ['primi_muda'],
        });

        expect(computeKspr(['primi_muda', 'terlalu_pendek'])).toEqual({
            score: 10,
            category: 'Kehamilan Risiko Tinggi (KRT)',
            color: '#eab308',
            validCodes: ['primi_muda', 'terlalu_pendek'],
        });

        expect(computeKspr(['bekas_sesar', 'primi_muda'])).toEqual({
            score: 14,
            category: 'Kehamilan Risiko Sangat Tinggi (KRST)',
            color: '#dc2626',
            validCodes: ['bekas_sesar', 'primi_muda'],
        });

        expect(computeKspr(['perdarahan_hamil', 'hamil_kembar'])).toEqual({
            score: 14,
            category: 'Kehamilan Risiko Sangat Tinggi (KRST)',
            color: '#dc2626',
            validCodes: ['perdarahan_hamil', 'hamil_kembar'],
        });
    });

    test('computeHplNaegele adds 280 days and rejects invalid dates', () => {
        expect(computeHplNaegele('2026-01-01')).toBe('2026-10-08');
        expect(computeHplNaegele('2024-01-01')).toBe('2024-10-07');
        expect(computeHplNaegele('2026-02-30')).toBeNull();
        expect(computeHplNaegele('not-a-date')).toBeNull();
    });

    test('computeGestationalAge computes weeks, days, and trimesters 1..3', () => {
        expect(computeGestationalAge('2026-01-01', '2026-01-01')).toEqual({
            weeks: 0,
            days: 0,
            trimester: 1,
        });
        expect(computeGestationalAge('2026-01-01', '2026-04-01')).toEqual({
            weeks: 12,
            days: 6,
            trimester: 1,
        });
        expect(computeGestationalAge('2026-01-01', '2026-04-02')).toEqual({
            weeks: 13,
            days: 0,
            trimester: 2,
        });
        expect(computeGestationalAge('2026-01-01', '2026-07-16')).toEqual({
            weeks: 28,
            days: 0,
            trimester: 3,
        });
        expect(computeGestationalAge('2026-05-01', '2026-04-01')).toBeNull();
    });

    test('computePrePregnancyBmi computes BMI category and target weight gain', () => {
        expect(computePrePregnancyBmi(42, 160)).toEqual({
            bmi: 16.41,
            category: 'Kurus',
            targetGainMinKg: 12.5,
            targetGainMaxKg: 18,
        });
        expect(computePrePregnancyBmi(55, 160)).toEqual({
            bmi: 21.48,
            category: 'Normal',
            targetGainMinKg: 11.5,
            targetGainMaxKg: 16,
        });
        expect(computePrePregnancyBmi(68, 160)).toEqual({
            bmi: 26.56,
            category: 'Gemuk',
            targetGainMinKg: 7,
            targetGainMaxKg: 11.5,
        });
        expect(computePrePregnancyBmi(82, 160)).toEqual({
            bmi: 32.03,
            category: 'Obesitas',
            targetGainMinKg: 5,
            targetGainMaxKg: 9,
        });
        expect(computePrePregnancyBmi(0, 160)).toBeNull();
    });

    test('computePreeclampsiaScreening evaluates moderate and high risk factors', () => {
        expect(computePreeclampsiaScreening([], [])).toBe('Normal');
        expect(computePreeclampsiaScreening(['usia_35'], [])).toBe(
            'Risiko Sedang',
        );
        expect(computePreeclampsiaScreening(['usia_35', 'usia_35'], [])).toBe(
            'Risiko Sedang',
        );
        expect(
            computePreeclampsiaScreening(['usia_35', 'obesitas_imt_30'], []),
        ).toBe('Risiko Tinggi');
        expect(computePreeclampsiaScreening([], ['hipertensi_kronis'])).toBe(
            'Risiko Tinggi',
        );
    });

    test('suggestKunjunganKf maps days since delivery to KF1..KF4', () => {
        expect(suggestKunjunganKf(0)).toBe('KF1');
        expect(suggestKunjunganKf(2)).toBe('KF1');
        expect(suggestKunjunganKf(3)).toBe('KF2');
        expect(suggestKunjunganKf(7)).toBe('KF2');
        expect(suggestKunjunganKf(8)).toBe('KF3');
        expect(suggestKunjunganKf(28)).toBe('KF3');
        expect(suggestKunjunganKf(29)).toBe('KF4');
        expect(suggestKunjunganKf(42)).toBe('KF4');
    });

    test('mapLabSummariesToAnc maps LOINC and Indonesian names, auto-flags anemia, and skips cancelled items', () => {
        const orders: VisitLabSummaryOrder[] = [
            {
                id: 'ord-new',
                visit_id: 'v-2',
                number: 'LAB-002',
                status: 'selesai',
                ordered_at: '2026-04-10T09:00:00Z',
                completed_at: '2026-04-10T10:00:00Z',
                items: [
                    {
                        id: 'item-hb',
                        name: 'Hemoglobin',
                        code: '718-7',
                        cancelled: false,
                        results: [
                            {
                                id: 'res-hb',
                                code: '718-7',
                                name: 'Hemoglobin',
                                type: 'numerik',
                                value: '10.4',
                                numeric_value: 10.4,
                                unit: 'g/dL',
                                ucum: 'g/dL',
                                reference_text: '11.0 - 15.0',
                                interpretation: 'tidak_normal',
                                measured_at: '2026-04-10T10:00:00Z',
                            },
                        ],
                    },
                    {
                        id: 'item-cancel',
                        name: 'Protein Urin',
                        code: '5804-0',
                        cancelled: true,
                        results: [
                            {
                                id: 'res-cancel',
                                code: '5804-0',
                                name: 'Protein Urin',
                                type: 'teks',
                                value: '+3',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Negatif',
                                interpretation: 'kritis',
                                measured_at: '2026-04-10T10:00:00Z',
                            },
                        ],
                    },
                    {
                        id: 'item-triple',
                        name: 'Skrining Triple Eliminasi',
                        code: null,
                        cancelled: false,
                        results: [
                            {
                                id: 'res-hbsag',
                                code: '5196-1',
                                name: 'HBsAg',
                                type: 'teks',
                                value: 'Non-Reaktif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Non-Reaktif',
                                interpretation: 'normal',
                                measured_at: '2026-04-10T10:00:00Z',
                            },
                            {
                                id: 'res-sifilis',
                                code: '22587-0',
                                name: 'Sifilis (RPR)',
                                type: 'teks',
                                value: 'Non-Reaktif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Non-Reaktif',
                                interpretation: 'normal',
                                measured_at: '2026-04-10T10:00:00Z',
                            },
                            {
                                id: 'res-hiv',
                                code: '75622-1',
                                name: 'HIV Rapid',
                                type: 'teks',
                                value: 'Non-Reaktif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Non-Reaktif',
                                interpretation: 'normal',
                                measured_at: '2026-04-10T10:00:00Z',
                            },
                        ],
                    },
                ],
            },
            {
                id: 'ord-old',
                visit_id: 'v-1',
                number: 'LAB-001',
                status: 'selesai',
                ordered_at: '2026-03-01T09:00:00Z',
                completed_at: '2026-03-01T10:00:00Z',
                items: [
                    {
                        id: 'item-old-hb',
                        name: 'Hemoglobin',
                        code: '718-7',
                        cancelled: false,
                        results: [
                            {
                                id: 'res-old-hb',
                                code: '718-7',
                                name: 'Hemoglobin',
                                type: 'numerik',
                                value: '12.5',
                                numeric_value: 12.5,
                                unit: 'g/dL',
                                ucum: 'g/dL',
                                reference_text: '11.0 - 15.0',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                        ],
                    },
                    {
                        id: 'item-misc',
                        name: 'Panel KIA Lengkap',
                        code: null,
                        cancelled: false,
                        results: [
                            {
                                id: 'res-goldar',
                                code: null,
                                name: 'Golongan Darah',
                                type: 'teks',
                                value: 'O',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: null,
                                interpretation: null,
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-rhesus',
                                code: '10331-7',
                                name: 'Rhesus',
                                type: 'teks',
                                value: 'Positif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: null,
                                interpretation: null,
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-prot',
                                code: '2888-6',
                                name: 'Protein Urin',
                                type: 'teks',
                                value: '+1',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Negatif',
                                interpretation: 'tidak_normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-gds',
                                code: '2345-7',
                                name: 'Glukosa Sewaktu',
                                type: 'numerik',
                                value: '112',
                                numeric_value: 112,
                                unit: 'mg/dL',
                                ucum: 'mg/dL',
                                reference_text: '< 200',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-gdp',
                                code: '1558-6',
                                name: 'Gula Puasa',
                                type: 'numerik',
                                value: '92',
                                numeric_value: 92,
                                unit: 'mg/dL',
                                ucum: 'mg/dL',
                                reference_text: '< 100',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-2jpp',
                                code: '1521-4',
                                name: 'Glukosa 2JPP',
                                type: 'numerik',
                                value: '130',
                                numeric_value: 130,
                                unit: 'mg/dL',
                                ucum: 'mg/dL',
                                reference_text: '< 140',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-tb',
                                code: null,
                                name: 'Pemeriksaan BTA TB',
                                type: 'teks',
                                value: 'Negatif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Negatif',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                            {
                                id: 'res-malaria',
                                code: null,
                                name: 'RDT Malaria',
                                type: 'teks',
                                value: 'Negatif',
                                numeric_value: null,
                                unit: null,
                                ucum: null,
                                reference_text: 'Negatif',
                                interpretation: 'normal',
                                measured_at: '2026-03-01T10:00:00Z',
                            },
                        ],
                    },
                ],
            },
        ];

        const mapped = mapLabSummariesToAnc(orders);
        expect(mapped.lab_hb).toBe(10.4);
        expect(mapped.lab_anemia).toBe('Anemia');
        expect(mapped.lab_golongan_darah).toBe('O');
        expect(mapped.lab_rhesus).toBe('Positif');
        expect(mapped.lab_proteinuria).toBe('+1');
        expect(mapped.lab_glukosa_sewaktu).toBe(112);
        expect(mapped.lab_glukosa_puasa).toBe(92);
        expect(mapped.lab_glukosa_2jpp).toBe(130);
        expect(mapped.lab_hbsag).toBe('Non-Reaktif');
        expect(mapped.lab_sifilis).toBe('Non-Reaktif');
        expect(mapped.lab_hiv).toBe('Non-Reaktif');
        expect(mapped.lab_tb).toBe('Negatif');
        expect(mapped.lab_malaria).toBe('Negatif');
        expect(
            mapped.lab_items.some((item) => item.result_id === 'res-cancel'),
        ).toBe(false);
        expect(
            mapped.lab_items.find((item) => item.result_id === 'res-hb')
                ?.mapped_field,
        ).toBe('lab_hb');
    });
});
