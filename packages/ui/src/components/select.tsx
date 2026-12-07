import * as React from 'react';
import {
    documentLineLabel,
    useDocumentLineCell,
} from '../document-line-context';

import { useT } from '../i18n';
import { cn } from '../utils';
import {
    Combobox,
    ComboboxCollection,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxTrigger,
    ComboboxValue,
} from './combobox';
import { IncrementalListStatus } from './incremental-list-status';
import { visibleListOptions } from './use-incremental-list';

type SelectItem = string | { value: string; label: string };

type SelectProps = {
    /** Hasil server terpisah dari record yang sudah pernah dipilih untuk menjaga labelnya. */
    visibleValues?: string[];
    knownValues?: string[];
    incremental?: {
        loading: boolean;
        error: string;
        hasMore: boolean;
        loadMore: () => void;
        retry: () => void;
    };
    onOpenChange?: (open: boolean) => void;
    items: SelectItem[];
    /** `undefined` memakai state internal; `null` mengosongkan pilihan secara controlled. */
    value?: string | null;
    defaultValue?: string | null;
    onValueChange?: (value: string | null) => void;
    label?: string;
    required?: boolean;
    placeholder?: string;
    searchPlaceholder?: string;
    onSearchChange?: (query: string) => void;
    searchValue?: string;
    emptyMessage?: string;
    ariaLabel?: string;
    className?: string;
    portalContainer?:
        | HTMLElement
        | ShadowRoot
        | null
        | React.RefObject<HTMLElement | ShadowRoot | null>;
};

function Select({
    items,
    value,
    defaultValue = null,
    onValueChange,
    label: providedLabel,
    required = false,
    placeholder,
    searchPlaceholder,
    onSearchChange,
    searchValue,
    emptyMessage,
    ariaLabel,
    className,
    portalContainer,
    incremental,
    onOpenChange,
    visibleValues,
    knownValues,
}: SelectProps) {
    const t = useT();
    const resolvedPlaceholder = placeholder ?? t('Select an item');
    const resolvedSearchPlaceholder = searchPlaceholder ?? t('Search...');
    const resolvedEmptyMessage = emptyMessage ?? t('No items found.');
    const cell = useDocumentLineCell();
    const label = cell && cell.compact !== false ? undefined : providedLabel;
    const normalizedItems = items.map((item) =>
        typeof item === 'string' ? { value: item, label: item } : item,
    );
    const displayedItems = visibleListOptions(
        normalizedItems,
        visibleValues,
        knownValues,
    );
    const [internalValue, setInternalValue] = React.useState<string | null>(
        defaultValue,
    );
    const selected = value === undefined ? internalValue : value;
    const selectedItem =
        normalizedItems.find((item) => item.value === selected) ?? null;

    const updateValue = (nextValue: string | null) => {
        if (value === undefined) {
            setInternalValue(nextValue);
        }

        onValueChange?.(nextValue);
    };

    const inputId = React.useId();
    const hasValue = selected !== null && selected !== '';

    return (
        <Combobox
            inputValue={searchValue}
            onInputValueChange={(value, details) => {
                if (
                    details.reason === 'input-change' ||
                    details.reason === 'input-clear'
                ) {
                    onSearchChange?.(value);
                }
            }}
            filter={incremental ? null : undefined}
            onOpenChange={onOpenChange}
            items={displayedItems}
            value={selectedItem}
            onValueChange={(item) => updateValue(item?.value ?? null)}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.value}
            isItemEqualToValue={(item, selected) =>
                item.value === selected.value
            }
        >
            <div
                data-slot="select-control"
                className="group/select relative w-full"
            >
                <ComboboxTrigger
                    id={inputId}
                    data-document-control={
                        cell && cell.compact !== false ? '' : undefined
                    }
                    aria-required={required || undefined}
                    aria-invalid={cell?.errorId ? true : undefined}
                    aria-describedby={cell?.errorId}
                    aria-label={
                        ariaLabel ?? documentLineLabel(cell, providedLabel)
                    }
                    className={cn(
                        'flex h-9 w-full items-center justify-between gap-2 rounded-[4px] border border-control-border bg-control px-3 py-1 text-left text-sm text-control-foreground shadow-none transition-colors outline-none focus:border-control-focus focus:ring-2 focus:ring-control-focus/15 disabled:cursor-not-allowed disabled:opacity-50 data-[placeholder]:text-control-placeholder data-[popup-open]:border-control-focus data-[popup-open]:ring-2 data-[popup-open]:ring-control-focus/15 [&>[data-slot=combobox-trigger-icon]]:ml-auto [&>[data-slot=combobox-trigger-icon]]:shrink-0',
                        className,
                    )}
                >
                    {/* Nilai tidak merender elemen sendiri; pembungkus ini yang memotong label panjang
                        dengan elipsis alih-alih membiarkannya turun baris keluar dari field. Label lengkapnya
                        tetap terbaca lewat tooltip saat kursor berhenti di atasnya. */}
                    <span
                        className="min-w-0 flex-1 truncate"
                        title={selectedItem?.label}
                    >
                        <ComboboxValue
                            placeholder={label ? '' : resolvedPlaceholder}
                        />
                    </span>
                </ComboboxTrigger>
                {label && (
                    <label
                        htmlFor={inputId}
                        data-slot={hasValue ? 'floating-label' : undefined}
                        className={cn(
                            'pointer-events-none absolute start-3 z-10 px-1 leading-none transition-all',
                            hasValue
                                ? 'top-0 -translate-y-1/2 bg-control text-xs text-foreground group-has-[button[data-popup-open]]/select:text-control-focus'
                                : 'top-1/2 -translate-y-1/2 text-sm text-foreground',
                        )}
                    >
                        {label}
                        {required && (
                            <span className="text-destructive"> *</span>
                        )}
                    </label>
                )}
            </div>
            <ComboboxContent container={portalContainer}>
                <ComboboxInput
                    placeholder={resolvedSearchPlaceholder}
                    showSearchIcon
                    showTrigger={false}
                />
                <ComboboxEmpty>
                    {incremental?.loading
                        ? t('Memuat pilihan…')
                        : incremental?.error || resolvedEmptyMessage}
                </ComboboxEmpty>
                <ComboboxList>
                    <ComboboxCollection>
                        {(item: (typeof displayedItems)[number]) => (
                            <ComboboxItem key={item.value} value={item}>
                                {item.label}
                            </ComboboxItem>
                        )}
                    </ComboboxCollection>
                    {incremental && (
                        <IncrementalListStatus state={incremental} />
                    )}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}

export { Select };
export type { SelectItem };
