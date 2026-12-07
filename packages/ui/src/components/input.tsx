import * as React from 'react';
import {
    documentLineLabel,
    useDocumentLineCell,
} from '../document-line-context';

import { cn } from '../utils';

type InputProps = React.ComponentProps<'input'> & {
    label?: string;
    /** Petunjuk format pada field berlabel muncul hanya saat fokus agar tidak menimpa label. */
    focusedPlaceholder?: string;
};

function Input({
    className,
    type,
    id,
    label: providedLabel,
    placeholder,
    focusedPlaceholder,
    required,
    ...props
}: InputProps) {
    const cell = useDocumentLineCell();
    const label = cell && cell.compact !== false ? undefined : providedLabel;
    const generatedId = React.useId();
    const inputId = id ?? (label ? generatedId : undefined);

    const input = (
        <input
            id={inputId}
            type={type}
            data-slot="input"
            data-document-control={
                cell && cell.compact !== false ? '' : undefined
            }
            required={required}
            placeholder={label ? (focusedPlaceholder ?? ' ') : placeholder}
            className={cn(
                'h-9 w-full min-w-0 rounded-md border border-control-border bg-control px-3 py-1 text-base text-control-foreground shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-control-placeholder disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
                'focus-visible:border-control-focus focus-visible:ring-2 focus-visible:ring-control-focus/15',
                'focus:border-control-focus focus:ring-2 focus:ring-control-focus/15',
                'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
                label && 'peer',
                label &&
                    focusedPlaceholder &&
                    'placeholder:text-transparent focus:placeholder:text-control-placeholder',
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
        return input;
    }

    return (
        <div className="relative w-full">
            {input}
            <label
                htmlFor={inputId}
                data-slot="floating-label"
                className={cn(
                    'absolute start-3 top-0 z-10 -translate-y-1/2 bg-control px-1 text-xs leading-none text-foreground transition-all duration-150 ease-out',
                    'peer-placeholder-shown:top-1/2 peer-placeholder-shown:text-sm',
                    'peer-focus:top-0 peer-focus:text-xs peer-focus:text-foreground',
                    'peer-disabled:opacity-50 peer-aria-invalid:text-destructive',
                )}
            >
                {label}
                {required && <span className="text-destructive"> *</span>}
            </label>
        </div>
    );
}

export { Input };
