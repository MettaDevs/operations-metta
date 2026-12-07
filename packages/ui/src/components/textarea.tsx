import * as React from 'react';
import {
    documentLineLabel,
    useDocumentLineCell,
} from '../document-line-context';

import { cn } from '../utils';

type TextareaProps = React.ComponentProps<'textarea'> & {
    label?: string;
};

function Textarea({
    className,
    id,
    label: providedLabel,
    placeholder,
    required,
    ...props
}: TextareaProps) {
    const cell = useDocumentLineCell();
    const label = cell && cell.compact !== false ? undefined : providedLabel;
    const generatedId = React.useId();
    const textareaId = id ?? (label ? generatedId : undefined);

    const textarea = (
        <textarea
            id={textareaId}
            data-slot="textarea"
            data-document-control={
                cell && cell.compact !== false ? '' : undefined
            }
            required={required}
            placeholder={label ? ' ' : placeholder}
            className={cn(
                'flex field-sizing-content min-h-16 w-full rounded-md border border-control-border bg-control px-3 py-2 text-base text-control-foreground shadow-xs transition-[color,box-shadow] outline-none placeholder:text-control-placeholder focus:border-control-focus focus:ring-2 focus:ring-control-focus/15 focus-visible:border-control-focus focus-visible:ring-2 focus-visible:ring-control-focus/15 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:ring-destructive/40',
                label && 'peer',
                className,
            )}
            {...props}
            aria-invalid={
                props['aria-invalid'] ?? (cell?.errorId ? true : undefined)
            }
            aria-describedby={props['aria-describedby'] ?? cell?.errorId}
            aria-label={
                props['aria-label'] ?? documentLineLabel(cell, providedLabel)
            }
        />
    );

    if (!label) {
        return textarea;
    }

    return (
        <div className="relative w-full">
            {textarea}
            <label
                htmlFor={textareaId}
                data-slot="floating-label"
                className="absolute start-3 top-0 z-10 -translate-y-1/2 bg-control px-1 text-xs leading-none text-foreground"
            >
                {label}
                {required && <span className="text-destructive"> *</span>}
            </label>
        </div>
    );
}

export { Textarea };
