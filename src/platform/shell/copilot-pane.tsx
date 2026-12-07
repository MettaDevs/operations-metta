import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@operations-metta/ui/dropdown-menu';
import { Input } from '@operations-metta/ui/input';
import { cn } from '@operations-metta/ui/utils';
import {
    AlertCircle,
    Brain,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    ChevronsUpDown,
    Copy,
    Download,
    Eye,
    EyeOff,
    History,
    Loader2,
    MoreVertical,
    Pencil,
    RefreshCw,
    RotateCcw,
    SendHorizontal,
    Sparkles,
    Square,
    ThumbsDown,
    ThumbsUp,
    Trash2,
    Undo2,
    WifiOff,
    X,
    XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    FormEvent,
    KeyboardEvent,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from 'react';
import type { ShellData } from './api.ts';
import {
    buildDynamicSuggestedPrompts,
    isPromptIntentId,
    loadUserPromptHabits,
    recordBehaviourSignal,
    saveUserPromptHabits,
    type ActiveFormContext,
    type BehaviourSignalKind,
    type PromptHabitBucket,
    type PromptIntentId,
} from './cometta-prompts.ts';
import { ShellLink } from './shell-link.tsx';

type DecisionOption = {
    id: string;
    label: string;
    description?: string;
};

type PendingDecision = {
    decisionId: string;
    question: string;
    options: DecisionOption[];
    allowOther: boolean;
    resolved?: string;
};

type PendingApproval = {
    approvalId: string;
    tool: string;
    arguments: unknown;
    destructive: boolean;
    resolved?: 'approve' | 'reject';
};

type ToolStep = {
    callId: string;
    tool: string;
    status: 'running' | 'done' | 'error';
    durationMs?: number;
};

type UsageMeta = {
    totalTokens: number;
    rawCostUsd: number | null;
    durationMs: number;
};

type ChatStatus = 'streaming' | 'done' | 'stopped' | 'error';
type FeedbackRating = 'up' | 'down';

type ChatItem = {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    status?: ChatStatus;
    startedAt?: number;
    steps?: ToolStep[];
    decision?: PendingDecision;
    approval?: PendingApproval;
    usage?: UsageMeta;
    messageKey?: string;
    feedback?: FeedbackRating;
    error?: string;
};

type MemoryItem = {
    id: string;
    scope: 'tenant' | 'user';
    status: 'pending' | 'approved' | 'rejected';
    content: string;
    category?: string;
    created_at?: string;
};

type SessionSummaryItem = {
    session_id: string;
    title: string;
    message_count: number;
    updated_at_epoch_s: number;
};

function assistantMessageKeyAt(items: ChatItem[], index: number): string {
    let count = 0;
    for (let i = 0; i < index; i += 1) {
        const cur = items[i];
        if (
            cur &&
            cur.role === 'assistant' &&
            cur.status === 'done' &&
            cur.text.trim().length > 0
        ) {
            count += 1;
        }
    }
    return `a:${count}`;
}

function firstNameOf(fullName: string, fallback: string): string {
    const trimmed = fullName.trim();
    if (!trimmed) return fallback;
    return trimmed.split(/\s+/)[0] ?? trimmed;
}

function CoMettaLogo({ className }: { className?: string }): ReactNode {
    return (
        <span
            aria-hidden="true"
            className={cn(
                'relative inline-flex items-center justify-center rounded-full bg-amber-300/90 shadow-xs ring-1 ring-amber-400/50 dark:bg-amber-400/25 dark:ring-amber-300/35',
                className,
            )}
        >
            <svg
                viewBox="0 0 24 24"
                fill="none"
                className="size-3/5 text-sky-600 dark:text-sky-400"
            >
                <path
                    d="M14.5 4.5a4.5 4.5 0 0 0-5.4 6.2L4.7 15.1a1.8 1.8 0 0 0 2.6 2.6l4.4-4.4a4.5 4.5 0 0 0 6.2-5.4l-2.3 2.3-2.2-.6-.6-2.2 2.3-2.3Z"
                    fill="currentColor"
                />
            </svg>
        </span>
    );
}

const WIDTH_STORAGE_KEY = 'metta.copilot.width';
const DEFAULT_WIDTH = 420;
const EXPANDED_WIDTH = 700;
const MIN_WIDTH = 340;
const MAX_WIDTH = 860;

function aiHeaders(withJsonBody: boolean): Record<string, string> {
    const match = /(?:^|;\s*)XSRF-TOKEN=([^;]+)/.exec(document.cookie);
    const token = match?.[1] ? decodeURIComponent(match[1]) : null;
    return {
        ...(withJsonBody ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'x-xsrf-token': token } : {}),
    };
}

function captureScreenContext(): string {
    const dialog = document.querySelector<HTMLElement>(
        '[data-shell-overlay-host] [role="dialog"]',
    );
    const root =
        dialog ??
        document.querySelector<HTMLElement>('[data-shell-page-content]');
    if (!root) return '';

    const filledFields: string[] = [];
    const controls = root.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >('input, textarea, select');
    for (const el of controls) {
        if (el instanceof HTMLInputElement) {
            if (el.type === 'password' || el.type === 'hidden') continue;
            if (
                (el.type === 'checkbox' || el.type === 'radio') &&
                !el.checked
            ) {
                continue;
            }
            if (
                el.type === 'radio' &&
                el.value.trim().toLowerCase() === 'tidak'
            ) {
                continue;
            }
        }
        const value = el.value?.trim();
        if (!value) continue;
        const labelEl = el.id
            ? root.querySelector<HTMLLabelElement>(
                  `label[for="${CSS.escape(el.id)}"]`,
              )
            : null;
        const label =
            el.getAttribute('aria-label') ||
            labelEl?.textContent?.trim() ||
            el.getAttribute('placeholder') ||
            el.name ||
            el.id ||
            '';
        if (label) {
            filledFields.push(`${label}: ${value}`);
        }
    }

    // Singkirkan chip SNOMED, popup lookup, dan label checkbox/radio yang tidak dicentang agar tidak terbaca sebagai kondisi pasien.
    const clone = root.cloneNode(true);
    let rawText = '';
    if (clone instanceof HTMLElement) {
        for (const noise of clone.querySelectorAll(
            '[data-snomed-field], [data-ai-suggestions], [role="listbox"]',
        )) {
            noise.remove();
        }
        for (const box of clone.querySelectorAll<HTMLInputElement>(
            'input[type="checkbox"], input[type="radio"]',
        )) {
            if (!box.checked || box.value.trim().toLowerCase() === 'tidak') {
                const wrap =
                    box.closest('label') ??
                    box.closest('[data-slot="field"]') ??
                    box.parentElement;
                wrap?.remove();
            }
        }
        rawText = (clone.textContent || '')
            .replace(/[ \t]+/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    const parts: string[] = [];
    if (filledFields.length > 0) {
        parts.push(
            `Isian form aktif:\n${filledFields.slice(0, 60).join('\n')}`,
        );
    }
    if (rawText) {
        parts.push(`Ringkasan tampilan:\n${rawText.slice(0, 2200)}`);
    }
    return parts.join('\n\n');
}

function readSavedWidth(): number {
    try {
        const raw = window.localStorage.getItem(WIDTH_STORAGE_KEY);
        const parsed = raw ? Number(raw) : Number.NaN;
        if (Number.isFinite(parsed)) {
            return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, parsed));
        }
    } catch {
        // abaikan
    }
    return DEFAULT_WIDTH;
}

function formatUsd(cost: number | null): string {
    if (cost === null || Number.isNaN(cost)) return '';
    return cost < 0.0001 ? `$${cost.toFixed(6)}` : `$${cost.toFixed(4)}`;
}

function parseEvent(raw: string): Record<string, unknown> | null {
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return Object.fromEntries(Object.entries(parsed));
        }
        return null;
    } catch {
        return null;
    }
}

function readString(obj: Record<string, unknown>, key: string): string {
    const val = obj[key];
    return typeof val === 'string' ? val : '';
}

function readNumber(obj: Record<string, unknown>, key: string): number {
    const val = obj[key];
    return typeof val === 'number' ? val : 0;
}

function readDecisionOptions(raw: unknown): DecisionOption[] {
    if (!Array.isArray(raw)) return [];
    const out: DecisionOption[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const map = Object.fromEntries(Object.entries(item));
        const id = readString(map, 'id');
        const label = readString(map, 'label');
        if (!id || !label) continue;
        const description = readString(map, 'description') || undefined;
        out.push({ id, label, description });
    }
    return out;
}

const INTERNAL_APP_PATH_RE =
    /^\/(healthcare|pharmacy|billing|sysadmin|accounting|inventory|purchasing|sales|assets|hr|profile|preferences)(\/|\?|$)/;

