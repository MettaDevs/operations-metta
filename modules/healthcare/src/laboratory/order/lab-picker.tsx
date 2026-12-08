import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { Checkbox } from '@operations-metta/ui/checkbox';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { orpc } from '@core/platform/shell/index.ts';

function formatRupiah(raw: string | null): string {
    if (raw === null) return '';
    const num = Number(raw);
    if (!Number.isFinite(num)) return raw;
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0,
    }).format(num);
}

export function LabPicker({
    sectionId,
    visitId,
    patientTypeId,
    selectedIds,
    onChange,
    disabled = false,
}: {
    sectionId?: string;
    visitId?: string;
    patientTypeId?: string;
    selectedIds: readonly string[];
    onChange: (next: string[]) => void;
    disabled?: boolean;
}): ReactNode {
    const t = useT();
    const [search, setSearch] = useState('');
    const { data, isLoading } = useQuery(
        orpc.healthcareLabCatalog.queryOptions({
            input: {
                query: {
                    ...(sectionId ? { section_id: sectionId } : {}),
                    ...(visitId ? { visit_id: visitId } : {}),
                    ...(patientTypeId
                        ? { patient_type_id: patientTypeId }
                        : {}),
                },
            },
            select: (response) => response.body,
        }),
    );

    const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
    const filteredProcedures = useMemo(() => {
        const list = data?.procedures ?? [];
        const q = search.trim().toLowerCase();
        if (!q) return list;
        return list.filter(
            (item) =>
                item.name.toLowerCase().includes(q) ||
                item.code.toLowerCase().includes(q) ||
                (item.category_name ?? '').toLowerCase().includes(q),
        );
    }, [data?.procedures, search]);

    const grouped = useMemo(() => {
        const map = new Map<string, typeof filteredProcedures>();
        const fallbackCategory = t('Lainnya');
        for (const item of filteredProcedures) {
            const key = item.category_name ?? fallbackCategory;
            const group = map.get(key) ?? [];
            group.push(item);
            map.set(key, group);
        }
        return [...map.entries()];
    }, [filteredProcedures, t]);

    const toggleOne = (id: string) => {
        if (disabled) return;
        const next = new Set(selected);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onChange([...next]);
    };

    const toggleGroup = (ids: string[]) => {
        if (disabled) return;
        const allSelected = ids.every((id) => selected.has(id));
        const next = new Set(selected);
        for (const id of ids) {
            if (allSelected) next.delete(id);
            else next.add(id);
        }
        onChange([...next]);
    };

    const applyPackage = (ids: string[]) => {
        if (disabled) return;
        const next = new Set(selected);
        for (const id of ids) next.add(id);
        onChange([...next]);
    };

    if (isLoading) {
        return (
            <p className="py-4 text-sm text-muted-foreground">
                {t('Memuat daftar pemeriksaan laboratorium...')}
            </p>
        );
    }

    if (!data || data.procedures.length === 0) {
        return (
            <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                <FlaskConical className="mx-auto mb-2 size-6" />
                {t(
                    'Belum ada Jasa Lab aktif untuk section ini. Tambahkan parameter di tab Detail Lab pada master Jasa lalu tawarkan di section Laboratorium.',
                )}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {data.packages.length > 0 && (
                <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground uppercase">
                        {t('Paket Pemeriksaan Lab')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {data.packages.map((pkg) => {
                            const allPicked = pkg.procedure_ids.every((id) =>
                                selected.has(id),
                            );
                            return (
                                <Button
                                    key={pkg.id}
                                    type="button"
                                    size="sm"
                                    variant={allPicked ? 'default' : 'outline'}
                                    disabled={disabled}
                                    onClick={() =>
                                        applyPackage(pkg.procedure_ids)
                                    }
                                >
                                    {`+ ${pkg.name} (${pkg.procedure_ids.length})`}
                                </Button>
                            );
                        })}
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                    <Input
                        aria-label={t('Cari pemeriksaan lab')}
                        className="pl-8"
                        placeholder={t('Cari pemeriksaan lab...')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
                <Badge variant="secondary">
                    {t('{count} pemeriksaan dipilih', {
                        count: selectedIds.length,
                    })}
                </Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {grouped.map(([category, items]) => {
                    const ids = items.map((i) => i.id);
                    const allChecked = ids.every((id) => selected.has(id));
                    return (
                        <div
                            key={category}
                            className="space-y-2 rounded-md border p-3"
                        >
                            <div className="flex items-center justify-between border-b pb-1.5">
                                <span className="text-xs font-semibold tracking-wide uppercase">
                                    {category}
                                </span>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    className="text-xs text-primary hover:underline disabled:opacity-50"
                                    onClick={() => toggleGroup(ids)}
                                >
                                    {allChecked
                                        ? t('Batal semua')
                                        : t('Pilih semua')}
                                </button>
                            </div>
                            <div className="space-y-1.5">
                                {items.map((item) => (
                                    <label
                                        key={item.id}
                                        className="flex cursor-pointer items-start justify-between gap-2 text-sm"
                                    >
                                        <span className="flex items-start gap-2">
                                            <Checkbox
                                                checked={selected.has(item.id)}
                                                disabled={disabled}
                                                onCheckedChange={() =>
                                                    toggleOne(item.id)
                                                }
                                            />
                                            <span className="leading-snug">
                                                {item.name}
                                            </span>
                                        </span>
                                        {item.tariff !== null && (
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {formatRupiah(item.tariff)}
                                            </span>
                                        )}
                                    </label>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
