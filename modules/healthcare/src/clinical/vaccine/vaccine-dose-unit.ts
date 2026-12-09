export const vaccineDoseUnits = [
    'mL',
    '[drp]',
    '{dose}',
    'mg',
    'ug',
    '[IU]',
    'g',
    'L',
] as const;
export type VaccineDoseUnit = (typeof vaccineDoseUnits)[number];

const vaccineDoseUnitAliases: Record<string, VaccineDoseUnit> = {
    ml: 'mL',
    tetes: '[drp]',
    '{tetes}': '[drp]',
    drop: '[drp]',
    '[drp]': '[drp]',
    dosis: '{dose}',
    '{dosis}': '{dose}',
    dose: '{dose}',
    '{dose}': '{dose}',
    mg: 'mg',
    ug: 'ug',
    mcg: 'ug',
    iu: '[IU]',
    '[iu]': '[IU]',
    g: 'g',
    l: 'L',
};

export function normalizeVaccineDoseUnit(
    value: string | null | undefined,
): VaccineDoseUnit | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;
    return vaccineDoseUnitAliases[trimmed.toLowerCase()] ?? null;
}
