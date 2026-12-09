import {
    WHO_BB_PB,
    WHO_BB_TB,
    WHO_BB_U,
    WHO_IMT_U,
    WHO_PB_U,
    WHO_TB_U,
    type GrowthSex,
    type LmsTuple,
} from './growth-standards.data.ts';

export type { GrowthSex, LmsTuple };

export type AgeAtDate = {
    months: number;
    remainingDays: number;
    totalDecimalMonths: number;
};

export type KmsGrowthStatus = 'N' | 'T' | 'B' | 'O';

export type IndicatorResult = {
    z_score: number | null;
    status: string | null;
};

export type ChildGrowthAssessment = {
    adjusted_height_cm: number | null;
    bmi: number | null;
    bb_u: IndicatorResult;
    pb_tb_u: IndicatorResult;
    bb_pb_tb: IndicatorResult;
    imt_u: IndicatorResult;
    adult_bmi: { bmi: number; status: string } | null;
};

export type KmsCurvePoint = {
    x: number;
    sd_neg_3: number;
    sd_neg_2: number;
    sd_neg_1: number;
    median: number;
    sd_pos_1: number;
    sd_pos_2: number;
    sd_pos_3: number;
};

export type KmsReferenceCurves = {
    sex: GrowthSex;
    bb_u: KmsCurvePoint[];
    pb_tb_u: KmsCurvePoint[];
    imt_u: KmsCurvePoint[];
    bb_pb: KmsCurvePoint[];
    bb_tb: KmsCurvePoint[];
};

const MS_PER_DAY = 86_400_000;
const WHO_DAYS_PER_MONTH = 30.4375;
const L_EPSILON = 1e-6;

export function toGrowthSex(
    gender: string | null | undefined,
): GrowthSex | null {
    if (!gender) return null;
    const normalized = gender.trim().toLowerCase();
    if (normalized === 'm' || normalized === 'male' || normalized === 'l')
        return 'M';
    if (normalized === 'f' || normalized === 'female' || normalized === 'p')
        return 'F';
    return null;
}

function toUtcDateParts(input: string | Date): {
    year: number;
    month: number;
    day: number;
    utcMs: number;
} {
    if (input instanceof Date) {
        const year = input.getUTCFullYear();
        const month = input.getUTCMonth() + 1;
        const day = input.getUTCDate();
        return {
            year,
            month,
            day,
            utcMs: Date.UTC(year, month - 1, day),
        };
    }
    const iso = input.trim().slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) {
        const parsed = new Date(input);
        if (Number.isNaN(parsed.valueOf()))
            throw new Error(`Invalid date: ${input}`);
        const year = parsed.getUTCFullYear();
        const month = parsed.getUTCMonth() + 1;
        const day = parsed.getUTCDate();
        return {
            year,
            month,
            day,
            utcMs: Date.UTC(year, month - 1, day),
        };
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    return {
        year,
        month,
        day,
        utcMs: Date.UTC(year, month - 1, day),
    };
}

function daysInUtcMonth(year: number, monthIndexZero: number): number {
    return new Date(Date.UTC(year, monthIndexZero + 1, 0)).getUTCDate();
}

export function ageAtDate(
    birthDate: string | Date,
    visitDate: string | Date,
): AgeAtDate {
    const birth = toUtcDateParts(birthDate);
    const visit = toUtcDateParts(visitDate);
    if (visit.utcMs <= birth.utcMs) {
        return { months: 0, remainingDays: 0, totalDecimalMonths: 0 };
    }
    let months = (visit.year - birth.year) * 12 + (visit.month - birth.month);
    if (visit.day < birth.day) months -= 1;
    if (months < 0) months = 0;

    const totalMonthsFromEpoch = birth.year * 12 + (birth.month - 1) + months;
    const anchorYear = Math.floor(totalMonthsFromEpoch / 12);
    const anchorMonthZero = totalMonthsFromEpoch % 12;
    const anchorDay = Math.min(
        birth.day,
        daysInUtcMonth(anchorYear, anchorMonthZero),
    );
    const anchorUtcMs = Date.UTC(anchorYear, anchorMonthZero, anchorDay);
    const remainingDays = Math.max(
        0,
        Math.round((visit.utcMs - anchorUtcMs) / MS_PER_DAY),
    );
    const diffDays = Math.max(
        0,
        Math.round((visit.utcMs - birth.utcMs) / MS_PER_DAY),
    );
    return {
        months,
        remainingDays,
        totalDecimalMonths: Number((diffDays / WHO_DAYS_PER_MONTH).toFixed(4)),
    };
}

