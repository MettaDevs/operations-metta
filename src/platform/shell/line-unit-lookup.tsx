import type { DataTableColumn } from '@operations-metta/ui/data-table';
import { displayNumber } from '@operations-metta/ui/display-number';
import { useI18n } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import type { ComponentProps, ReactNode } from 'react';

export type LineUnit = {
    id: string;
    code: string;
    name?: string;
    quantity_per_unit: string;
};

export function LineUnitLookup<Unit extends LineUnit>({
    units,
    value,
    onPick,
    required = false,
    portalContainer,
}: {
    units: Unit[];
    value: string | null;
    onPick: (unit: Unit) => void;
    required?: boolean;
    portalContainer?: ComponentProps<typeof InlineLookup>['portalContainer'];
}): ReactNode {
    const { t, formatRegion } = useI18n();
    const columns: DataTableColumn<Unit>[] = [
        { id: 'code', header: t('Kode'), width: 90, cell: (unit) => unit.code },
        {
            id: 'name',
            header: t('Nama'),
            width: 160,
            cell: (unit) => unit.name ?? '',
        },
        {
            id: 'quantity_per_unit',
            header: t('Isi'),
            width: 80,
            align: 'right',
            cell: (unit) => displayNumber(unit.quantity_per_unit, formatRegion),
        },
    ];
    return (
        <InlineLookup<Unit>
            label={t('Satuan')}
            required={required}
            items={units}
            value={units.find((unit) => unit.id === value) ?? null}
            onValueChange={onPick}
            getItemValue={(unit) => unit.id}
            getItemLabel={(unit) =>
                t('{code} · isi {qty}', {
                    code: unit.code,
                    qty: displayNumber(unit.quantity_per_unit, formatRegion),
                })
            }
            getSearchText={(unit) => `${unit.code} ${unit.name ?? ''}`}
            placeholder={t('Cari satuan…')}
            emptyMessage={t('Satuan tidak ditemukan.')}
            columns={columns}
            portalContainer={portalContainer}
        />
    );
}
