import type { VisitLabSummaryOrder } from '../../laboratory/order/lab-order.statuses.ts';

export type KsprGroup = 'I' | 'II' | 'III';

export type KsprFactor = {
    id: string;
    group: KsprGroup;
    label: string;
    score: 4 | 8;
};

export const ksprInitialScore = 2;

export const ksprFactors: readonly KsprFactor[] = [
    {
        id: 'primi_muda',
        group: 'I',
        label: 'Terlalu muda, hamil pertama ≤ 16 tahun',
        score: 4,
    },
    {
        id: 'terlambat_hamil',
        group: 'I',
        label: 'Terlalu lambat hamil I, kawin ≥ 4 tahun',
        score: 4,
    },
    {
        id: 'primi_tua',
        group: 'I',
        label: 'Terlalu tua, hamil pertama ≥ 35 tahun',
        score: 4,
    },
    {
        id: 'terlalu_cepat',
        group: 'I',
        label: 'Terlalu cepat hamil lagi (< 2 tahun)',
        score: 4,
    },
    {
        id: 'terlalu_lama',
        group: 'I',
        label: 'Terlalu lama hamil lagi (≥ 10 tahun)',
        score: 4,
    },
    {
        id: 'terlalu_banyak',
        group: 'I',
        label: 'Terlalu banyak anak (4 atau lebih)',
        score: 4,
    },
    {
        id: 'terlalu_tua',
        group: 'I',
        label: 'Terlalu tua, umur ≥ 35 tahun',
        score: 4,
    },
    {
        id: 'terlalu_pendek',
        group: 'I',
        label: 'Terlalu pendek, tinggi badan ≤ 145 cm',
        score: 4,
    },
    {
        id: 'gagal_kehamilan',
        group: 'I',
        label: 'Pernah gagal kehamilan (abortus / lahir mati)',
        score: 4,
    },
    {
        id: 'persalinan_tindakan',
        group: 'I',
        label: 'Pernah melahirkan dengan tarikan tang/vakum, uri dirogoh, atau infus/transfusi',
        score: 4,
    },
    {
        id: 'bekas_sesar',
        group: 'I',
        label: 'Pernah operasi sesar',
        score: 8,
    },
    {
        id: 'penyakit_ibu',
        group: 'II',
        label: 'Penyakit pada ibu hamil (anemia, malaria, TBC paru, jantung, DM, IMS)',
        score: 4,
    },
    {
        id: 'preeklamsia_ringan',
        group: 'II',
        label: 'Bengkak pada muka/tungkai dan tekanan darah tinggi (pre-eklamsia ringan)',
        score: 4,
    },
    {
        id: 'hamil_kembar',
        group: 'II',
        label: 'Hamil kembar (2 atau lebih)',
        score: 4,
    },
    {
        id: 'hidramnion',
        group: 'II',
        label: 'Hamil kembar air (hidramnion)',
        score: 4,
    },
    {
        id: 'bayi_mati_kandungan',
        group: 'II',
        label: 'Bayi mati dalam kandungan',
        score: 4,
    },
    {
        id: 'kehamilan_lebih_bulan',
        group: 'II',
        label: 'Kehamilan lebih bulan (serotinus ≥ 42 minggu)',
        score: 4,
    },
    {
        id: 'letak_sungsang',
        group: 'II',
        label: 'Letak sungsang',
        score: 8,
    },
    {
        id: 'letak_lintang',
        group: 'II',
        label: 'Letak lintang',
        score: 8,
    },
    {
        id: 'perdarahan_hamil',
        group: 'III',
        label: 'Perdarahan dalam kehamilan ini',
        score: 8,
    },
    {
        id: 'preeklamsia_berat',
        group: 'III',
        label: 'Pre-eklamsia berat / kejang-kejang (eklamsia)',
        score: 8,
    },
] as const;

const ksprFactorById = new Map<string, KsprFactor>(
    ksprFactors.map((factor) => [factor.id, factor]),
);