function normalizeAppHref(rawHref: string): string {
    const trimmed = rawHref.trim();
    const exportPathIdx = trimmed.indexOf('/api/v1/ai/exports/');
    if (exportPathIdx !== -1) {
        return trimmed.slice(exportPathIdx);
    }
    try {
        const parsed = new URL(trimmed);
        const currentOrigin =
            typeof window !== 'undefined' ? window.location.origin : '';
        if (
            INTERNAL_APP_PATH_RE.test(parsed.pathname) ||
            (currentOrigin !== '' && parsed.origin === currentOrigin)
        ) {
            return `${parsed.pathname}${parsed.search}${parsed.hash}`;
        }
    } catch {
        // Already relative or non-URL string
    }
    return trimmed;
}

function renderInlineMarkdown(text: string): ReactNode[] {
    const nodes: ReactNode[] = [];
    const regex = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null = regex.exec(text);
    let key = 0;
    while (match !== null) {
        if (match.index > lastIndex) {
            nodes.push(text.slice(lastIndex, match.index));
        }
        const token = match[0];
        if (
            token.startsWith('[') &&
            token.includes('](') &&
            token.endsWith(')')
        ) {
            const splitAt = token.indexOf('](');
            const label = token.slice(1, splitAt);
            const rawHref = token.slice(splitAt + 2, -1);
            const href = normalizeAppHref(rawHref);
            if (href.startsWith('/api/v1/ai/exports/')) {
                nodes.push(
                    <a
                        key={key++}
                        href={href}
                        download
                        className="my-1 inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                    >
                        <Download className="size-3.5" />
                        <span>{label}</span>
                    </a>,
                );
            } else if (
                href.startsWith('/') &&
                !href.startsWith('//') &&
                !href.startsWith('/api/')
            ) {
                nodes.push(
                    <ShellLink
                        key={key++}
                        href={href}
                        className="text-primary underline underline-offset-2"
                    >
                        {label}
                    </ShellLink>,
                );
            } else {
                nodes.push(
                    <a
                        key={key++}
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary underline underline-offset-2"
                    >
                        {label}
                    </a>,
                );
            }
        } else if (token.startsWith('**') && token.endsWith('**')) {
            nodes.push(
                <strong key={key++} className="font-semibold">
                    {token.slice(2, -2)}
                </strong>,
            );
        } else if (token.startsWith('`') && token.endsWith('`')) {
            nodes.push(
                <code
                    key={key++}
                    className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]"
                >
                    {token.slice(1, -1)}
                </code>,
            );
        }
        lastIndex = regex.lastIndex;
        match = regex.exec(text);
    }
    if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex));
    }
    return nodes;
}

