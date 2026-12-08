import { CalendarIcon } from 'lucide-react';
import * as React from 'react';

import { useT } from '../i18n';
import { Calendar } from './calendar';
import {
    displayDate,
    parseDate,
    dateValue,
    PickerTrigger,
    useOverlayContainer,
} from './date-picker';
import type { PortalContainer } from './date-picker';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

/** Tanggal ISO `YYYY-MM-DD`; `''` berarti batas itu belum diisi. */
export type DateRangeValue = { from: string; to: string };

/** Rentang tanggal dipilih dari satu kalender. Klik pertama memulai rentang, klik kedua menutupnya. */
export function DateRangePicker({
    value,
    onValueChange,
    label,
    disabled,
    portalContainer,
    className,
}: {
    value: DateRangeValue;
    onValueChange: (value: DateRangeValue) => void;
    label?: string;
    disabled?: boolean;
    portalContainer?: PortalContainer;
    className?: string;
}) {
    const t = useT();
    const from = parseDate(value.from);
    const to = parseDate(value.to);
    const [open, setOpen] = React.useState(false);
    const [month, setMonth] = React.useState(to ?? from ?? new Date());
    const { setHost, container } = useOverlayContainer(portalContainer);
    const reversed = Boolean(from && to && value.to < value.from);

    return (
        <div
            ref={setHost}
            className="w-full min-w-0"
            data-slot="date-range-picker"
        >
            <Popover
                open={open && !disabled}
                onOpenChange={(next) => {
                    setOpen(next);
                    if (next) setMonth(to ?? from ?? new Date());
                }}
            >
                <PopoverTrigger asChild>
                    <PickerTrigger
                        label={label}
                        empty={!from && !to}
                        disabled={disabled}
                        aria-invalid={reversed || undefined}
                        className={className}
                    >
                        <CalendarIcon
                            aria-hidden="true"
                            className="shrink-0 text-muted-foreground"
                        />
                        {(from ?? to) && (
                            <span
                                className="min-w-0 flex-1 truncate text-left tabular-nums"
                                title={`${displayDate(value.from) || '…'} – ${displayDate(value.to) || '…'}`}
                            >
                                {displayDate(value.from) || '…'} –{' '}
                                {displayDate(value.to) || '…'}
                            </span>
                        )}
                    </PickerTrigger>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    className="w-auto max-w-[calc(100vw-2rem)] overflow-hidden p-0"
                    portalContainer={container}
                >
                    <Calendar
                        mode="range"
                        numberOfMonths={1}
                        captionLayout="dropdown"
                        defaultMonth={from ?? to}
                        selected={(from ?? to) ? { from, to } : undefined}
                        month={month}
                        onMonthChange={setMonth}
                        onSelect={(nextRange) => {
                            const nextFrom = nextRange?.from
                                ? dateValue(nextRange.from)
                                : '';
                            const nextTo = nextRange?.to
                                ? dateValue(nextRange.to)
                                : nextFrom;
                            onValueChange({ from: nextFrom, to: nextTo });
                        }}
                    />
                    {reversed && (
                        <p
                            role="alert"
                            className="px-3 pb-3 text-xs text-destructive"
                        >
                            {t(
                                'Tanggal akhir tidak boleh sebelum tanggal awal.',
                            )}
                        </p>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );
}
