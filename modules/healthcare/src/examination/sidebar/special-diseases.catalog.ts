export const specialDiseaseSeverities = ['high', 'medium', 'watch'] as const;
export type SpecialDiseaseSeverity = (typeof specialDiseaseSeverities)[number];

export type SpecialDiseaseColor = '#dc2626' | '#d97706' | '#16a34a';

export type SpecialDiseaseClassification = {
    severity: SpecialDiseaseSeverity;
    color: SpecialDiseaseColor;
    group: string;
    label: string;
    matched_by: 'icd10' | 'chronic_flag';
};

type SpecialDiseaseRule = {
    letter: string;
    from: number;
    to: number;
    severity: SpecialDiseaseSeverity;
    group: string;
};

const severityColor: Record<SpecialDiseaseSeverity, SpecialDiseaseColor> = {
    high: '#dc2626',
    medium: '#d97706',
    watch: '#16a34a',
};

const severityRank: Record<SpecialDiseaseSeverity, number> = {
    high: 3,
    medium: 2,
    watch: 1,
};

// Katalog klinis kode ICD-10 penyakit khusus untuk panel kiri pemeriksaan, terurut dari risiko tertinggi ke pemantauan.
const specialDiseaseRules: readonly SpecialDiseaseRule[] = [
    { letter: 'A', from: 15, to: 19, severity: 'high', group: 'TB' },
    { letter: 'B', from: 20, to: 24, severity: 'high', group: 'HIV/AIDS' },
    { letter: 'C', from: 0, to: 97, severity: 'high', group: 'Keganasan' },
    {
        letter: 'I',
        from: 20,
        to: 25,
        severity: 'high',
        group: 'Jantung Iskemik',
    },
    { letter: 'I', from: 50, to: 50, severity: 'high', group: 'Gagal Jantung' },
    { letter: 'I', from: 60, to: 69, severity: 'high', group: 'Stroke' },
    { letter: 'N', from: 18, to: 18, severity: 'high', group: 'CKD' },
    {
        letter: 'O',
        from: 14,
        to: 15,
        severity: 'high',
        group: 'Preeklamsia/Eklamsia',
    },

    {
        letter: 'E',
        from: 10,
        to: 14,
        severity: 'medium',
        group: 'Diabetes Mellitus',
    },
    { letter: 'I', from: 10, to: 15, severity: 'medium', group: 'Hipertensi' },
    { letter: 'J', from: 44, to: 44, severity: 'medium', group: 'PPOK' },
    { letter: 'J', from: 45, to: 45, severity: 'medium', group: 'Asma' },
    {
        letter: 'B',
        from: 18,
        to: 18,
        severity: 'medium',
        group: 'Hepatitis Kronis',
    },
    { letter: 'G', from: 40, to: 40, severity: 'medium', group: 'Epilepsi' },
    { letter: 'D', from: 56, to: 56, severity: 'medium', group: 'Talasemia' },
    { letter: 'F', from: 20, to: 20, severity: 'medium', group: 'Skizofrenia' },

    { letter: 'A', from: 90, to: 91, severity: 'watch', group: 'DBD' },
    { letter: 'E', from: 78, to: 78, severity: 'watch', group: 'Dislipidemia' },
    {
        letter: 'E',
        from: 3,
        to: 3,
        severity: 'watch',
        group: 'Gangguan Tiroid',
    },
    {
        letter: 'E',
        from: 5,
        to: 5,
        severity: 'watch',
        group: 'Gangguan Tiroid',
    },
    { letter: 'M', from: 10, to: 10, severity: 'watch', group: 'Gout' },
    { letter: 'N', from: 20, to: 20, severity: 'watch', group: 'Urolitiasis' },
];

export function specialDiseaseSeverityRank(
    severity: SpecialDiseaseSeverity,
): number {
    return severityRank[severity];
}

export function classifySpecialDisease(
    icd10Code: string | null | undefined,
    icd10Name: string | null | undefined,
    isChronicMarked: boolean,
): SpecialDiseaseClassification | null {
    const code = (icd10Code ?? '').trim().toUpperCase();
    const label = (icd10Name ?? '').trim();
    const match = /^([A-Z])(\d{2})/.exec(code);
    if (match) {
        const letter = match[1] ?? '';
        const number = Number(match[2]);
        const rule = specialDiseaseRules.find(
            (candidate) =>
                candidate.letter === letter &&
                number >= candidate.from &&
                number <= candidate.to,
        );
        if (rule) {
            return {
                severity: rule.severity,
                color: severityColor[rule.severity],
                group: rule.group,
                label: label || rule.group,
                matched_by: 'icd10',
            };
        }
    }
    if (isChronicMarked) {
        return {
            severity: 'watch',
            color: severityColor.watch,
            group: 'Penyakit Kronis',
            label: label || 'Penyakit Kronis',
            matched_by: 'chronic_flag',
        };
    }
    return null;
}
