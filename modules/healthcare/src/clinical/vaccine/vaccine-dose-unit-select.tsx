import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import type { ReactNode, RefObject } from 'react';
import {
    InlineOptionLookup,
    type InlineOption,
} from './inline-option-lookup.tsx';
import {
    normalizeVaccineDoseUnit,
    type VaccineDoseUnit,
} from './vaccine-dose-unit.ts';

function doseUnitItems(t: TranslateFn): InlineOption<VaccineDoseUnit>[] {
    return [
        {
            value: 'mL',
            code: 'mL',
            label: `mL · ${t('Mililiter')}`,
            detail: t('Mililiter'),
        },
        {
            value: '[drp]',
            code: '[drp]',
            label: `[drp] · ${t('Tetes')}`,
            detail: t('Tetes'),
        },
        {
            value: '{dose}',
            code: '{dose}',
            label: `{dose} · ${t('Dosis')}`,
            detail: t('Dosis'),
        },
        {
            value: 'mg',
            code: 'mg',
            label: `mg · ${t('Miligram')}`,
            detail: t('Miligram'),
        },
        {
            value: 'ug',
            code: 'ug',
            label: `ug · ${t('Mikrogram')}`,
            detail: t('Mikrogram'),
        },
        {
            value: '[IU]',
            code: '[IU]',
            label: `[IU] · ${t('Unit Internasional')}`,
            detail: t('Unit Internasional'),
        },
        {
            value: 'g',
            code: 'g',
            label: `g · ${t('Gram')}`,
            detail: t('Gram'),
        },
        {
            value: 'L',
            code: 'L',
            label: `L · ${t('Liter')}`,
            detail: t('Liter'),
        },
    ];
}

/** Pemilih satuan dosis vaksin berbasis kode standar UCUM SATUSEHAT dengan pencarian inline. */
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
        <InlineOptionLookup
            label={label}
            editable={editable}
            portalContainer={portalContainer}
            items={doseUnitItems(t)}
            value={normalizeVaccineDoseUnit(value) ?? 'mL'}
            onChange={(selected) => {
                const normalized = normalizeVaccineDoseUnit(selected);
                if (normalized) onChange(normalized);
            }}
            codeHeader={t('UCUM')}
            labelHeader={t('Satuan')}
            emptyMessage={t('Satuan UCUM tidak ditemukan.')}
        />
    );
}