export function lmsValueAtZ(z: number, [l, m, s]: LmsTuple): number {
    if (Math.abs(l) < L_EPSILON) {
        return m * Math.exp(s * z);
    }
    return m * Math.pow(1 + l * s * z, 1 / l);
}

export function lmsZScore(value: number, [l, m, s]: LmsTuple): number {
    const raw =
        Math.abs(l) < L_EPSILON
            ? Math.log(value / m) / s
            : (Math.pow(value / m, l) - 1) / (l * s);
    if (raw > 3) {
        const sd3Pos = lmsValueAtZ(3, [l, m, s]);
        const sd2Pos = lmsValueAtZ(2, [l, m, s]);
        return 3 + (value - sd3Pos) / (sd3Pos - sd2Pos);
    }
    if (raw < -3) {
        const sd3Neg = lmsValueAtZ(-3, [l, m, s]);
        const sd2Neg = lmsValueAtZ(-2, [l, m, s]);
        return -3 + (value - sd3Neg) / (sd2Neg - sd3Neg);
    }
    return raw;
}

export function interpolateLms(
    rows: readonly LmsTuple[],
    index: number,
): LmsTuple {
    const clamped = Math.max(0, Math.min(rows.length - 1, index));
    const lo = Math.floor(clamped);
    const hi = Math.ceil(clamped);
    const a = rows[lo];
    const b = rows[hi] ?? a;
    if (!a || !b) throw new Error('LMS table is empty.');
    if (lo === hi) return a;
    const t = clamped - lo;
    return [
        a[0] + t * (b[0] - a[0]),
        a[1] + t * (b[1] - a[1]),
        a[2] + t * (b[2] - a[2]),
    ];
}

export function lookupWeightForAgeLms(
    sex: GrowthSex,
    months: number,
): LmsTuple | null {
    if (months < 0 || months > 60) return null;
    return interpolateLms(WHO_BB_U[sex], months);
}

export function lookupHeightForAgeLms(
    sex: GrowthSex,
    months: number,
): LmsTuple | null {
    if (months < 0 || months > 60) return null;
    if (months < 24) {
        return interpolateLms(WHO_PB_U[sex], months);
    }
    return interpolateLms(WHO_TB_U[sex], months - 24);
}

export function lookupBmiForAgeLms(
    sex: GrowthSex,
    months: number,
): LmsTuple | null {
    if (months < 0 || months > 60) return null;
    return interpolateLms(WHO_IMT_U[sex], months);
}

export function lookupWeightForHeightLms(
    sex: GrowthSex,
    months: number | null,
    adjustedHeightCm: number,
): LmsTuple | null {
    const useLength = months !== null ? months < 24 : adjustedHeightCm < 87;
    if (useLength) {
        if (adjustedHeightCm < 45 || adjustedHeightCm > 110) return null;
        return interpolateLms(WHO_BB_PB[sex], (adjustedHeightCm - 45) / 0.5);
    }
    if (adjustedHeightCm < 65 || adjustedHeightCm > 120) return null;
    return interpolateLms(WHO_BB_TB[sex], (adjustedHeightCm - 65) / 0.5);
}

export function adjustHeightByMethod(
    heightCm: number,
    ageMonths: number,
    heightMethod?: string | null,
): number {
    if (!heightMethod) return heightCm;
    const method = heightMethod.trim().toLowerCase();
    const isStanding =
        method === 'berdiri' || method === 'standing' || method === 'tb';
    const isRecumbent =
        method === 'telentang' ||
        method === 'terlentang' ||
        method === 'recumbent' ||
        method === 'supine' ||
        method === 'pb';
    if (ageMonths < 24 && isStanding) {
        return Number((heightCm + 0.7).toFixed(2));
    }
    if (ageMonths >= 24 && isRecumbent) {
        return Number((heightCm - 0.7).toFixed(2));
    }
    return heightCm;
}

