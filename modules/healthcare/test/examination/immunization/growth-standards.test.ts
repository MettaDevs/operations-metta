import { describe, expect, test } from 'bun:test';
import {
    adjustHeightByMethod,
    ageAtDate,
    assessChildGrowth,
    classifyBbPbTb,
    classifyBbU,
    classifyPbTbU,
    computeKmsPointStatuses,
    kbmGramsForMonth,
    kmsReferenceCurves,
    lmsValueAtZ,
    lmsZScore,
    lookupWeightForAgeLms,
} from '../../../src/examination/immunization/growth-standards.ts';

describe('WHO Child Growth & KMS standards', () => {
    test('calculates exact calendar age in months, remaining days, and WHO decimal months', () => {
        expect(ageAtDate('2025-01-15', '2025-01-15')).toEqual({
            months: 0,
            remainingDays: 0,
            totalDecimalMonths: 0,
        });
        const atHalfYear = ageAtDate('2025-01-15', '2025-07-15');
        expect(atHalfYear.months).toBe(6);
        expect(atHalfYear.remainingDays).toBe(0);

        const partial = ageAtDate('2025-01-31', '2025-02-28');
        expect(partial.months).toBe(0);
        expect(partial.remainingDays).toBe(28);
    });

    test('WHO LMS median gives z_score = 0 and splits male vs female properly', () => {
        const boy0 = lookupWeightForAgeLms('M', 0)!;
        const girl0 = lookupWeightForAgeLms('F', 0)!;
        expect(lmsZScore(boy0[1], boy0)).toBeCloseTo(0, 6);
        expect(lmsZScore(girl0[1], girl0)).toBeCloseTo(0, 6);
        expect(boy0[1]).toBeGreaterThan(girl0[1]);

        const boy24 = assessChildGrowth({
            sex: 'M',
            ageMonths: 24,
            weightKg: 12.1515,
            heightCm: 87.1303,
            heightMethod: 'Berdiri',
        });
        expect(boy24.bb_u.z_score).toBe(0);
        expect(boy24.bb_u.status).toBe('Berat badan normal');
        expect(boy24.pb_tb_u.z_score).toBe(0);
        expect(boy24.pb_tb_u.status).toBe('Normal');

        const severeWasted = assessChildGrowth({
            sex: 'F',
            ageMonths: 12,
            weightKg: 6.2,
            heightCm: 74,
            heightMethod: 'Telentang',
        });
        expect(severeWasted.bb_u.z_score!).toBeLessThan(-3);
        expect(severeWasted.bb_u.status).toBe('Berat badan sangat kurang');
    });

    test('adjusts height +/- 0.7 cm when measurement method differs from age standard', () => {
        expect(adjustHeightByMethod(80, 12, 'Berdiri')).toBe(80.7);
        expect(adjustHeightByMethod(88, 30, 'Telentang')).toBe(87.3);
        expect(adjustHeightByMethod(80, 12, 'Telentang')).toBe(80);
    });

    test('computes Permenkes 2/2020 KBM thresholds and N/T/B/O KMS statuses chronologically', () => {
        expect(kbmGramsForMonth(0)).toBeNull();
        expect(kbmGramsForMonth(1)).toBe(800);
        expect(kbmGramsForMonth(2)).toBe(900);
        expect(kbmGramsForMonth(3)).toBe(800);
        expect(kbmGramsForMonth(6)).toBe(400);
        expect(kbmGramsForMonth(9)).toBe(300);
        expect(kbmGramsForMonth(24)).toBe(200);

        const evaluated = computeKmsPointStatuses([
            { month: 0, weight_kg: 3.2 },
            { month: 1, weight_kg: 4.1 },
            { month: 2, weight_kg: 4.7 },
            { month: 4, weight_kg: 6.2 },
        ]);
        expect(evaluated.map((p) => p.kms_status)).toEqual([
            'B',
            'N',
            'T',
            'O',
        ]);
        expect(evaluated[1]?.weight_gain_grams).toBe(900);
        expect(evaluated[1]?.kbm_grams).toBe(800);
        expect(evaluated[2]?.weight_gain_grams).toBe(600);
        expect(evaluated[2]?.kbm_grams).toBe(900);
    });

    test('reference curves remain monotonically ordered and physiologically accurate (not linear synthetic)', () => {
        const boy = kmsReferenceCurves('M');
        expect(boy.bb_u).toHaveLength(61);
        expect(boy.pb_tb_u).toHaveLength(61);
        const at24 = boy.bb_u[24]!;
        expect(at24.sd_neg_3).toBeLessThan(at24.sd_neg_2);
        expect(at24.sd_neg_2).toBeLessThan(at24.median);
        expect(at24.median).toBeCloseTo(12.15, 2);
        expect(at24.sd_pos_3).toBeLessThan(18);
        const at60 = boy.bb_u[60]!;
        expect(at60.median).toBeCloseTo(18.34, 2);
        expect(lmsValueAtZ(-2, lookupWeightForAgeLms('F', 6)!)).toBeCloseTo(
            5.73,
            1,
        );
    });

    test('classifies Permenkes 2/2020 thresholds and adult BMI accurately', () => {
        expect(classifyBbU(-2.5)).toBe('Berat badan kurang');
        expect(classifyPbTbU(-2.1)).toBe('Pendek');
        expect(classifyBbPbTb(2.4)).toBe('Gizi lebih');
        const adult = assessChildGrowth({
            sex: 'F',
            ageMonths: 300,
            weightKg: 70,
            heightCm: 165,
        });
        expect(adult.bb_u.z_score).toBeNull();
        expect(adult.adult_bmi).toEqual({ bmi: 25.71, status: 'Gemuk' });
    });
});
