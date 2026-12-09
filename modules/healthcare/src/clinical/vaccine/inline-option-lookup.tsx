import { useT } from '@operations-metta/ui/i18n';
import {
    InlineLookup,
    type InlineLookupProps,
} from '@operations-metta/ui/inline-lookup';
import type { ReactNode } from 'react';

export type InlineOption<T extends string = string> = {
    value: T;
    label: string;
    code?: string;
    detail?: string;
};

/** Pemilih opsi tunggal berbasis pencarian inline di dalam field, tanpa kolom pencarian terpisah di popup. */
export function InlineOptionLookup<T extends string>({
    label,
    required = false,
    editable = true,
    items,
    value,
    onChange,
    placeholder,
    emptyMessage,
    portalContainer,
    popupClassName,
    codeHeader,
    labelHeader,
}: {
    label: string;
    required?: boolean;
    editable?: boolean;
    items: readonly InlineOption<T>[];
    value: string | null | undefined;
    onChange: (nextValue: T) => void;
    placeholder?: string;
    emptyMessage?: string;
    portalContainer?: InlineLookupProps<InlineOption<T>>['portalContainer'];
    popupClassName?: string;
    codeHeader?: string;
    labelHeader?: string;
}): ReactNode {
    const t = useT();
    const hasCodes = items.some((item) => Boolean(item.code));
    const selected = items.find((item) => item.value === value) ?? null;

    return (
        <InlineLookup
            label={label}
            required={required}
            disabled={!editable}
            items={[...items]}
            value={selected}
            displayValue={selected?.label ?? ''}
            onValueChange={(item) => onChange(item.value)}
            getItemValue={(item) => item.value}
            getItemLabel={(item) => item.label}
            getSearchText={(item) =>
                [item.code, item.label, item.detail].filter(Boolean).join(' ')
            }
            placeholder={placeholder ?? t('Ketik untuk mencari…')}
            emptyMessage={emptyMessage ?? t('Pilihan tidak ditemukan.')}
            showDetails={false}
            showFullList={false}
            portalContainer={portalContainer}
            popupClassName={
                popupClassName ?? (hasCodes ? 'w-80 max-w-[90vw]' : 'w-72')
            }
            columns={
                hasCodes
                    ? [
                          {
                              id: 'code',
                              header: codeHeader ?? t('Kode'),
                              width: 96,
                              cell: (item) => item.code ?? '-',
                          },
                          {
                              id: 'label',
                              header: labelHeader ?? t('Keterangan'),
                              cell: (item) => item.detail ?? item.label,
                          },
                      ]
                    : [
                          {
                              id: 'label',
                              header: labelHeader ?? t('Pilihan'),
                              cell: (item) => item.detail ?? item.label,
                          },
                      ]
            }
        />
    );
}