function MarkdownContent({ text }: { text: string }): ReactNode {
    const lines = text.split('\n');
    const blocks: ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
        const line = lines[i] ?? '';
        const trimmed = line.trim();

        // Markdown table detection
        if (
            trimmed.startsWith('|') &&
            i + 1 < lines.length &&
            /^\|[\s:|-]+\|$/.test((lines[i + 1] ?? '').trim())
        ) {
            const headers = trimmed
                .split('|')
                .slice(1, -1)
                .map((c) => c.trim());
            i += 2;
            const rows: string[][] = [];
            while (
                i < lines.length &&
                (lines[i] ?? '').trim().startsWith('|')
            ) {
                rows.push(
                    (lines[i] ?? '')
                        .trim()
                        .split('|')
                        .slice(1, -1)
                        .map((c) => c.trim()),
                );
                i++;
            }
            blocks.push(
                <div
                    key={key++}
                    className="my-1.5 overflow-x-auto rounded-lg border"
                >
                    <div role="table" className="w-full text-xs">
                        <div
                            role="row"
                            className="grid border-b bg-muted/50"
                            style={{
                                gridTemplateColumns: `repeat(${Math.max(1, headers.length)}, minmax(0, 1fr))`,
                            }}
                        >
                            {headers.map((h, idx) => (
                                <div
                                    key={idx}
                                    role="columnheader"
                                    className="px-2.5 py-1.5 text-left font-medium text-muted-foreground"
                                >
                                    {renderInlineMarkdown(h)}
                                </div>
                            ))}
                        </div>
                        <div role="rowgroup">
                            {rows.map((row, rIdx) => (
                                <div
                                    key={rIdx}
                                    role="row"
                                    className="grid border-b last:border-0"
                                    style={{
                                        gridTemplateColumns: `repeat(${Math.max(1, headers.length)}, minmax(0, 1fr))`,
                                    }}
                                >
                                    {row.map((cell, cIdx) => (
                                        <div
                                            key={cIdx}
                                            role="cell"
                                            className="px-2.5 py-1.5 align-top"
                                        >
                                            {renderInlineMarkdown(cell)}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>,
            );
            continue;
        }

        // Bullet list
        if (/^[-*•]\s+/.test(trimmed)) {
            const listItems: string[] = [];
            while (
                i < lines.length &&
                /^[-*•]\s+/.test((lines[i] ?? '').trim())
            ) {
                listItems.push(
                    (lines[i] ?? '').trim().replace(/^[-*•]\s+/, ''),
                );
                i++;
            }
            blocks.push(
                <ul
                    key={key++}
                    className="my-1 list-disc space-y-0.5 pl-4 text-[13px] leading-relaxed"
                >
                    {listItems.map((li, idx) => (
                        <li key={idx}>{renderInlineMarkdown(li)}</li>
                    ))}
                </ul>,
            );
            continue;
        }

        if (!trimmed) {
            i++;
            continue;
        }

        blocks.push(
            <p key={key++} className="text-[13px] leading-relaxed">
                {renderInlineMarkdown(trimmed)}
            </p>,
        );
        i++;
    }

    return <div className="space-y-1.5">{blocks}</div>;
}

function ProcessAccordion({
    steps,
    streaming,
    startedAt,
    durationMs,
}: {
    steps: ToolStep[];
    streaming: boolean;
    startedAt?: number;
    durationMs?: number;
}): ReactNode {
    const t = useT();
    const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
    const expanded = manualExpanded ?? streaming;
    const [elapsed, setElapsed] = useState(0);

    useEffect(() => {
        if (!streaming || !startedAt) return;
        const id = window.setInterval(() => {
            setElapsed((Date.now() - startedAt) / 1000);
        }, 100);
        return () => window.clearInterval(id);
    }, [streaming, startedAt]);

    if (!streaming && steps.length === 0) return null;

    const secs =
        durationMs !== undefined
            ? (durationMs / 1000).toFixed(1)
            : elapsed.toFixed(1);
    const activeStep = steps.find((s) => s.status === 'running');

    return (
        <div className="rounded-lg border bg-muted/30 text-xs">
            <button
                type="button"
                onClick={() =>
                    setManualExpanded(!(manualExpanded ?? streaming))
                }
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50"
            >
                {streaming ? (
                    <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
                ) : (
                    <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                <span
                    className={cn(
                        'min-w-0 flex-1 truncate font-medium',
                        streaming
                            ? 'animate-pulse text-foreground'
                            : 'text-muted-foreground',
                    )}
                >
                    {streaming
                        ? activeStep
                            ? t('Menjalankan {tool}… ({seconds}s)', {
                                  tool: activeStep.tool,
                                  seconds: secs,
                              })
                            : t('Sedang berpikir… ({seconds}s)', {
                                  seconds: secs,
                              })
                        : t('Diproses {seconds}s · {steps} langkah', {
                              seconds: secs,
                              steps: steps.length,
                          })}
                </span>
                {steps.length > 0 &&
                    (expanded ? (
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    ))}
            </button>

            {expanded && steps.length > 0 && (
                <div className="space-y-1 border-t px-2.5 py-2">
                    {steps.map((s) => (
                        <div
                            key={s.callId}
                            className="flex items-center justify-between gap-2 text-[11px]"
                        >
                            <div className="flex min-w-0 items-center gap-1.5">
                                {s.status === 'running' ? (
                                    <Loader2 className="size-3 shrink-0 animate-spin text-primary" />
                                ) : s.status === 'done' ? (
                                    <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                    <XCircle className="size-3 shrink-0 text-destructive" />
                                )}
                                <span className="truncate font-mono text-foreground/90">
                                    {s.tool}
                                </span>
                            </div>
                            {s.durationMs !== undefined && (
                                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                    {`${s.durationMs} ms`}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export function CopilotPane({
    shell,
    pathname,
    open,
    onClose,
}: {
    shell: ShellData;
    pathname: string;
    open: boolean;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const [items, setItems] = useState<ChatItem[]>([]);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [otherDraft, setOtherDraft] = useState('');
    const [width, setWidth] = useState<number>(readSavedWidth);
    const [resizing, setResizing] = useState(false);
    const [readScreen, setReadScreen] = useState(true);
    const [serviceStatus, setServiceStatus] = useState<
        'checking' | 'available' | 'unavailable'
    >('checking');
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [activeView, setActiveView] = useState<
        'chat' | 'history' | 'memories'
    >('chat');
    const [memories, setMemories] = useState<MemoryItem[]>([]);
    const [loadingMemories, setLoadingMemories] = useState(false);
    const [memoryActionId, setMemoryActionId] = useState<string | null>(null);
    const [pastSessions, setPastSessions] = useState<SessionSummaryItem[]>([]);
    const [loadingSessions, setLoadingSessions] = useState(false);
    const [sessionActionId, setSessionActionId] = useState<string | null>(null);
    const [feedbackPendingKey, setFeedbackPendingKey] = useState<string | null>(
        null,
    );

    const tenantId = shell.auth.membership?.tenant_id ?? 'default';
    const userId = shell.auth.user.id;
    const greetingName = firstNameOf(shell.auth.user.name, t('Rekan'));
    const sessionStorageKey = `metta.copilot.session.${tenantId}.${userId}`;
    const [promptHabits, setPromptHabits] = useState<PromptHabitBucket[]>(() =>
        loadUserPromptHabits(tenantId, userId),
    );
    const lastSentPromptRef = useRef<string | null>(null);

    const recordHabit = useCallback(
        (input: {
            signal: BehaviourSignalKind;
            rawText?: string;
            intentId?: PromptIntentId;
        }) => {
            setPromptHabits((prev) => {
                const updated = recordBehaviourSignal(prev, {
                    pathname,
                    signal: input.signal,
                    rawText: input.rawText,
                    intentId: input.intentId,
                });
                saveUserPromptHabits(tenantId, userId, updated);
                return updated;
            });
        },
        [pathname, tenantId, userId],
    );

    useEffect(() => {
        setPromptHabits(loadUserPromptHabits(tenantId, userId));
    }, [tenantId, userId]);

    useEffect(() => {
        const handler = (event: Event) => {
            if (!(event instanceof CustomEvent)) return;
            const detail: unknown = event.detail;
            if (
                !detail ||
                typeof detail !== 'object' ||
                Array.isArray(detail)
            ) {
                return;
            }
            const obj = Object.fromEntries(Object.entries(detail));
            const sig = obj.signal;
            if (sig !== 'send' && sig !== 'accept' && sig !== 'reject') return;
            const intentId =
                typeof obj.intentId === 'string' &&
                isPromptIntentId(obj.intentId)
                    ? obj.intentId
                    : undefined;
            const rawText =
                typeof obj.rawText === 'string' ? obj.rawText : undefined;
            recordHabit({ signal: sig, intentId, rawText });
        };
        window.addEventListener('metta:ai-behavior-signal', handler);
        return () =>
            window.removeEventListener('metta:ai-behavior-signal', handler);
    }, [recordHabit]);

    const suggestedPrompts = useMemo(() => {
        const readFieldValue = (id: string): string => {
            const el = document.getElementById(id);
            if (
                el instanceof HTMLInputElement ||
                el instanceof HTMLTextAreaElement
            ) {
                return el.value.trim();
            }
            return '';
        };
        let formContext: ActiveFormContext | undefined;
        if (
            open &&
            typeof document !== 'undefined' &&
            pathname.startsWith('/healthcare/examination')
        ) {
            formContext = {
                hasChiefComplaint: Boolean(
                    readFieldValue('anamnesis.chief_complaint'),
                ),
                hasEmptyLainnya: Boolean(
                    !readFieldValue('other.education') ||
                    !readFieldValue('other.nursing_care_description'),
                ),
            };
        }
        return buildDynamicSuggestedPrompts(pathname, shell, 5, {
            habits: promptHabits,
            formContext,
        });
    }, [pathname, shell, promptHabits, open]);

    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const listEndRef = useRef<HTMLDivElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const stickToBottomRef = useRef(true);
    const restoredRef = useRef(false);

    const fetchMemories = useCallback(async () => {
        try {
            const params = new URLSearchParams({
                tenant_id: tenantId,
                user_id: userId,
            });
            const res = await fetch(
                `/api/v1/ai/memories?${params.toString()}`,
                {
                    credentials: 'same-origin',
                },
            );
            if (!res.ok) return;
            const raw: unknown = await res.json();
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
            const map = Object.fromEntries(Object.entries(raw));
            const list = Array.isArray(map.memories) ? map.memories : [];
            const parsed: MemoryItem[] = [];
            for (const entry of list) {
                if (
                    !entry ||
                    typeof entry !== 'object' ||
                    Array.isArray(entry)
                ) {
                    continue;
                }
                const m = Object.fromEntries(Object.entries(entry));
                const id = readString(m, 'id');
                const content = readString(m, 'content');
                if (!id || !content) continue;
                const scope = m.scope === 'tenant' ? 'tenant' : 'user';
                const status =
                    m.status === 'approved'
                        ? 'approved'
                        : m.status === 'rejected'
                          ? 'rejected'
                          : 'pending';
                parsed.push({
                    id,
                    scope,
                    status,
                    content,
                    category: readString(m, 'category') || undefined,
                    created_at: readString(m, 'created_at') || undefined,
                });
            }
            setMemories(parsed);
        } catch {
            // abaikan saat layanan tidak tersedia
        }
    }, [tenantId, userId]);

    const loadMemories = useCallback(async () => {
        setLoadingMemories(true);
        try {
            await fetchMemories();
        } finally {
            setLoadingMemories(false);
        }
    }, [fetchMemories]);

    const fetchSessions = useCallback(async () => {
        try {
            const res = await fetch('/api/v1/ai/sessions?limit=30', {
                credentials: 'same-origin',
            });
            if (!res.ok) return;
            const raw: unknown = await res.json();
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
            const map = Object.fromEntries(Object.entries(raw));
            const list = Array.isArray(map.sessions) ? map.sessions : [];
            const parsed: SessionSummaryItem[] = [];
            for (const entry of list) {
                if (
                    !entry ||
                    typeof entry !== 'object' ||
                    Array.isArray(entry)
                ) {
                    continue;
                }
                const s = Object.fromEntries(Object.entries(entry));
                const sid = readString(s, 'session_id');
                if (!sid) continue;
                parsed.push({
                    session_id: sid,
                    title: readString(s, 'title') || t('Percakapan baru'),
                    message_count: readNumber(s, 'message_count') ?? 0,
                    updated_at_epoch_s:
                        readNumber(s, 'updated_at_epoch_s') ?? 0,
                });
            }
            setPastSessions(parsed);
        } catch {
            // abaikan saat layanan tidak tersedia
        }
    }, [t]);

    const loadSessions = useCallback(async () => {
        setLoadingSessions(true);
        try {
            await fetchSessions();
        } finally {
            setLoadingSessions(false);
        }
    }, [fetchSessions]);

    const openSession = useCallback(
        async (targetSessionId: string) => {
            try {
                const res = await fetch(
                    `/api/v1/ai/sessions/${encodeURIComponent(targetSessionId)}`,
                    { credentials: 'same-origin' },
                );
                if (!res.ok) {
                    if (res.status === 404) {
                        try {
                            window.localStorage.removeItem(sessionStorageKey);
                        } catch {
                            // abaikan
                        }
                    }
                    return;
                }
                const raw: unknown = await res.json();
                if (!raw || typeof raw !== 'object' || Array.isArray(raw))
                    return;
                const map = Object.fromEntries(Object.entries(raw));
                const msgs = Array.isArray(map.messages) ? map.messages : [];
                const restored: ChatItem[] = [];
                for (const entry of msgs) {
                    if (
                        !entry ||
                        typeof entry !== 'object' ||
                        Array.isArray(entry)
                    ) {
                        continue;
                    }
                    const m = Object.fromEntries(Object.entries(entry));
                    const role = m.role === 'user' ? 'user' : 'assistant';
                    const text = readString(m, 'content');
                    if (!text) continue;
                    const messageKey =
                        readString(m, 'message_key') || undefined;
                    const feedback =
                        m.feedback === 'up' || m.feedback === 'down'
                            ? m.feedback
                            : undefined;
                    restored.push({
                        id: crypto.randomUUID(),
                        role,
                        text,
                        ...(role === 'assistant'
                            ? { status: 'done' as const, messageKey, feedback }
                            : {}),
                    });
                }
                setSessionId(targetSessionId);
                setItems(restored);
                setActiveView('chat');
            } catch {
                // abaikan kegagalan sementara
            }
        },
        [sessionStorageKey],
    );

    const checkHealth = useCallback(async () => {
        try {
            const res = await fetch('/api/v1/ai/health');
            setServiceStatus(res.ok ? 'available' : 'unavailable');
            if (res.ok) {
                void fetchMemories();
                void fetchSessions();
            }
        } catch {
            setServiceStatus('unavailable');
        }
    }, [fetchMemories, fetchSessions]);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch('/api/v1/ai/health');
                if (cancelled) return;
                setServiceStatus(res.ok ? 'available' : 'unavailable');
                if (res.ok) {
                    await Promise.all([fetchMemories(), fetchSessions()]);
                    if (!restoredRef.current) {
                        restoredRef.current = true;
                        try {
                            const saved =
                                window.localStorage.getItem(sessionStorageKey);
                            if (saved) await openSession(saved);
                        } catch {
                            // abaikan
                        }
                    }
                }
            } catch {
                if (!cancelled) setServiceStatus('unavailable');
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, fetchMemories, fetchSessions, openSession, sessionStorageKey]);

    useEffect(() => {
        try {
            if (sessionId) {
                window.localStorage.setItem(sessionStorageKey, sessionId);
            } else {
                window.localStorage.removeItem(sessionStorageKey);
            }
        } catch {
            // abaikan
        }
    }, [sessionId, sessionStorageKey]);

    useEffect(() => {
        if (!open || activeView !== 'memories') return;
        void fetchMemories();
    }, [open, activeView, fetchMemories]);

    useEffect(() => {
        if (!open || activeView !== 'history') return;
        void fetchSessions();
    }, [open, activeView, fetchSessions]);

    useEffect(() => {
        if (stickToBottomRef.current) {
            listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [items, busy]);

    useEffect(() => {
        try {
            window.localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
        } catch {
            // abaikan
        }
    }, [width]);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }, [input]);

    function startResize(event: ReactPointerEvent<HTMLDivElement>): void {
        event.preventDefault();
        const startX = event.clientX;
        const startWidth = width;
        setResizing(true);

        const onMove = (moveEvent: PointerEvent) => {
            const maxAllowed = Math.min(
                MAX_WIDTH,
                Math.floor(window.innerWidth * 0.78),
            );
            const next = startWidth + (startX - moveEvent.clientX);
            setWidth(Math.min(maxAllowed, Math.max(MIN_WIDTH, next)));
        };

        const onUp = () => {
            setResizing(false);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }

    const isExpanded = width >= EXPANDED_WIDTH - 20;

    function toggleExpand(): void {
        setWidth(isExpanded ? DEFAULT_WIDTH : EXPANDED_WIDTH);
    }

    if (!open) return null;

    const companyName =
        shell.workspace.active_legal_entity?.name ??
        shell.auth.membership?.tenant_name ??
        'Organisasi';
    const envLabel = shell.environment?.kind ?? 'demo';
    const latestSession = pastSessions[0];

    function stopGeneration(): void {
        if (abortRef.current && lastSentPromptRef.current) {
            recordHabit({
                signal: 'reject',
                rawText: lastSentPromptRef.current,
            });
            lastSentPromptRef.current = null;
        }
        abortRef.current?.abort();
        abortRef.current = null;
    }

    async function sendMessage(
        text: string,
        overrideHistory?: ChatItem[],
    ): Promise<void> {
        const trimmed = text.trim();
        if (!trimmed || busy || serviceStatus === 'unavailable') return;

        lastSentPromptRef.current = trimmed;
        recordHabit({ signal: 'send', rawText: trimmed });

        const userMsgId = crypto.randomUUID();
        const assistantMsgId = crypto.randomUUID();
        const startedAt = Date.now();
        stickToBottomRef.current = true;

        setItems((prev) => [
            ...(overrideHistory ?? prev),
            { id: userMsgId, role: 'user', text: trimmed },
            {
                id: assistantMsgId,
                role: 'assistant',
                text: '',
                status: 'streaming',
                startedAt,
                steps: [],
            },
        ]);
        setInput('');
        setBusy(true);

        const controller = new AbortController();
        abortRef.current = controller;

        const today = new Date().toISOString().slice(0, 10);
        const screenContext = readScreen ? captureScreenContext() : '';
        const systemPrompt = [
            `Tanggal hari ini adalah ${today}.`,
            `Konteks aktif pengguna: perusahaan "${companyName}", URL halaman "${pathname}", lingkungan "${envLabel}".`,
            'Jawab singkat, padat, dan akurat dalam Bahasa Indonesia.',
            'Jika pengguna merujuk ke "pasien ini", "transaksi ini", "yang saya buka", atau data di layar, gunakan KONTEKS LAYAR AKTIF di bawah untuk mengenali identitas (nama, NRM, nomor dokumen, isian form), lalu lengkapi dengan tool MCP bila perlu riwayat database.',
            'Pada layar Rekam Medis: saat pengguna meminta melengkapi field/bagian Lainnya berdasarkan keluhan utama dan keluhan tambahan, dasarkan saran STRICT hanya pada isian aktual `Keluhan utama`, `Keluhan tambahan`, dan diagnosa/tindakan aktual di `Isian form aktif` (JANGAN mengarang gejala atau diagnosa lain yang tidak dikeluhkan). Panggil `healthcare_sdki_search` sesuai keluhan aktual lalu isi field yang relevan lewat `suggest_medical_record_fields`; dan bila pengguna juga meminta saran/rekomendasi ICD-10, panggil `healthcare_icd10_search` (dengan `english_terms` sesuai keluhan aktual) lalu WAJIB panggil `suggest_diagnosis_icd10` agar pilihan ICD-10 langsung muncul di panel Diagnosa untuk diklik dokter tanpa mencari manual.',
            'Jika pertanyaan mengenai istilah/singkatan operasional, akuntansi, atau layanan (mis. AP, AR, DN, PO, GRN, NRM, ICD-10), jelaskan singkat dalam konteks operasional.',
            'Jika pertanyaan menyangkut data pasien/penjualan yang tidak lengkap di layar, WAJIB panggil tool MCP.',
            'Jika hasil `healthcare_patient_search` mengembalikan ambiguous: true (lebih dari 1 pasien) DAN identitas pasien belum jelas dari layar aktif, WAJIB panggil `ask_user_decision` dengan daftar opsi pasien dan allow_other = true.',
            'Jika tool mengembalikan field URL halaman aplikasi (`examination_url`, `visit_url`, `patient_url`), tautan berbasis ID itu aman dari penyamaran PII: berikan langsung path relatif persis seperti di hasil tool (mis. `/healthcare/...`, JANGAN menambahkan `https://...` atau nama domain apa pun) sebagai tautan markdown `[Buka ...](/healthcare/...)` dan tampilkan path URL-nya bila pengguna meminta URL. Placeholder seperti `[PASIEN_1]`/`[NRM_1]` otomatis dipulihkan menjadi data asli untuk pengguna, jadi jangan pernah menyebut data disamarkan.',
            screenContext
                ? `\n--- KONTEKS LAYAR AKTIF ---\n${screenContext}\n--- AKHIR KONTEKS LAYAR AKTIF ---`
                : '',
        ]
            .filter(Boolean)
            .join(' ');

        const updateAssistant = (updater: (cur: ChatItem) => ChatItem) => {
            setItems((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
            );
        };

        try {
            const response = await fetch('/api/v1/ai/chat/stream', {
                method: 'POST',
                headers: aiHeaders(true),
                credentials: 'same-origin',
                signal: controller.signal,
                body: JSON.stringify({
                    session_id: overrideHistory
                        ? undefined
                        : (sessionId ?? undefined),
                    message: trimmed,
                    system_prompt: systemPrompt,
                    max_steps: 10,
                }),
            });

            if (response.status === 503) {
                setServiceStatus('unavailable');
                updateAssistant((cur) => ({
                    ...cur,
                    status: 'error',
                    error: t('Layanan CoMetta sedang tidak tersedia.'),
                }));
                return;
            }

            if (!response.ok || !response.body) {
                const detail = await response.text().catch(() => '');
                updateAssistant((cur) => ({
                    ...cur,
                    status: 'error',
                    error:
                        detail ||
                        t('Gagal memproses permintaan (HTTP {status}).', {
                            status: response.status,
                        }),
                }));
                return;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() ?? '';

                for (const line of lines) {
                    if (!line.startsWith('data:')) continue;
                    const raw = line.slice(5).trim();
                    if (!raw) continue;
                    const ev = parseEvent(raw);
                    if (!ev) continue;
                    const type = readString(ev, 'type');

                    if (type === 'session_started') {
                        const sid = readString(ev, 'session_id');
                        if (sid) setSessionId(sid);
                    } else if (type === 'text_delta') {
                        const delta = readString(ev, 'delta');
                        if (delta) {
                            updateAssistant((cur) => ({
                                ...cur,
                                text: cur.text + delta,
                            }));
                        }
                    } else if (type === 'tool_call_started') {
                        const callId =
                            readString(ev, 'call_id') || crypto.randomUUID();
                        const tool = readString(ev, 'tool');
                        if (tool) {
                            updateAssistant((cur) => ({
                                ...cur,
                                steps: [
                                    ...(cur.steps ?? []),
                                    { callId, tool, status: 'running' },
                                ],
                            }));
                        }
                    } else if (type === 'tool_call_completed') {
                        const callId = readString(ev, 'call_id');
                        const toolName = readString(ev, 'tool');
                        const ok = ev.ok !== false;
                        const durationMs = readNumber(ev, 'duration_ms');
                        if (
                            ok &&
                            toolName === 'suggest_medical_record_fields' &&
                            ev.output &&
                            typeof ev.output === 'object' &&
                            !Array.isArray(ev.output)
                        ) {
                            const outObj = Object.fromEntries(
                                Object.entries(ev.output),
                            );
                            const rawFields = outObj.fields;
                            if (
                                rawFields &&
                                typeof rawFields === 'object' &&
                                !Array.isArray(rawFields)
                            ) {
                                window.dispatchEvent(
                                    new CustomEvent(
                                        'metta:ai-fill-medical-record',
                                        {
                                            detail: {
                                                aiName:
                                                    readString(
                                                        outObj,
                                                        'ai_name',
                                                    ) || 'CoMetta',
                                                fields: rawFields,
                                            },
                                        },
                                    ),
                                );
                            }
                        } else if (
                            ok &&
                            toolName === 'suggest_complaint_snomed_codes' &&
                            ev.output &&
                            typeof ev.output === 'object' &&
                            !Array.isArray(ev.output)
                        ) {
                            const outObj = Object.fromEntries(
                                Object.entries(ev.output),
                            );
                            if (Array.isArray(outObj.items)) {
                                window.dispatchEvent(
                                    new CustomEvent(
                                        'metta:ai-fill-complaint-snomed',
                                        {
                                            detail: {
                                                aiName:
                                                    readString(
                                                        outObj,
                                                        'ai_name',
                                                    ) || 'CoMetta',
                                                mode:
                                                    outObj.mode === 'merge'
                                                        ? 'merge'
                                                        : 'replace',
                                                items: outObj.items,
                                            },
                                        },
                                    ),
                                );
                            }
                        } else if (
                            ok &&
                            toolName === 'suggest_diagnosis_icd10' &&
                            ev.output &&
                            typeof ev.output === 'object' &&
                            !Array.isArray(ev.output)
                        ) {
                            const outObj = Object.fromEntries(
                                Object.entries(ev.output),
                            );
                            if (Array.isArray(outObj.suggestions)) {
                                window.dispatchEvent(
                                    new CustomEvent(
                                        'metta:ai-suggest-diagnosis-icd10',
                                        {
                                            detail: {
                                                aiName:
                                                    readString(
                                                        outObj,
                                                        'ai_name',
                                                    ) || 'Asisten AI',
                                                suggestions: outObj.suggestions,
                                            },
                                        },
                                    ),
                                );
                            }
                        }
                        updateAssistant((cur) => ({
                            ...cur,
                            steps: (cur.steps ?? []).map((s) =>
                                s.callId === callId
                                    ? {
                                          ...s,
                                          status: ok ? 'done' : 'error',
                                          durationMs,
                                      }
                                    : s,
                            ),
                        }));
                    } else if (type === 'decision_required') {
                        const decision: PendingDecision = {
                            decisionId: readString(ev, 'decision_id'),
                            question: readString(ev, 'question'),
                            options: readDecisionOptions(ev.options),
                            allowOther: ev.allow_other !== false,
                        };
                        updateAssistant((cur) => ({ ...cur, decision }));
                    } else if (type === 'approval_required') {
                        const approval: PendingApproval = {
                            approvalId: readString(ev, 'approval_id'),
                            tool: readString(ev, 'tool'),
                            arguments: ev.arguments,
                            destructive: ev.destructive === true,
                        };
                        updateAssistant((cur) => ({ ...cur, approval }));
                    } else if (type === 'turn_completed') {
                        const finalText = readString(ev, 'final_text');
                        const durationMs = readNumber(ev, 'total_duration_ms');
                        const rawUsage = ev.usage;
                        let usage: UsageMeta | undefined;
                        if (
                            rawUsage &&
                            typeof rawUsage === 'object' &&
                            !Array.isArray(rawUsage)
                        ) {
                            const u = Object.fromEntries(
                                Object.entries(rawUsage),
                            );
                            const costVal = u.raw_cost_usd;
                            usage = {
                                totalTokens: readNumber(u, 'total_tokens'),
                                rawCostUsd:
                                    typeof costVal === 'number'
                                        ? costVal
                                        : null,
                                durationMs,
                            };
                        }
                        updateAssistant((cur) => ({
                            ...cur,
                            status: 'done',
                            text: finalText || cur.text,
                            usage,
                        }));
                    } else if (type === 'error') {
                        updateAssistant((cur) => ({
                            ...cur,
                            status: 'error',
                            error:
                                readString(ev, 'message') ||
                                t('Gagal memproses permintaan.'),
                        }));
                    }
                }
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                updateAssistant((cur) => ({
                    ...cur,
                    status: 'stopped',
                }));
            } else {
                updateAssistant((cur) => ({
                    ...cur,
                    status: 'error',
                    error:
                        err instanceof Error
                            ? err.message
                            : t('Koneksi ke asisten AI terputus.'),
                }));
            }
        } finally {
            abortRef.current = null;
            setBusy(false);
        }
    }

    function undoFrom(index: number): void {
        if (busy) stopGeneration();
        setItems((prev) => prev.slice(0, index));
        if (index === 0) setSessionId(null);
    }

    function editFrom(index: number, text: string): void {
        if (busy) stopGeneration();
        setItems((prev) => prev.slice(0, index));
        if (index === 0) setSessionId(null);
        setInput(text);
        textareaRef.current?.focus();
    }

    function retryAssistant(assistantIndex: number): void {
        if (busy) return;
        const prevUser = items[assistantIndex - 1];
        if (!prevUser || prevUser.role !== 'user') return;
        const prior = items.slice(0, assistantIndex - 1);
        void sendMessage(prevUser.text, prior);
    }

    async function copyText(id: string, text: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedId(id);
            window.setTimeout(() => {
                setCopiedId((cur) => (cur === id ? null : cur));
            }, 1500);
        } catch {
            // abaikan
        }
    }

    async function submitDecision(
        msgId: string,
        decisionId: string,
        selectedOptionId: string | null,
        otherText: string | null,
        label: string,
    ): Promise<void> {
        setItems((prev) =>
            prev.map((m) =>
                m.id === msgId && m.decision
                    ? { ...m, decision: { ...m.decision, resolved: label } }
                    : m,
            ),
        );
        setOtherDraft('');
        await fetch(`/api/v1/ai/decisions/${encodeURIComponent(decisionId)}`, {
            method: 'POST',
            headers: aiHeaders(true),
            credentials: 'same-origin',
            body: JSON.stringify({
                selected_option_id: selectedOptionId,
                other_text: otherText,
            }),
        });
    }

    async function submitApproval(
        msgId: string,
        approvalId: string,
        decision: 'approve' | 'reject',
    ): Promise<void> {
        setItems((prev) =>
            prev.map((m) =>
                m.id === msgId && m.approval
                    ? { ...m, approval: { ...m.approval, resolved: decision } }
                    : m,
            ),
        );
        await fetch(`/api/v1/ai/approvals/${encodeURIComponent(approvalId)}`, {
            method: 'POST',
            headers: aiHeaders(true),
            credentials: 'same-origin',
            body: JSON.stringify({ decision }),
        });
    }

    function onSubmit(event: FormEvent): void {
        event.preventDefault();
        if (busy) {
            stopGeneration();
            return;
        }
        void sendMessage(input);
    }

    function onTextareaKeyDown(
        event: KeyboardEvent<HTMLTextAreaElement>,
    ): void {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (!busy && input.trim()) {
                void sendMessage(input);
            }
        }
    }

    function resetChat(): void {
        if (busy) stopGeneration();
        setItems([]);
        setSessionId(null);
        setActiveView('chat');
        void fetchSessions();
    }

    async function submitFeedback(
        index: number,
        rating: FeedbackRating,
    ): Promise<void> {
        const target = items[index];
        if (
            !target ||
            target.role !== 'assistant' ||
            target.status !== 'done' ||
            !sessionId
        ) {
            return;
        }
        const messageKey =
            target.messageKey ?? assistantMessageKeyAt(items, index);
        const previousRating = target.feedback;
        if (previousRating === rating) return;

        let promptText: string | undefined;
        for (let i = index - 1; i >= 0; i -= 1) {
            const candidate = items[i];
            if (candidate?.role === 'user' && candidate.text.trim()) {
                promptText = candidate.text;
                break;
            }
        }

        if (promptText) {
            recordHabit({
                signal: rating === 'up' ? 'accept' : 'reject',
                rawText: promptText,
            });
        }
        setFeedbackPendingKey(target.id);
        setItems((prev) =>
            prev.map((m) =>
                m.id === target.id ? { ...m, messageKey, feedback: rating } : m,
            ),
        );
        try {
            const res = await fetch(
                `/api/v1/ai/sessions/${encodeURIComponent(sessionId)}/feedback`,
                {
                    method: 'POST',
                    headers: aiHeaders(true),
                    credentials: 'same-origin',
                    body: JSON.stringify({
                        message_key: messageKey,
                        rating,
                        prompt_text: promptText,
                        assistant_text: target.text,
                        screen_path: pathname,
                    }),
                },
            );
            if (!res.ok) {
                setItems((prev) =>
                    prev.map((m) =>
                        m.id === target.id
                            ? { ...m, feedback: previousRating }
                            : m,
                    ),
                );
            }
        } catch {
            setItems((prev) =>
                prev.map((m) =>
                    m.id === target.id ? { ...m, feedback: previousRating } : m,
                ),
            );
        } finally {
            setFeedbackPendingKey(null);
        }
    }

    async function deletePastSession(id: string): Promise<void> {
        setSessionActionId(id);
        try {
            const res = await fetch(
                `/api/v1/ai/sessions/${encodeURIComponent(id)}`,
                {
                    method: 'DELETE',
                    headers: aiHeaders(false),
                    credentials: 'same-origin',
                },
            );
            if (res.ok) {
                if (sessionId === id) {
                    setItems([]);
                    setSessionId(null);
                }
                await loadSessions();
            }
        } finally {
            setSessionActionId(null);
        }
    }

    async function reviewMemory(
        id: string,
        decision: 'approve' | 'reject',
    ): Promise<void> {
        setMemoryActionId(id);
        try {
            const params = new URLSearchParams({ tenant_id: tenantId });
            const res = await fetch(
                `/api/v1/ai/memories/${encodeURIComponent(id)}/review?${params.toString()}`,
                {
                    method: 'POST',
                    headers: aiHeaders(true),
                    credentials: 'same-origin',
                    body: JSON.stringify({ decision }),
                },
            );
            if (res.ok) await loadMemories();
        } finally {
            setMemoryActionId(null);
        }
    }

    async function removeMemory(id: string): Promise<void> {
        setMemoryActionId(id);
        try {
            const params = new URLSearchParams({ tenant_id: tenantId });
            const res = await fetch(
                `/api/v1/ai/memories/${encodeURIComponent(id)}?${params.toString()}`,
                {
                    method: 'DELETE',
                    headers: aiHeaders(false),
                    credentials: 'same-origin',
                },
            );
            if (res.ok) await loadMemories();
        } finally {
            setMemoryActionId(null);
        }
    }

    const pendingMemories = memories.filter((m) => m.status === 'pending');
    const approvedMemories = memories.filter((m) => m.status === 'approved');

    return (
        <aside
            aria-label={t('CoMetta')}
            style={{ width: `${width}px` }}
            className={cn(
                'relative flex h-full max-w-full shrink-0 flex-col border-l bg-background',
                'max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-xl',
                resizing && 'select-none',
            )}
        >
            <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('Ubah lebar panel CoMetta')}
                title={t('Geser untuk mengubah lebar (klik ganda untuk reset)')}
                onPointerDown={startResize}
                onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
                className={cn(
                    'absolute inset-y-0 -left-1 z-20 hidden w-2 cursor-col-resize transition-colors lg:block',
                    resizing ? 'bg-primary/40' : 'hover:bg-primary/25',
                )}
            />

            <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                    <Sparkles className="size-4 shrink-0 text-primary" />
                    <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                        <span className="truncate">{t('CoMetta')}</span>
                        <Badge
                            variant="secondary"
                            className="border-0 bg-emerald-500/15 px-1.5 py-0 text-[10px] font-semibold tracking-wider text-emerald-700 dark:text-emerald-300"
                        >
                            {t('BETA')}
                        </Badge>
                    </div>
                </div>
                <div className="flex items-center gap-0.5">
                    <Button
                        variant={
                            activeView === 'history' ? 'secondary' : 'ghost'
                        }
                        size="icon-sm"
                        title={t('Riwayat percakapan')}
                        aria-label={t('Riwayat percakapan')}
                        onClick={() =>
                            setActiveView((v) =>
                                v === 'history' ? 'chat' : 'history',
                            )
                        }
                    >
                        <History className="size-4" />
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant={
                                    activeView === 'memories'
                                        ? 'secondary'
                                        : 'ghost'
                                }
                                size="icon-sm"
                                className="relative"
                                title={t('Opsi lainnya')}
                                aria-label={t('Opsi lainnya')}
                            >
                                <MoreVertical className="size-4" />
                                {pendingMemories.length > 0 && (
                                    <span className="absolute top-1 right-1 size-2 rounded-full bg-amber-500" />
                                )}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuItem onClick={resetChat}>
                                <RotateCcw className="size-3.5" />
                                <span>{t('Percakapan baru')}</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() =>
                                    setActiveView((v) =>
                                        v === 'memories' ? 'chat' : 'memories',
                                    )
                                }
                            >
                                <Brain className="size-3.5" />
                                <span className="flex-1">
                                    {t('Memori & Persetujuan')}
                                </span>
                                {pendingMemories.length > 0 && (
                                    <Badge
                                        variant="secondary"
                                        className="ml-auto px-1.5 py-0 text-[10px]"
                                    >
                                        {pendingMemories.length}
                                    </Badge>
                                )}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={() => setReadScreen((v) => !v)}
                            >
                                {readScreen ? (
                                    <Eye className="size-3.5 text-primary" />
                                ) : (
                                    <EyeOff className="size-3.5" />
                                )}
                                <span>
                                    {readScreen
                                        ? t('Baca layar: Aktif')
                                        : t('Baca layar: Mati')}
                                </span>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        className="hidden lg:inline-flex"
                        title={
                            isExpanded
                                ? t('Perkecil panel CoMetta')
                                : t('Perbesar panel CoMetta')
                        }
                        aria-label={
                            isExpanded
                                ? t('Perkecil panel CoMetta')
                                : t('Perbesar panel CoMetta')
                        }
                        onClick={toggleExpand}
                    >
                        <ChevronsUpDown className="size-4 rotate-45" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t('Tutup CoMetta (Ctrl+I)')}
                        aria-label={t('Tutup CoMetta')}
                        onClick={onClose}
                    >
                        <X className="size-4" />
                    </Button>
                </div>
            </div>

            {serviceStatus === 'unavailable' && (
                <div className="mx-3 mt-3 flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs">
                    <WifiOff className="mt-0.5 size-4 shrink-0 text-destructive" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-medium text-foreground">
                            {t('CoMetta sedang tidak tersedia')}
                        </p>
                        <p className="text-muted-foreground">
                            {t(
                                'Layanan tidak merespons saat ini. Coba periksa ulang beberapa saat lagi.',
                            )}
                        </p>
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => void checkHealth()}
                        >
                            <RefreshCw className="size-3" />
                            <span>{t('Periksa ulang')}</span>
                        </Button>
                    </div>
                </div>
            )}

            {activeView === 'history' ? (
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <p className="text-xs font-semibold text-foreground">
                                {t('Riwayat Percakapan')}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {t(
                                    'Pilih percakapan sebelumnya untuk melihat atau melanjutkannya.',
                                )}
                            </p>
                        </div>
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            disabled={loadingSessions}
                            onClick={() => void loadSessions()}
                        >
                            <RefreshCw
                                className={cn(
                                    'size-3',
                                    loadingSessions && 'animate-spin',
                                )}
                            />
                            <span>{t('Muat')}</span>
                        </Button>
                    </div>
                    {pastSessions.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                            {loadingSessions
                                ? t('Memuat riwayat percakapan...')
                                : t('Belum ada riwayat percakapan tersimpan.')}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {pastSessions.map((s) => (
                                <div
                                    key={s.session_id}
                                    className={cn(
                                        'flex items-start justify-between gap-2 rounded-lg border p-2.5 text-xs transition-colors',
                                        sessionId === s.session_id
                                            ? 'border-primary/50 bg-primary/5'
                                            : 'hover:bg-muted/50',
                                    )}
                                >
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 text-left"
                                        onClick={() =>
                                            void openSession(s.session_id)
                                        }
                                    >
                                        <p className="line-clamp-2 font-medium text-foreground">
                                            {s.title}
                                        </p>
                                        <p className="mt-1 text-[11px] text-muted-foreground">
                                            {t('{count} pesan', {
                                                count: s.message_count,
                                            })}
                                            {s.updated_at_epoch_s
                                                ? ` · ${new Date(
                                                      s.updated_at_epoch_s *
                                                          1000,
                                                  ).toLocaleString(
                                                      formatRegion,
                                                      {
                                                          dateStyle: 'short',
                                                          timeStyle: 'short',
                                                      },
                                                  )}`
                                                : ''}
                                        </p>
                                    </button>
                                    <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                                        title={t('Hapus percakapan')}
                                        aria-label={t('Hapus percakapan')}
                                        disabled={
                                            sessionActionId === s.session_id
                                        }
                                        onClick={() =>
                                            void deletePastSession(s.session_id)
                                        }
                                    >
                                        <Trash2 className="size-3.5" />
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : activeView === 'memories' ? (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <p className="text-xs font-semibold text-foreground">
                                {t('Memori & Persetujuan')}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {t(
                                    'Aturan dan preferensi yang diusulkan asisten perlu persetujuan sebelum diterapkan.',
                                )}
                            </p>
                        </div>
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            disabled={loadingMemories}
                            onClick={() => void loadMemories()}
                        >
                            <RefreshCw
                                className={cn(
                                    'size-3',
                                    loadingMemories && 'animate-spin',
                                )}
                            />
                            <span>{t('Muat')}</span>
                        </Button>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                {t('Menunggu Persetujuan ({count})', {
                                    count: pendingMemories.length,
                                })}
                            </span>
                        </div>
                        {pendingMemories.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                                {t('Belum ada usulan memori baru.')}
                            </div>
                        ) : (
                            pendingMemories.map((m) => (
                                <div
                                    key={m.id}
                                    className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 text-xs"
                                >
                                    <div className="flex items-center gap-1.5">
                                        <Badge
                                            variant="secondary"
                                            className="text-[10px]"
                                        >
                                            {m.scope === 'tenant'
                                                ? t('Organisasi')
                                                : t('Pribadi')}
                                        </Badge>
                                        {m.category && (
                                            <span className="font-mono text-[10px] text-muted-foreground">
                                                {m.category}
                                            </span>
                                        )}
                                    </div>
                                    <p className="leading-relaxed text-foreground">
                                        {m.content}
                                    </p>
                                    <div className="flex items-center gap-1.5">
                                        <Button
                                            size="sm"
                                            className="h-7 gap-1 text-xs"
                                            disabled={memoryActionId === m.id}
                                            onClick={() =>
                                                void reviewMemory(
                                                    m.id,
                                                    'approve',
                                                )
                                            }
                                        >
                                            <Check className="size-3" />
                                            <span>{t('Setujui')}</span>
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-7 gap-1 text-xs"
                                            disabled={memoryActionId === m.id}
                                            onClick={() =>
                                                void reviewMemory(
                                                    m.id,
                                                    'reject',
                                                )
                                            }
                                        >
                                            <X className="size-3" />
                                            <span>{t('Tolak')}</span>
                                        </Button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    <div className="space-y-2">
                        <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                            {t('Memori Aktif ({count})', {
                                count: approvedMemories.length,
                            })}
                        </span>
                        {approvedMemories.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                                {t('Belum ada memori aktif.')}
                            </div>
                        ) : (
                            approvedMemories.map((m) => (
                                <div
                                    key={m.id}
                                    className="flex items-start justify-between gap-2 rounded-lg border bg-card p-2.5 text-xs"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex items-center gap-1.5">
                                            <Badge
                                                variant="outline"
                                                className="text-[10px]"
                                            >
                                                {m.scope === 'tenant'
                                                    ? t('Organisasi')
                                                    : t('Pribadi')}
                                            </Badge>
                                            {m.category && (
                                                <span className="font-mono text-[10px] text-muted-foreground">
                                                    {m.category}
                                                </span>
                                            )}
                                        </div>
                                        <p className="leading-relaxed text-foreground">
                                            {m.content}
                                        </p>
                                    </div>
                                    <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        className="shrink-0 text-muted-foreground hover:text-destructive"
                                        title={t('Hapus memori')}
                                        aria-label={t('Hapus memori')}
                                        disabled={memoryActionId === m.id}
                                        onClick={() => void removeMemory(m.id)}
                                    >
                                        <Trash2 className="size-3.5" />
                                    </Button>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            ) : (
                <div
                    ref={scrollContainerRef}
                    onScroll={(e) => {
                        const el = e.currentTarget;
                        stickToBottomRef.current =
                            el.scrollHeight - el.scrollTop - el.clientHeight <
                            80;
                    }}
                    className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3"
                >
                    {items.length === 0 ? (
                        <div className="flex min-h-full flex-col justify-between gap-4">
                            <div className="space-y-5">
                                {latestSession && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            void openSession(
                                                latestSession.session_id,
                                            )
                                        }
                                        className="flex w-full items-center gap-3 rounded-xl bg-muted/65 px-3.5 py-2.5 text-left transition-colors hover:bg-muted"
                                    >
                                        <History className="size-4 shrink-0 text-primary" />
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-medium text-primary">
                                                {t('Lanjutkan chat terakhir')}
                                            </p>
                                            <p className="truncate text-xs text-foreground/85">
                                                {latestSession.title}
                                            </p>
                                        </div>
                                    </button>
                                )}
                                <div className="space-y-2.5 px-1 pt-2">
                                    <CoMettaLogo className="size-11" />
                                    <h2 className="bg-gradient-to-r from-sky-600 to-blue-600 bg-clip-text text-[22px] leading-tight font-medium tracking-tight text-transparent dark:from-sky-400 dark:to-blue-400">
                                        {t('Hai {name}', {
                                            name: greetingName,
                                        })}
                                    </h2>
                                </div>
                            </div>

                            <div className="relative flex flex-col items-end gap-2 pt-2">
                                {suggestedPrompts.map((q) => (
                                    <button
                                        key={q}
                                        type="button"
                                        disabled={
                                            serviceStatus === 'unavailable'
                                        }
                                        onClick={() => void sendMessage(q)}
                                        className="max-w-[88%] rounded-2xl bg-muted/70 px-3.5 py-2 text-left text-xs leading-snug text-foreground/90 transition-colors hover:bg-muted disabled:opacity-50"
                                    >
                                        {q}
                                    </button>
                                ))}
                                <div className="pointer-events-none sticky bottom-0 -mx-1 h-4 w-full bg-gradient-to-t from-background to-transparent" />
                            </div>
                        </div>
                    ) : (
                        items.map((item, idx) => (
                            <div
                                key={item.id}
                                className={cn(
                                    'group flex flex-col gap-1 text-sm',
                                    item.role === 'user'
                                        ? 'items-end'
                                        : 'items-start',
                                )}
                            >
                                {item.role === 'user' ? (
                                    <>
                                        <div className="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-[13px] text-primary-foreground">
                                            {item.text}
                                        </div>
                                        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
                                                onClick={() =>
                                                    editFrom(idx, item.text)
                                                }
                                            >
                                                <Pencil className="size-3" />
                                                <span>{t('Ubah')}</span>
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
                                                onClick={() => undoFrom(idx)}
                                            >
                                                <Undo2 className="size-3" />
                                                <span>{t('Urungkan')}</span>
                                            </Button>
                                        </div>
                                    </>
                                ) : (
                                    <div className="w-full space-y-2 text-foreground">
                                        <ProcessAccordion
                                            steps={item.steps ?? []}
                                            streaming={
                                                item.status === 'streaming'
                                            }
                                            startedAt={item.startedAt}
                                            durationMs={item.usage?.durationMs}
                                        />

                                        {item.decision &&
                                            (() => {
                                                const decision = item.decision;
                                                return (
                                                    <div className="space-y-2 rounded-lg border bg-muted/40 p-2.5">
                                                        <p className="text-xs font-medium">
                                                            {decision.question}
                                                        </p>
                                                        {decision.resolved ? (
                                                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                                <Check className="size-3.5 text-primary" />
                                                                <span>
                                                                    {t(
                                                                        'Dipilih: {value}',
                                                                        {
                                                                            value: decision.resolved,
                                                                        },
                                                                    )}
                                                                </span>
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-1.5">
                                                                {decision.options.map(
                                                                    (
                                                                        opt,
                                                                        index,
                                                                    ) => (
                                                                        <Button
                                                                            key={
                                                                                opt.id
                                                                            }
                                                                            variant="outline"
                                                                            size="sm"
                                                                            className="h-auto w-full justify-start py-1.5 text-left text-xs whitespace-normal"
                                                                            onClick={() =>
                                                                                void submitDecision(
                                                                                    item.id,
                                                                                    decision.decisionId,
                                                                                    opt.id,
                                                                                    null,
                                                                                    opt.label,
                                                                                )
                                                                            }
                                                                        >
                                                                            <span className="mr-1.5 font-mono text-muted-foreground">
                                                                                {`${index + 1}.`}
                                                                            </span>
                                                                            <span>
                                                                                {
                                                                                    opt.label
                                                                                }
                                                                            </span>
                                                                        </Button>
                                                                    ),
                                                                )}
                                                                {decision.allowOther && (
                                                                    <div className="flex gap-1 pt-1">
                                                                        <Input
                                                                            value={
                                                                                otherDraft
                                                                            }
                                                                            onChange={(
                                                                                e,
                                                                            ) =>
                                                                                setOtherDraft(
                                                                                    e
                                                                                        .target
                                                                                        .value,
                                                                                )
                                                                            }
                                                                            placeholder={t(
                                                                                'Lainnya…',
                                                                            )}
                                                                            className="h-7 text-xs"
                                                                        />
                                                                        <Button
                                                                            size="sm"
                                                                            variant="secondary"
                                                                            className="h-7 px-2 text-xs"
                                                                            disabled={
                                                                                !otherDraft.trim()
                                                                            }
                                                                            onClick={() =>
                                                                                void submitDecision(
                                                                                    item.id,
                                                                                    decision.decisionId,
                                                                                    null,
                                                                                    otherDraft.trim(),
                                                                                    otherDraft.trim(),
                                                                                )
                                                                            }
                                                                        >
                                                                            {t(
                                                                                'Kirim',
                                                                            )}
                                                                        </Button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

                                        {item.approval &&
                                            (() => {
                                                const approval = item.approval;
                                                return (
                                                    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
                                                        <p className="text-xs font-medium">
                                                            {t(
                                                                'Konfirmasi aksi:',
                                                            )}{' '}
                                                            <span className="font-mono">
                                                                {approval.tool}
                                                            </span>
                                                        </p>
                                                        <pre className="overflow-x-auto rounded bg-muted p-1.5 font-mono text-[11px]">
                                                            {JSON.stringify(
                                                                approval.arguments,
                                                                null,
                                                                2,
                                                            )}
                                                        </pre>
                                                        {approval.resolved ? (
                                                            <p className="text-xs text-muted-foreground">
                                                                {t(
                                                                    'Keputusan: {value}',
                                                                    {
                                                                        value:
                                                                            approval.resolved ===
                                                                            'approve'
                                                                                ? t(
                                                                                      'Disetujui',
                                                                                  )
                                                                                : t(
                                                                                      'Ditolak',
                                                                                  ),
                                                                    },
                                                                )}
                                                            </p>
                                                        ) : (
                                                            <div className="flex gap-2">
                                                                <Button
                                                                    size="sm"
                                                                    className="h-7 text-xs"
                                                                    onClick={() =>
                                                                        void submitApproval(
                                                                            item.id,
                                                                            approval.approvalId,
                                                                            'approve',
                                                                        )
                                                                    }
                                                                >
                                                                    {t(
                                                                        'Setujui',
                                                                    )}
                                                                </Button>
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    className="h-7 text-xs"
                                                                    onClick={() =>
                                                                        void submitApproval(
                                                                            item.id,
                                                                            approval.approvalId,
                                                                            'reject',
                                                                        )
                                                                    }
                                                                >
                                                                    {t('Tolak')}
                                                                </Button>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

                                        {item.status === 'error' ? (
                                            <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-xs">
                                                <div className="flex items-start gap-2 text-destructive">
                                                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                                                    <span>
                                                        {item.error ||
                                                            t(
                                                                'Terjadi kesalahan saat memproses permintaan.',
                                                            )}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        className="h-7 gap-1 text-xs"
                                                        onClick={() =>
                                                            retryAssistant(idx)
                                                        }
                                                    >
                                                        <RefreshCw className="size-3" />
                                                        <span>
                                                            {t('Coba lagi')}
                                                        </span>
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        className="h-7 gap-1 text-xs"
                                                        onClick={() =>
                                                            undoFrom(
                                                                Math.max(
                                                                    0,
                                                                    idx - 1,
                                                                ),
                                                            )
                                                        }
                                                    >
                                                        <Undo2 className="size-3" />
                                                        <span>
                                                            {t('Urungkan')}
                                                        </span>
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : item.text ? (
                                            <MarkdownContent text={item.text} />
                                        ) : null}

                                        {item.status === 'stopped' && (
                                            <div className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
                                                <span>
                                                    {t(
                                                        'Dihentikan oleh pengguna',
                                                    )}
                                                </span>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="h-6 gap-1 px-2 text-xs"
                                                    onClick={() =>
                                                        retryAssistant(idx)
                                                    }
                                                >
                                                    <RefreshCw className="size-3" />
                                                    <span>
                                                        {t('Coba lagi')}
                                                    </span>
                                                </Button>
                                            </div>
                                        )}

                                        {item.status === 'done' && (
                                            <div className="flex items-center justify-end gap-0.5 pt-1">
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={t(
                                                        'Jawaban membantu',
                                                    )}
                                                    aria-pressed={
                                                        item.feedback === 'up'
                                                    }
                                                    title={t(
                                                        'Bagus / membantu',
                                                    )}
                                                    disabled={
                                                        !sessionId ||
                                                        feedbackPendingKey ===
                                                            item.id
                                                    }
                                                    className={cn(
                                                        'size-7 rounded-full text-muted-foreground hover:text-foreground',
                                                        item.feedback ===
                                                            'up' &&
                                                            'bg-emerald-500/12 text-emerald-600 hover:bg-emerald-500/20 hover:text-emerald-700 dark:text-emerald-400',
                                                    )}
                                                    onClick={() =>
                                                        void submitFeedback(
                                                            idx,
                                                            'up',
                                                        )
                                                    }
                                                >
                                                    <ThumbsUp className="size-3.5" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={t(
                                                        'Jawaban kurang sesuai',
                                                    )}
                                                    aria-pressed={
                                                        item.feedback === 'down'
                                                    }
                                                    title={t('Kurang sesuai')}
                                                    disabled={
                                                        !sessionId ||
                                                        feedbackPendingKey ===
                                                            item.id
                                                    }
                                                    className={cn(
                                                        'size-7 rounded-full text-muted-foreground hover:text-foreground',
                                                        item.feedback ===
                                                            'down' &&
                                                            'bg-rose-500/12 text-rose-600 hover:bg-rose-500/20 hover:text-rose-700 dark:text-rose-400',
                                                    )}
                                                    onClick={() =>
                                                        void submitFeedback(
                                                            idx,
                                                            'down',
                                                        )
                                                    }
                                                >
                                                    <ThumbsDown className="size-3.5" />
                                                </Button>
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger
                                                        asChild
                                                    >
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={t(
                                                                'Tindakan hasil',
                                                            )}
                                                            title={t(
                                                                'Tindakan lainnya',
                                                            )}
                                                            className="size-7 rounded-full text-muted-foreground hover:text-foreground"
                                                        >
                                                            <MoreVertical className="size-3.5" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent
                                                        align="end"
                                                        className="w-48"
                                                    >
                                                        <DropdownMenuItem
                                                            onClick={() =>
                                                                void copyText(
                                                                    item.id,
                                                                    item.text,
                                                                )
                                                            }
                                                        >
                                                            {copiedId ===
                                                            item.id ? (
                                                                <Check className="size-3.5 text-success" />
                                                            ) : (
                                                                <Copy className="size-3.5" />
                                                            )}
                                                            <span>
                                                                {copiedId ===
                                                                item.id
                                                                    ? t(
                                                                          'Tersalin',
                                                                      )
                                                                    : t(
                                                                          'Salin teks',
                                                                      )}
                                                            </span>
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem
                                                            disabled={busy}
                                                            onClick={() =>
                                                                retryAssistant(
                                                                    idx,
                                                                )
                                                            }
                                                        >
                                                            <RefreshCw className="size-3.5" />
                                                            <span>
                                                                {t('Coba lagi')}
                                                            </span>
                                                        </DropdownMenuItem>
                                                        {item.usage && (
                                                            <>
                                                                <DropdownMenuSeparator />
                                                                <DropdownMenuLabel className="font-mono text-[10px] font-normal text-muted-foreground">
                                                                    {`${item.usage.totalTokens} tok${
                                                                        item
                                                                            .usage
                                                                            .rawCostUsd !==
                                                                        null
                                                                            ? ` · ${formatUsd(item.usage.rawCostUsd)}`
                                                                            : ''
                                                                    } · ${(item.usage.durationMs / 1000).toFixed(1)}s`}
                                                                </DropdownMenuLabel>
                                                            </>
                                                        )}
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                    <div ref={listEndRef} />
                </div>
            )}

            {activeView === 'chat' && (
                <div className="px-3.5 pt-1.5 pb-3">
                    <form
                        noValidate
                        onSubmit={onSubmit}
                        className="flex items-center gap-2"
                    >
                        <div className="flex flex-1 items-center rounded-[24px] border bg-background px-3.5 py-1 transition-shadow focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                            <textarea
                                ref={textareaRef}
                                rows={1}
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={onTextareaKeyDown}
                                placeholder={
                                    serviceStatus === 'unavailable'
                                        ? t('CoMetta tidak tersedia…')
                                        : t('Tulis pesan…')
                                }
                                disabled={serviceStatus === 'unavailable'}
                                className="max-h-32 min-h-8 w-full resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
                            />
                        </div>
                        {busy ? (
                            <Button
                                type="button"
                                size="icon"
                                variant="destructive"
                                aria-label={t('Hentikan respons')}
                                title={t('Hentikan (Stop)')}
                                onClick={stopGeneration}
                                className="size-9 shrink-0 rounded-full"
                            >
                                <Square className="size-3.5 fill-current" />
                            </Button>
                        ) : (
                            <Button
                                type="submit"
                                size="icon"
                                variant="ghost"
                                disabled={
                                    !input.trim() ||
                                    serviceStatus === 'unavailable'
                                }
                                aria-label={t('Kirim pesan')}
                                title={t('Kirim (Enter)')}
                                className={cn(
                                    'size-9 shrink-0 rounded-full',
                                    input.trim() &&
                                        serviceStatus !== 'unavailable'
                                        ? 'text-primary hover:bg-primary/10'
                                        : 'text-muted-foreground',
                                )}
                            >
                                <SendHorizontal className="size-4" />
                            </Button>
                        )}
                    </form>
                </div>
            )}
        </aside>
    );
}