export type KsprCategory =
    | 'Kehamilan Risiko Rendah (KRR)'
    | 'Kehamilan Risiko Tinggi (KRT)'
    | 'Kehamilan Risiko Sangat Tinggi (KRST)';

export type KsprResult = {
    score: number;
    category: KsprCategory;
    color: '#16a34a' | '#eab308' | '#dc2626';
    validCodes: string[];
};

export function computeKspr(factorCodes: readonly string[]): KsprResult {
    const validCodes: string[] = [];
    const seen = new Set<string>();
    let score = ksprInitialScore;

    for (const rawCode of factorCodes) {
        const code = rawCode.trim();
        if (!code || seen.has(code)) continue;
        const factor = ksprFactorById.get(code);
        if (!factor) continue;
        seen.add(code);
        validCodes.push(code);
        score += factor.score;
    }

    if (score <= 2) {
        return {
            score,
            category: 'Kehamilan Risiko Rendah (KRR)',
            color: '#16a34a',
            validCodes,
        };
    }
    if (score <= 10) {
        return {
            score,
            category: 'Kehamilan Risiko Tinggi (KRT)',
            color: '#eab308',
            validCodes,
        };
    }
    return {
        score,
        category: 'Kehamilan Risiko Sangat Tinggi (KRST)',
        color: '#dc2626',
        validCodes,
    };
}

function parseIsoDateUtcMs(isoDate: string): number | null {
    const trimmed = isoDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const parsed = new Date(`${trimmed}T00:00:00Z`);
    if (
        Number.isNaN(parsed.valueOf()) ||
        parsed.toISOString().slice(0, 10) !== trimmed
    ) {
        return null;
    }
    return parsed.valueOf();
}

const msPerDay = 86_400_000;

export function computeHplNaegele(hphtIso: string): string | null {
    const hphtMs = parseIsoDateUtcMs(hphtIso);
    if (hphtMs === null) return null;
    return new Date(hphtMs + 280 * msPerDay).toISOString().slice(0, 10);
}

export type GestationalAge = {
    weeks: number;
    days: number;
    trimester: 1 | 2 | 3;
};

export function computeGestationalAge(
    hphtIso: string,
    visitDateIso: string,
): GestationalAge | null {
    const hphtMs = parseIsoDateUtcMs(hphtIso);
    const visitMs = parseIsoDateUtcMs(visitDateIso);
    if (hphtMs === null || visitMs === null) return null;
    const totalDays = Math.floor((visitMs - hphtMs) / msPerDay);
    if (totalDays < 0) return null;
    const weeks = Math.floor(totalDays / 7);
    const days = totalDays % 7;
    const trimester: 1 | 2 | 3 = weeks <= 12 ? 1 : weeks <= 27 ? 2 : 3;
    return { weeks, days, trimester };
}

export type BmiCategory = 'Kurus' | 'Normal' | 'Gemuk' | 'Obesitas';

export type PrePregnancyBmiResult = {
    bmi: number;
    category: BmiCategory;
    targetGainMinKg: number;
    targetGainMaxKg: number;
};

export function computePrePregnancyBmi(
    weightKg: number,
    heightCm: number,
): PrePregnancyBmiResult | null {
    if (
        !Number.isFinite(weightKg) ||
        !Number.isFinite(heightCm) ||
        weightKg <= 0 ||
        heightCm <= 0
    ) {
        return null;
    }
    const heightM = heightCm / 100;
    const bmi = Math.round((weightKg / (heightM * heightM)) * 100) / 100;
    if (bmi < 18.5) {
        return {
            bmi,
            category: 'Kurus',
            targetGainMinKg: 12.5,
            targetGainMaxKg: 18,
        };
    }
    if (bmi < 25) {
        return {
            bmi,
            category: 'Normal',
            targetGainMinKg: 11.5,
            targetGainMaxKg: 16,
        };
    }
    if (bmi < 30) {
        return {
            bmi,
            category: 'Gemuk',
            targetGainMinKg: 7,
            targetGainMaxKg: 11.5,
        };
    }
    return {
        bmi,
        category: 'Obesitas',
        targetGainMinKg: 5,
        targetGainMaxKg: 9,
    };
}

