import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { Select } from '@operations-metta/ui/select';
import type { ReactNode, RefObject } from 'react';
import {
    normalizeVaccineDoseUnit,
    type VaccineDoseUnit,
} from './vaccine-dose-unit.ts';

function doseUnitItems(
    t: TranslateFn,
): Array<{ value: VaccineDoseUnit; label: string }> {
    return [
        { value: 'mL', label: `mL · ${t('Mililiter')}` },
        { value: '[drp]', label: `[drp] · ${t('Tetes')}` },
        { value: '{dose}', label: `{dose} · ${t('Dosis')}` },
        { value: 'mg', label: `mg · ${t('Miligram')}` },
        { value: 'ug', label: `ug · ${t('Mikrogram')}` },
        { value: '[IU]', label: `[IU] · ${t('Unit Internasional')}` },
        { value: 'g', label: `g · ${t('Gram')}` },
        { value: 'L', label: `L · ${t('Liter')}` },
    ];
}

/** Pemilih satuan dosis vaksin berbasis kode standar UCUM SATUSEHAT. */
export function VaccineDoseUnitSelect({
    label,
    value,
    editable,
    portalContainer,
    onChange,
}: {
    label: string;
    value: string;
    editable: boolean;
    portalContainer: RefObject<HTMLDivElement | null>;
    onChange: (nextUnit: VaccineDoseUnit) => void;
}): ReactNode {
    const t = useT();
    return (
        <Select
            label={label}
            portalContainer={portalContainer}
            items={doseUnitItems(t)}
            value={normalizeVaccineDoseUnit(value) ?? 'mL'}
            onValueChange={(selected) => {
                if (!editable || !selected) return;
                const normalized = normalizeVaccineDoseUnit(selected);
                if (normalized) onChange(normalized);
            }}
            searchPlaceholder={t('Cari satuan UCUM')}
            emptyMessage={t('Satuan UCUM tidak ditemukan.')}
        />
    );
}
