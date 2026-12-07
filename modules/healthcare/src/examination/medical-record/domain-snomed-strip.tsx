import { ArrowRight, Pencil, Sparkles, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@core/platform/shell/index.ts';
import type {
    ClinicalDomainSnomedItem,
    CrossFieldSuggestion,
    DomainSnomedSourceField,
    SnomedClinicalDomain,
    SnomedFindingCandidate,
} from '../../clinical/snomed/snomed.schema.ts';

type DomainSyncMeta = {
    source: 'auto' | 'ai';
    aiName?: string;
    previous?: ClinicalDomainSnomedItem[];
    loading: boolean;
};

type PickerState = {
    target: ClinicalDomainSnomedItem;
    query: string;
    loading: boolean;
    candidates: SnomedFindingCandidate[];
};

function isLiteralSubstring(sourceText: string, span: string): boolean {
    const cleanSource = sourceText.toLowerCase().replace(/\s+/g, ' ').trim();
    const cleanSpan = span.toLowerCase().replace(/\s+/g, ' ').trim();
    return cleanSpan.length > 0 && cleanSource.includes(cleanSpan);
}

function reconcileDomainItems(
    existing: ClinicalDomainSnomedItem[],
    incoming: ClinicalDomainSnomedItem[],
    fieldText: string,
    sourceField: DomainSnomedSourceField,
): ClinicalDomainSnomedItem[] {
    const preserved = existing.filter(
        (item) =>
            item.status === 'matched' &&
            Boolean(item.snomed_code) &&
            (item.method === 'manual_clinician' ||
                item.method === 'closed_pool_llm') &&
            isLiteralSubstring(fieldText, item.source_span),
    );
    const seen = new Set(
        preserved.map((item) => `${item.snomed_code}:${item.assertion}`),
    );
    const merged: ClinicalDomainSnomedItem[] = [...preserved];
    for (const raw of incoming) {
        const item: ClinicalDomainSnomedItem = {
            ...raw,
            source_field: sourceField,
        };
        if (item.status === 'matched' && item.snomed_code) {
            const key = `${item.snomed_code}:${item.assertion}`;
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(item);
        } else {
            merged.push(item);
        }
    }
    return merged;
}

export function CrossFieldSuggestionList({
    suggestions,
    disabled,
    onApply,
    onDismiss,
}: {
    suggestions: CrossFieldSuggestion[];
    disabled: boolean;
    onApply: (suggestion: CrossFieldSuggestion) => void;
    onDismiss: (suggestion: CrossFieldSuggestion) => void;
}): ReactNode {
    if (disabled || suggestions.length === 0) return null;
    return (
        <div className="space-y-1 pt-1">
            {suggestions.map((s) => {
                const rawSpan = s.source_span
                    .trim()
                    .replace(
                        /^(?:(?:klg\s+)?(?:pasien|pasein|px|os|ibu|bapak|anak)\s+)?(?:(?:dtg|datang\w*)\s+)?(?:(?:dengan\s+keluhan|dikeluhkan|keluhan|untuk|utk|dg|dgn)\s+)?/i,
                        '',
                    )
                    .replace(/^(?:dan\s+|serta\s+)/i, '')
                    .trim();
                const displayLabel =
                    (s.target_panel === 'plan' ||
                        s.target_panel === 'education') &&
                    rawSpan &&
                    (rawSpan.split(/\s+/).length >= 2 ||
                        /(?:rs\w*|rumah\s+sakit|poli|sp\.|dr\.|klinik|puskesmas)/i.test(
                            rawSpan,
                        ))
                        ? rawSpan
                        : s.term_id;
                return (
                    <div
                        key={`${s.target_panel}:${s.snomed_code}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] text-foreground"
                    >
                        <span className="inline-flex items-center gap-1.5">
                            <ArrowRight className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span>
                                Terdeteksi <strong>{displayLabel}</strong>{' '}
                                <code className="font-mono text-[10px] text-muted-foreground">
                                    ({s.snomed_code})
                                </code>{' '}
                                lebih tepat dicatat di{' '}
                                <strong>{s.target_label}</strong>.
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => onApply(s)}
                                className="rounded bg-primary px-2 py-0.5 font-medium text-primary-foreground hover:opacity-90"
                            >
                                Pindahkan ke {s.target_label}
                            </button>
                            <button
                                type="button"
                                aria-label={`Abaikan saran ${displayLabel}`}
                                onClick={() => onDismiss(s)}
                                className="rounded p-0.5 text-muted-foreground hover:bg-background/70"
                            >
                                <X className="size-3" />
                            </button>
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

export function DomainSnomedStrip({
    domain,
    sourceField,
    text,
    items,
    disabled,
    hideNarrationOnly = false,
    onChangeItems,
    onApplySuggestion,
}: {
    domain: SnomedClinicalDomain;
    sourceField: DomainSnomedSourceField;
    text: string;
    items: ClinicalDomainSnomedItem[];
    disabled: boolean;
    hideNarrationOnly?: boolean;
    onChangeItems: (next: ClinicalDomainSnomedItem[]) => void;
    onApplySuggestion?: (suggestion: CrossFieldSuggestion) => void;
}): ReactNode {
    const [meta, setMeta] = useState<DomainSyncMeta>({
        source: 'auto',
        loading: false,
    });
    const [suggestions, setSuggestions] = useState<CrossFieldSuggestion[]>([]);
    const [picker, setPicker] = useState<PickerState | null>(null);
    const itemsRef = useRef(items);
    itemsRef.current = items;
    const onChangeRef = useRef(onChangeItems);
    onChangeRef.current = onChangeItems;
    const lastMappedTextRef = useRef(text);

    useEffect(() => {
        if (disabled) return;
        if (
            text === lastMappedTextRef.current &&
            (itemsRef.current.length > 0 || !text.trim())
        ) {
            return;
        }
        let cancelled = false;
        let aiTimer: number | undefined;

        if (!text.trim()) {
            const clearTimer = window.setTimeout(() => {
                if (cancelled) return;
                lastMappedTextRef.current = text;
                onChangeRef.current([]);
                setSuggestions([]);
                setMeta({ source: 'auto', loading: false });
            }, 0);
            return () => {
                cancelled = true;
                window.clearTimeout(clearTimer);
            };
        }

        const timer = window.setTimeout(async () => {
            setMeta((prev) => ({ ...prev, loading: true }));
            try {
                const res = await api.healthcareSnomedMapDomain({
                    body: { domain, source_field: sourceField, text },
                });
                if (cancelled) return;
                lastMappedTextRef.current = text;
                const reconciled = reconcileDomainItems(
                    itemsRef.current,
                    res.body.items,
                    text,
                    sourceField,
                );
                onChangeRef.current(reconciled);
                setSuggestions(res.body.suggestions ?? []);

                if (!res.body.needs_ai) {
                    setMeta({ source: 'auto', loading: false });
                    return;
                }

                setMeta({
                    source: 'auto',
                    loading: true,
                    aiName: 'Asisten AI',
                });
                aiTimer = window.setTimeout(async () => {
                    try {
                        const aiRes = await api.healthcareSnomedMapDomainAi({
                            body: { domain, source_field: sourceField, text },
                        });
                        if (cancelled) return;
                        if (aiRes.body.source === 'ai') {
                            const manualOnly = itemsRef.current.filter(
                                (item) => item.method === 'manual_clinician',
                            );
                            const finalItems = reconcileDomainItems(
                                manualOnly,
                                aiRes.body.items,
                                text,
                                sourceField,
                            );
                            onChangeRef.current(finalItems);
                            setMeta({
                                source: 'ai',
                                aiName: 'Asisten AI',
                                previous: reconciled,
                                loading: false,
                            });
                        } else {
                            setMeta({ source: 'auto', loading: false });
                        }
                    } catch {
                        if (!cancelled) {
                            setMeta({ source: 'auto', loading: false });
                        }
                    }
                }, 700);
            } catch {
                if (!cancelled) {
                    setMeta((prev) => ({ ...prev, loading: false }));
                }
            }
        }, 450);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            if (aiTimer !== undefined) window.clearTimeout(aiTimer);
        };
    }, [disabled, domain, sourceField, text]);

    const searchPicker = async (
        target: ClinicalDomainSnomedItem,
        query: string,
        seedSearchQuery?: string,
    ) => {
        const effectiveQuery = (seedSearchQuery ?? query).trim();
        setPicker({
            target,
            query,
            loading: Boolean(effectiveQuery),
            candidates: picker?.candidates ?? [],
        });
        try {
            if (!effectiveQuery) {
                setPicker({ target, query, loading: false, candidates: [] });
                return;
            }
            const res =
                domain === 'allergy_substance'
                    ? await api.healthcareSnomedSubstanceSearch({
                          query: { q: effectiveQuery, limit: '8' },
                      })
                    : domain === 'education'
                      ? await api.healthcareSnomedProcedureSearch({
                            query: { q: effectiveQuery, limit: '8' },
                        })
                      : domain === 'body_structure'
                        ? await api.healthcareSnomedBodyStructureSearch({
                              query: { q: effectiveQuery, limit: '8' },
                          })
                        : await api.healthcareSnomedFindingSearch({
                              query: { q: effectiveQuery, limit: '8' },
                          });
            setPicker((cur) =>
                cur && cur.target === target && cur.query === query
                    ? {
                          target,
                          query,
                          loading: false,
                          candidates: res.body.candidates,
                      }
                    : cur,
            );
        } catch {
            setPicker({ target, query, loading: false, candidates: [] });
        }
    };

    const applyManualCode = (
        target: ClinicalDomainSnomedItem,
        cand: { kode: string; preferred_term: string },
    ) => {
        const next = items.map((item) =>
            item === target
                ? {
                      ...item,
                      status: 'matched' as const,
                      snomed_code: cand.kode,
                      snomed_display: cand.preferred_term,
                      reason: null,
                      method: 'manual_clinician' as const,
                      candidates: undefined,
                  }
                : item,
        );
        onChangeItems(next);
        setPicker(null);
    };

    const removeItem = (target: ClinicalDomainSnomedItem) => {
        onChangeItems(items.filter((item) => item !== target));
    };

    const visibleItems = hideNarrationOnly
        ? items.filter(
              (item) =>
                  item.status !== 'narrative_only' &&
                  !(
                      item.status === 'needs_review' &&
                      (item.candidates?.length ?? 0) === 0
                  ),
          )
        : items;

    if (!text.trim() && visibleItems.length === 0) return null;
    if (
        hideNarrationOnly &&
        !meta.loading &&
        visibleItems.length === 0 &&
        suggestions.length === 0
    ) {
        return null;
    }

    const placeholder =
        domain === 'allergy_substance'
            ? 'Cari zat Inggris / kode SNOMED (mis. shrimp, pork, amoxicillin)…'
            : domain === 'education'
              ? 'Cari edukasi / rencana Inggris / kode SNOMED (mis. medication education, wound care)…'
              : domain === 'body_structure'
                ? 'Cari lokasi anatomi Inggris / kode SNOMED (mis. right knee structure, head structure)…'
                : domain === 'allergy_reaction'
                  ? 'Cari reaksi alergi Inggris / kode SNOMED (mis. urticaria, itching, lip swelling)…'
                  : 'Cari kondisi Inggris / kode SNOMED (mis. hypertension, ischemic stroke)…';

    return (
        <div className="space-y-1.5 pt-1" data-snomed-field={sourceField}>
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                    <Sparkles className="size-3 text-primary" />
                    <span>
                        {meta.loading
                            ? meta.aiName
                                ? 'Memetakan kode SNOMED CT dengan AI…'
                                : 'Memetakan kode SNOMED CT…'
                            : meta.source === 'ai'
                              ? `SNOMED CT · Dipetakan oleh ${meta.aiName ?? 'Asisten AI'}`
                              : 'SNOMED CT · Terpetakan otomatis'}
                    </span>
                </span>
                {meta.source === 'ai' && meta.previous && (
                    <button
                        type="button"
                        onClick={() => {
                            onChangeItems(meta.previous ?? []);
                            setMeta({ source: 'auto', loading: false });
                        }}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                        <Undo2 className="size-3" />
                        <span>Undo</span>
                    </button>
                )}
            </div>
            {visibleItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {visibleItems.map((item, idx) => {
                        const polarityLabel =
                            sourceField === 'history_family'
                                ? item.assertion === 'absent'
                                    ? 'Disangkal'
                                    : 'Riwayat keluarga'
                                : sourceField === 'history_past'
                                  ? item.assertion === 'absent'
                                      ? 'Disangkal'
                                      : item.assertion === 'resolved'
                                        ? 'Riwayat lampau'
                                        : 'Kronis / Aktif'
                                  : item.assertion === 'absent'
                                    ? 'Disangkal'
                                    : item.assertion === 'resolved'
                                      ? 'Riwayat lampau'
                                      : item.assertion === 'uncertain'
                                        ? 'Curiga'
                                        : 'Ada';
                        const isMatched =
                            item.status === 'matched' && item.snomed_code;
                        const isNeedsReview = item.status === 'needs_review';
                        const reviewCandidates = item.candidates ?? [];
                        return (
                            <span
                                key={`${sourceField}-${item.snomed_code ?? item.term_id}-${item.assertion}-${idx}`}
                                title={item.reason ?? item.source_span}
                                className={
                                    isMatched
                                        ? item.assertion === 'absent'
                                            ? 'inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-foreground'
                                            : item.assertion === 'resolved'
                                              ? 'inline-flex items-center gap-1.5 rounded-md border border-emerald-600/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-foreground'
                                              : 'inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-foreground'
                                        : isNeedsReview
                                          ? 'inline-flex flex-wrap items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[11px] text-foreground'
                                          : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground'
                                }
                            >
                                {isMatched ? (
                                    <>
                                        <code className="font-mono font-semibold text-primary">
                                            {item.snomed_code}
                                        </code>
                                        <span>{item.snomed_display}</span>
                                        <span className="text-muted-foreground">
                                            ({item.term_id} · {polarityLabel})
                                        </span>
                                        {!disabled && (
                                            <button
                                                type="button"
                                                aria-label={`Ubah kode ${item.snomed_code}`}
                                                title="Ubah kode SNOMED CT"
                                                onClick={() =>
                                                    void searchPicker(
                                                        item,
                                                        '',
                                                        item.snomed_display ??
                                                            item.candidates?.[0]
                                                                ?.preferred_term ??
                                                            '',
                                                    )
                                                }
                                                className="ml-0.5 rounded p-0.5 text-muted-foreground hover:bg-background/70 hover:text-primary"
                                            >
                                                <Pencil className="size-3" />
                                            </button>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <span className="font-medium">
                                            {item.term_id}
                                        </span>
                                        <span className="text-muted-foreground">
                                            ·{' '}
                                            {item.assertion !== 'present'
                                                ? `${polarityLabel} · `
                                                : ''}
                                            {isNeedsReview
                                                ? 'Perlu pilihan nakes'
                                                : 'Narasi saja'}
                                        </span>
                                        {!disabled &&
                                            isNeedsReview &&
                                            reviewCandidates.length > 0 && (
                                                <span className="inline-flex flex-wrap items-center gap-1">
                                                    {reviewCandidates.map(
                                                        (cand) => (
                                                            <button
                                                                key={cand.kode}
                                                                type="button"
                                                                title={`${cand.kode} · ${cand.preferred_term}`}
                                                                onClick={() =>
                                                                    applyManualCode(
                                                                        item,
                                                                        cand,
                                                                    )
                                                                }
                                                                className="inline-flex items-center gap-1 rounded border border-amber-600/35 bg-background px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:border-primary hover:bg-primary/10"
                                                            >
                                                                <code className="font-mono text-[10px] text-primary">
                                                                    {cand.kode}
                                                                </code>
                                                                <span>
                                                                    {cand.label_id &&
                                                                    cand.label_id !==
                                                                        cand.kode &&
                                                                    !/^\d+$/.test(
                                                                        cand.label_id,
                                                                    )
                                                                        ? cand.label_id
                                                                        : cand.preferred_term}
                                                                </span>
                                                            </button>
                                                        ),
                                                    )}
                                                </span>
                                            )}
                                        {!disabled && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void searchPicker(
                                                        item,
                                                        '',
                                                        reviewCandidates[0]
                                                            ?.preferred_term ||
                                                            item.term_id,
                                                    )
                                                }
                                                className="ml-0.5 rounded px-1 font-medium text-primary hover:bg-background/70"
                                            >
                                                {isNeedsReview &&
                                                reviewCandidates.length > 0
                                                    ? 'Cari lain…'
                                                    : '+ Kode'}
                                            </button>
                                        )}
                                    </>
                                )}
                                {!disabled && (
                                    <button
                                        type="button"
                                        aria-label={`Hapus kode ${item.snomed_code ?? item.term_id}`}
                                        onClick={() => removeItem(item)}
                                        className="ml-0.5 rounded p-0.5 hover:bg-background/70"
                                    >
                                        <X className="size-3" />
                                    </button>
                                )}
                            </span>
                        );
                    })}
                </div>
            )}
            {!disabled && picker && (
                <div className="rounded-md border border-border bg-background p-2 text-xs shadow-xs">
                    <div className="flex items-center gap-1.5">
                        <input
                            type="text"
                            autoFocus
                            value={picker.query}
                            onChange={(e) =>
                                void searchPicker(picker.target, e.target.value)
                            }
                            placeholder={placeholder}
                            className="h-7 flex-1 rounded border border-input bg-background px-2 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => setPicker(null)}
                            className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted"
                        >
                            Tutup
                        </button>
                    </div>
                    <div className="mt-1.5 space-y-1">
                        {picker.loading ? (
                            <div className="text-[11px] text-muted-foreground">
                                Mencari di katalog SNOMED CT…
                            </div>
                        ) : picker.candidates.length === 0 ? (
                            <div className="text-[11px] text-muted-foreground">
                                Ketik istilah medis Inggris atau kode SNOMED.
                            </div>
                        ) : (
                            picker.candidates.map((cand) => (
                                <button
                                    key={cand.kode}
                                    type="button"
                                    onClick={() =>
                                        applyManualCode(picker.target, cand)
                                    }
                                    className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] hover:bg-primary/10"
                                >
                                    <code className="font-mono font-semibold text-primary">
                                        {cand.kode}
                                    </code>
                                    <span className="truncate">
                                        {cand.preferred_term}
                                    </span>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
            {onApplySuggestion && (
                <CrossFieldSuggestionList
                    suggestions={suggestions}
                    disabled={disabled}
                    onApply={(s) => {
                        onApplySuggestion(s);
                        setSuggestions((prev) =>
                            prev.filter(
                                (x) =>
                                    !(
                                        x.target_panel === s.target_panel &&
                                        x.snomed_code === s.snomed_code
                                    ),
                            ),
                        );
                    }}
                    onDismiss={(s) =>
                        setSuggestions((prev) =>
                            prev.filter(
                                (x) =>
                                    !(
                                        x.target_panel === s.target_panel &&
                                        x.snomed_code === s.snomed_code
                                    ),
                            ),
                        )
                    }
                />
            )}
        </div>
    );
}