export function classifyBbU(z: number): string {
    if (z < -3) return 'Berat badan sangat kurang';
    if (z < -2) return 'Berat badan kurang';
    if (z <= 1) return 'Berat badan normal';
    return 'Risiko berat badan lebih';
}

export function classifyPbTbU(z: number): string {
    if (z < -3) return 'Sangat pendek';
    if (z < -2) return 'Pendek';
    if (z <= 3) return 'Normal';
    return 'Tinggi';
}

export function classifyBbPbTb(z: number): string {
    if (z < -3) return 'Gizi buruk';
    if (z < -2) return 'Gizi kurang';
    if (z <= 1) return 'Gizi baik';
    if (z <= 2) return 'Berisiko gizi lebih';
    if (z <= 3) return 'Gizi lebih';
    return 'Obesitas';
}

export function classifyImtU(z: number): string {
    if (z < -3) return 'Gizi buruk';
    if (z < -2) return 'Gizi kurang';
    if (z <= 1) return 'Gizi baik';
    if (z <= 2) return 'Berisiko gizi lebih';
    if (z <= 3) return 'Gizi lebih';
    return 'Obesitas';
}

export function classifyAdultBmi(bmi: number): string {
    if (bmi < 17.0) return 'Sangat kurus';
    if (bmi < 18.5) return 'Kurus';
    if (bmi <= 25.0) return 'Normal';
    if (bmi <= 27.0) return 'Gemuk';
    return 'Obesitas';
}

function roundedZ(z: number | null): number | null {
    if (z === null) return null;
    const rounded = Math.round(z * 100) / 100;
    return rounded === 0 ? 0 : rounded;
}

export function assessChildGrowth(input: {
    sex: GrowthSex | null;
    ageMonths: number;
    weightKg: number | null;
    heightCm: number | null;
    heightMethod?: string | null;
}): ChildGrowthAssessment {
    const adjustedHeight =
        input.heightCm !== null && input.heightCm > 0
            ? adjustHeightByMethod(
                  input.heightCm,
                  input.ageMonths,
                  input.heightMethod,
              )
            : null;
    const validWeight =
        input.weightKg !== null && input.weightKg > 0 ? input.weightKg : null;
    const bmi =
        validWeight !== null && adjustedHeight !== null && adjustedHeight > 0
            ? Number(
                  (validWeight / Math.pow(adjustedHeight / 100, 2)).toFixed(2),
              )
            : null;

    if (!input.sex || input.ageMonths < 0 || input.ageMonths > 60) {
        return {
            adjusted_height_cm: adjustedHeight,
            bmi,
            bb_u: { z_score: null, status: null },
            pb_tb_u: { z_score: null, status: null },
            bb_pb_tb: { z_score: null, status: null },
            imt_u: { z_score: null, status: null },
            adult_bmi:
                bmi !== null && input.ageMonths > 60
                    ? { bmi, status: classifyAdultBmi(bmi) }
                    : null,
        };
    }

    const bbULms =
        validWeight !== null
            ? lookupWeightForAgeLms(input.sex, input.ageMonths)
            : null;
    const bbUZ =
        bbULms && validWeight !== null
            ? roundedZ(lmsZScore(validWeight, bbULms))
            : null;

    const pbTbULms =
        adjustedHeight !== null
            ? lookupHeightForAgeLms(input.sex, input.ageMonths)
            : null;
    const pbTbUZ =
        pbTbULms && adjustedHeight !== null
            ? roundedZ(lmsZScore(adjustedHeight, pbTbULms))
            : null;

    const bbPbTbLms =
        validWeight !== null && adjustedHeight !== null
            ? lookupWeightForHeightLms(
                  input.sex,
                  input.ageMonths,
                  adjustedHeight,
              )
            : null;
    const bbPbTbZ =
        bbPbTbLms && validWeight !== null
            ? roundedZ(lmsZScore(validWeight, bbPbTbLms))
            : null;

    const imtULms =
        bmi !== null ? lookupBmiForAgeLms(input.sex, input.ageMonths) : null;
    const imtUZ =
        imtULms && bmi !== null ? roundedZ(lmsZScore(bmi, imtULms)) : null;

    return {
        adjusted_height_cm: adjustedHeight,
        bmi,
        bb_u: {
            z_score: bbUZ,
            status: bbUZ !== null ? classifyBbU(bbUZ) : null,
        },
        pb_tb_u: {
            z_score: pbTbUZ,
            status: pbTbUZ !== null ? classifyPbTbU(pbTbUZ) : null,
        },
        bb_pb_tb: {
            z_score: bbPbTbZ,
            status: bbPbTbZ !== null ? classifyBbPbTb(bbPbTbZ) : null,
        },
        imt_u: {
            z_score: imtUZ,
            status: imtUZ !== null ? classifyImtU(imtUZ) : null,
        },
        adult_bmi: null,
    };
}

