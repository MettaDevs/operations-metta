import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from 'react';
import { useI18n } from '../i18n';
import { cn } from '../utils';
import { Button } from './button';

const STORAGE_KEY = 'metta.ui.filterPaneWidth';
const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 220;
const MAX_WIDTH = 480;

function clampWidth(value: number): number {
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

function readStoredWidth(): number {
    if (typeof window === 'undefined') return DEFAULT_WIDTH;
    try {
        const raw = Number(window.localStorage.getItem(STORAGE_KEY));
        return Number.isFinite(raw) && raw > 0
            ? clampWidth(raw)
            : DEFAULT_WIDTH;
    } catch {
        return DEFAULT_WIDTH;
    }
}

/** Kerangka filter bersama; isian, query, dan preset tetap dimiliki halaman. */
export function FilterPane({
    id,
    title,
    description,
    onClose,
    side = 'left',
    children,
    className,
}: {
    id: string;
    title: string;
    description?: ReactNode;
    onClose: () => void;
    side?: 'left' | 'right';
    children: ReactNode;
    className?: string;
}) {
    const { t, formatRegion } = useI18n();
    const titleId = useId();
    const asideRef = useRef<HTMLElement>(null);
    const [width, setWidth] = useState<number>(readStoredWidth);
    const [resizing, setResizing] = useState(false);
    const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

    useEffect(() => {
        asideRef.current?.style.setProperty(
            '--filter-pane-w',
            `${String(width)}px`,
        );
        try {
            window.localStorage.setItem(STORAGE_KEY, String(width));
        } catch {}
    }, [width]);

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { startX: event.clientX, startWidth: width };
        setResizing(true);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        const delta = event.clientX - dragRef.current.startX;
        const nextWidth =
            side === 'left'
                ? dragRef.current.startWidth + delta
                : dragRef.current.startWidth - delta;
        setWidth(clampWidth(nextWidth));
    };

    const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        dragRef.current = null;
        setResizing(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        const step = side === 'left' ? 16 : -16;
        if (event.key === 'ArrowRight') {
            event.preventDefault();
            setWidth((w) => clampWidth(w + step));
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            setWidth((w) => clampWidth(w - step));
        } else if (event.key === 'Home') {
            event.preventDefault();
            setWidth(DEFAULT_WIDTH);
        }
    };

    return (
        <aside
            ref={asideRef}
            id={id}
            data-slot="filter-pane"
            aria-labelledby={titleId}
            className={cn(
                'relative flex max-h-72 min-h-0 w-full shrink-0 flex-col border-t bg-background lg:max-h-none lg:w-[var(--filter-pane-w,256px)] lg:border-t-0',
                side === 'left' ? 'lg:border-r' : 'lg:border-l',
                className,
            )}
        >
            <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label={t('Ubah lebar panel {title}', {
                    title: title.toLocaleLowerCase(formatRegion),
                })}
                aria-valuemin={MIN_WIDTH}
                aria-valuemax={MAX_WIDTH}
                aria-valuenow={width}
                title={t('Geser untuk mengubah lebar (klik ganda untuk reset)')}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
                onKeyDown={handleKeyDown}
                className={cn(
                    'absolute inset-y-0 z-20 hidden w-2 cursor-col-resize transition-colors select-none focus-visible:outline-none lg:block',
                    side === 'left' ? '-right-1' : '-left-1',
                    resizing
                        ? 'bg-primary/40'
                        : 'hover:bg-primary/25 focus-visible:bg-primary/35',
                )}
            />
            <header
                data-slot="filter-pane-header"
                className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5"
            >
                <div className="min-w-0">
                    <h2 id={titleId} className="text-sm font-semibold">
                        {title}
                    </h2>
                    {description && (
                        <div className="text-xs text-muted-foreground">
                            {description}
                        </div>
                    )}
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('Tutup {title}', {
                        title: title.toLocaleLowerCase(formatRegion),
                    })}
                    onClick={onClose}
                >
                    <X aria-hidden="true" />
                </Button>
            </header>
            <div
                data-slot="filter-pane-body"
                className="min-h-0 flex-1 overflow-y-auto"
            >
                {children}
            </div>
        </aside>
    );
}