export const peModerateFactors = [
    {
        id: 'primigravida',
        label: 'Multipara dengan kehamilan oleh pasangan baru / Primigravida',
    },
    { id: 'usia_35', label: 'Usia ibu ≥ 35 tahun' },
    { id: 'jarak_10_tahun', label: 'Jarak kehamilan > 10 tahun' },
    {
        id: 'riwayat_pe_keluarga',
        label: 'Riwayat pre-eklamsia pada ibu/saudara perempuan',
    },
    { id: 'obesitas_imt_30', label: 'Obesitas sebelum hamil (IMT > 30 kg/m²)' },
    {
        id: 'multipara_riwayat_bblr',
        label: 'Multipara dengan riwayat bayi lahir kecil/prematur',
    },
] as const;

export const peHighFactors = [
    {
        id: 'riwayat_pe_sebelumnya',
        label: 'Riwayat pre-eklamsia pada kehamilan sebelumnya',
    },
    { id: 'kehamilan_kembar', label: 'Kehamilan multipel / kembar' },
    { id: 'hipertensi_kronis', label: 'Hipertensi kronis' },
    { id: 'diabetes_melitus', label: 'Diabetes melitus (tipe 1 atau 2)' },
    { id: 'penyakit_ginjal', label: 'Penyakit ginjal kronis' },
    {
        id: 'penyakit_autoimun',
        label: 'Penyakit autoimun (SLE / sindrom antifosfolipid)',
    },
    { id: 'map_90', label: 'MAP ≥ 90 mmHg / Roll-over test positif' },
    { id: 'proteinuria', label: 'Proteinuria ≥ +1' },
] as const;

export type PreeclampsiaRisk = 'Normal' | 'Risiko Sedang' | 'Risiko Tinggi';

function uniqueNonEmpty(items: readonly string[]): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const item of items) {
        const trimmed = item.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        result.push(trimmed);
    }
    return result;
}

export function computePreeclampsiaScreening(
    moderateFactors: readonly string[],
    highFactors: readonly string[],
): PreeclampsiaRisk {
    const moderate = uniqueNonEmpty(moderateFactors);
    const high = uniqueNonEmpty(highFactors);
    if (high.length >= 1 || moderate.length >= 2) {
        return 'Risiko Tinggi';
    }
    if (moderate.length === 1) {
        return 'Risiko Sedang';
    }
    return 'Normal';
}

export type KunjunganKf = 'KF1' | 'KF2' | 'KF3' | 'KF4';

export function suggestKunjunganKf(daysSinceDelivery: number): KunjunganKf {
    if (daysSinceDelivery <= 2) return 'KF1';
    if (daysSinceDelivery <= 7) return 'KF2';
    if (daysSinceDelivery <= 28) return 'KF3';
    return 'KF4';
}

export type AncLabField =
    | 'lab_hb'
    | 'lab_golongan_darah'
    | 'lab_rhesus'
    | 'lab_proteinuria'
    | 'lab_glukosa_sewaktu'
    | 'lab_glukosa_puasa'
    | 'lab_glukosa_2jpp'
    | 'lab_hbsag'
    | 'lab_sifilis'
    | 'lab_hiv'
    | 'lab_tb'
    | 'lab_malaria';

export type SyncedAncLabItem = {
    order_id: string;
    order_number: string;
    item_id: string;
    result_id: string;
    code: string | null;
    name: string;
    value: string | null;
    numeric_value: number | null;
    unit: string | null;
    reference_text: string | null;
    interpretation: 'normal' | 'tidak_normal' | 'kritis' | null;
    measured_at: string | null;
    mapped_field: AncLabField | null;
};