export function kbmGramsForMonth(month: number): number | null {
    if (!Number.isInteger(month) || month <= 0 || month > 60) return null;
    if (month === 1) return 800;
    if (month === 2) return 900;
    if (month === 3) return 800;
    if (month === 4) return 600;
    if (month === 5) return 500;
    if (month === 6) return 400;
    if (month <= 11) return 300;
    return 200;
}

export function computeKmsPointStatuses<
    T extends { month: number; weight_kg: number | null },
>(
    points: readonly T[],
): (T & {
    kbm_grams: number | null;
    weight_gain_grams: number | null;
    kms_status: KmsGrowthStatus | null;
})[] {
    let previous: { month: number; weight_kg: number } | null = null;
    return points.map((point) => {
        const kbm = kbmGramsForMonth(point.month);
        if (point.weight_kg === null) {
            return {
                ...point,
                kbm_grams: kbm,
                weight_gain_grams: null,
                kms_status: null,
            };
        }
        if (point.month > 60) {
            return {
                ...point,
                kbm_grams: null,
                weight_gain_grams: null,
                kms_status: null,
            };
        }
        if (previous === null) {
            previous = { month: point.month, weight_kg: point.weight_kg };
            return {
                ...point,
                kbm_grams: kbm,
                weight_gain_grams: null,
                kms_status: 'B',
            };
        }
        const gainGrams = Math.round(
            (point.weight_kg - previous.weight_kg) * 1000,
        );
        const monthGap = point.month - previous.month;
        let status: KmsGrowthStatus;
        if (monthGap > 1) {
            status = 'O';
        } else if (kbm !== null) {
            status = gainGrams >= kbm ? 'N' : 'T';
        } else {
            status = gainGrams > 0 ? 'N' : 'T';
        }
        previous = { month: point.month, weight_kg: point.weight_kg };
        return {
            ...point,
            kbm_grams: kbm,
            weight_gain_grams: gainGrams,
            kms_status: status,
        };
    });
}

function curvePoint(x: number, lms: LmsTuple, decimals = 2): KmsCurvePoint {
    const round = (value: number) => Number(value.toFixed(decimals));
    return {
        x,
        sd_neg_3: round(lmsValueAtZ(-3, lms)),
        sd_neg_2: round(lmsValueAtZ(-2, lms)),
        sd_neg_1: round(lmsValueAtZ(-1, lms)),
        median: round(lmsValueAtZ(0, lms)),
        sd_pos_1: round(lmsValueAtZ(1, lms)),
        sd_pos_2: round(lmsValueAtZ(2, lms)),
        sd_pos_3: round(lmsValueAtZ(3, lms)),
    };
}

export function kmsReferenceCurves(sex: GrowthSex): KmsReferenceCurves {
    const bb_u = WHO_BB_U[sex].map((lms, month) => curvePoint(month, lms, 2));
    const pb_tb_u = [
        ...WHO_PB_U[sex]
            .slice(0, 24)
            .map((lms, month) => curvePoint(month, lms, 1)),
        ...WHO_TB_U[sex].map((lms, offset) => curvePoint(24 + offset, lms, 1)),
    ];
    const imt_u = WHO_IMT_U[sex].map((lms, month) => curvePoint(month, lms, 2));
    const bb_pb = WHO_BB_PB[sex].map((lms, index) =>
        curvePoint(45 + index * 0.5, lms, 2),
    );
    const bb_tb = WHO_BB_TB[sex].map((lms, index) =>
        curvePoint(65 + index * 0.5, lms, 2),
    );
    return { sex, bb_u, pb_tb_u, imt_u, bb_pb, bb_tb };
}