export type MappedAncLabSummary = {
    lab_hb: number | null;
    lab_anemia: string | null;
    lab_golongan_darah: string | null;
    lab_rhesus: string | null;
    lab_proteinuria: string | null;
    lab_glukosa_sewaktu: number | null;
    lab_glukosa_puasa: number | null;
    lab_glukosa_2jpp: number | null;
    lab_hbsag: string | null;
    lab_sifilis: string | null;
    lab_hiv: string | null;
    lab_tb: string | null;
    lab_malaria: string | null;
    lab_items: SyncedAncLabItem[];
};

function parseNumericResult(
    numericValue: number | null,
    textValue: string | null,
): number | null {
    if (numericValue !== null && Number.isFinite(numericValue)) {
        return numericValue;
    }
    if (!textValue) return null;
    const normalized = textValue.trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
}

function formatTextResult(
    textValue: string | null,
    numericValue: number | null,
): string | null {
    const trimmed = textValue?.trim() ?? '';
    if (trimmed !== '') return trimmed;
    if (numericValue !== null && Number.isFinite(numericValue)) {
        return String(numericValue);
    }
    return null;
}

function classifyAncLabField(
    code: string | null,
    name: string,
    itemName: string,
): AncLabField | null {
    const loinc = code?.trim() ?? '';
    const lowerName = `${name} ${itemName}`.toLowerCase();

    if (
        loinc === '718-7' ||
        (/\b(hemoglobin|haemoglobin|hb)\b/.test(lowerName) &&
            !lowerName.includes('hbsag') &&
            !lowerName.includes('hba1c'))
    ) {
        return 'lab_hb';
    }
    if (
        loinc === '882-1' ||
        lowerName.includes('golongan darah') ||
        /\babo\b/.test(lowerName)
    ) {
        return 'lab_golongan_darah';
    }
    if (loinc === '10331-7' || lowerName.includes('rhesus')) {
        return 'lab_rhesus';
    }
    if (
        loinc === '5804-0' ||
        loinc === '2888-6' ||
        lowerName.includes('protein urin') ||
        lowerName.includes('proteinuria') ||
        lowerName.includes('protein urine')
    ) {
        return 'lab_proteinuria';
    }
    if (
        loinc === '2345-7' ||
        lowerName.includes('glukosa sewaktu') ||
        lowerName.includes('gula darah sewaktu') ||
        /\bgds\b/.test(lowerName)
    ) {
        return 'lab_glukosa_sewaktu';
    }
    if (
        loinc === '1558-6' ||
        lowerName.includes('gula puasa') ||
        lowerName.includes('glukosa puasa') ||
        lowerName.includes('gula darah puasa') ||
        /\bgdp\b/.test(lowerName)
    ) {
        return 'lab_glukosa_puasa';
    }
    if (
        loinc === '1521-4' ||
        lowerName.includes('2jpp') ||
        lowerName.includes('2 jam pp') ||
        lowerName.includes('2 jam post prandial')
    ) {
        return 'lab_glukosa_2jpp';
    }
    if (loinc === '5196-1' || lowerName.includes('hbsag')) {
        return 'lab_hbsag';
    }
    if (
        loinc === '22587-0' ||
        lowerName.includes('sifilis') ||
        lowerName.includes('syphilis') ||
        lowerName.includes('vdrl') ||
        lowerName.includes('tpha')
    ) {
        return 'lab_sifilis';
    }
    if (
        loinc === '75622-1' ||
        loinc === '5221-7' ||
        /\bhiv\b/.test(lowerName)
    ) {
        return 'lab_hiv';
    }
    if (
        /\b(tb|tbc|bta|tcm)\b/.test(lowerName) ||
        lowerName.includes('tuberkulosis')
    ) {
        return 'lab_tb';
    }
    if (lowerName.includes('malaria')) {
        return 'lab_malaria';
    }
    return null;
}

export function mapLabSummariesToAnc(
    orders: readonly VisitLabSummaryOrder[],
): MappedAncLabSummary {
    const summary: MappedAncLabSummary = {
        lab_hb: null,
        lab_anemia: null,
        lab_golongan_darah: null,
        lab_rhesus: null,
        lab_proteinuria: null,
        lab_glukosa_sewaktu: null,
        lab_glukosa_puasa: null,
        lab_glukosa_2jpp: null,
        lab_hbsag: null,
        lab_sifilis: null,
        lab_hiv: null,
        lab_tb: null,
        lab_malaria: null,
        lab_items: [],
    };

    for (const order of orders) {
        if (order.status === 'batal') continue;
        for (const item of order.items) {
            if (item.cancelled) continue;
            for (const result of item.results) {
                const textVal = formatTextResult(
                    result.value,
                    result.numeric_value,
                );
                const numVal = parseNumericResult(
                    result.numeric_value,
                    result.value,
                );
                if (textVal === null && numVal === null) continue;

                const mappedField = classifyAncLabField(
                    result.code ?? item.code,
                    result.name,
                    item.name,
                );

                summary.lab_items.push({
                    order_id: order.id,
                    order_number: order.number,
                    item_id: item.id,
                    result_id: result.id,
                    code: result.code ?? item.code,
                    name: result.name,
                    value: textVal,
                    numeric_value: numVal,
                    unit: result.unit,
                    reference_text: result.reference_text,
                    interpretation: result.interpretation,
                    measured_at: result.measured_at,
                    mapped_field: mappedField,
                });

                if (!mappedField) continue;

                switch (mappedField) {
                    case 'lab_hb':
                        if (summary.lab_hb === null && numVal !== null) {
                            summary.lab_hb = numVal;
                            summary.lab_anemia =
                                numVal < 11.0 ? 'Anemia' : 'Tidak Anemia';
                        }
                        break;
                    case 'lab_golongan_darah':
                        if (
                            summary.lab_golongan_darah === null &&
                            textVal !== null
                        ) {
                            summary.lab_golongan_darah = textVal;
                        }
                        break;
                    case 'lab_rhesus':
                        if (summary.lab_rhesus === null && textVal !== null) {
                            summary.lab_rhesus = textVal;
                        }
                        break;
                    case 'lab_proteinuria':
                        if (
                            summary.lab_proteinuria === null &&
                            textVal !== null
                        ) {
                            summary.lab_proteinuria = textVal;
                        }
                        break;
                    case 'lab_glukosa_sewaktu':
                        if (
                            summary.lab_glukosa_sewaktu === null &&
                            numVal !== null
                        ) {
                            summary.lab_glukosa_sewaktu = numVal;
                        }
                        break;
                    case 'lab_glukosa_puasa':
                        if (
                            summary.lab_glukosa_puasa === null &&
                            numVal !== null
                        ) {
                            summary.lab_glukosa_puasa = numVal;
                        }
                        break;
                    case 'lab_glukosa_2jpp':
                        if (
                            summary.lab_glukosa_2jpp === null &&
                            numVal !== null
                        ) {
                            summary.lab_glukosa_2jpp = numVal;
                        }
                        break;
                    case 'lab_hbsag':
                        if (summary.lab_hbsag === null && textVal !== null) {
                            summary.lab_hbsag = textVal;
                        }
                        break;
                    case 'lab_sifilis':
                        if (summary.lab_sifilis === null && textVal !== null) {
                            summary.lab_sifilis = textVal;
                        }
                        break;
                    case 'lab_hiv':
                        if (summary.lab_hiv === null && textVal !== null) {
                            summary.lab_hiv = textVal;
                        }
                        break;
                    case 'lab_tb':
                        if (summary.lab_tb === null && textVal !== null) {
                            summary.lab_tb = textVal;
                        }
                        break;
                    case 'lab_malaria':
                        if (summary.lab_malaria === null && textVal !== null) {
                            summary.lab_malaria = textVal;
                        }
                        break;
                    default: {
                        const exhaustive: never = mappedField;
                        throw new Error(
                            `Unknown lab field ${String(exhaustive)}`,
                        );
                    }
                }
            }
        }
    }

    return summary;
}
