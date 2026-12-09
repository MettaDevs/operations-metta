import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { DateRangePicker } from '@operations-metta/ui/date-range-picker';
import { FilterPane } from '@operations-metta/ui/filter-pane';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { cn } from '@operations-metta/ui/utils';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useCallback, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';
import {
    api,
    definePage,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import type { LabOrderStatus } from './lab-order.statuses.ts';

const route = getRouteApi('/_app/healthcare/laboratory/orders');
const ALL = 'all';
const searchSchema = z.object({
    q: z.string().max(200).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    section_id: z.string().optional(),
    status: z.enum(['menunggu', 'diproses', 'selesai', 'batal']).optional(),
});
type Row = ApiBody<'healthcareLabOrderQueue'>['data'][number];

function statusLabel(status: LabOrderStatus, t: TranslateFn): string {
    switch (status) {
        case 'menunggu':
            return t('Menunggu');
        case 'diproses':
            return t('Diproses');
        case 'selesai':
            return t('Selesai');
        case 'batal':
            return t('Batal');
    }
}

const statusVariant: Record<
    LabOrderStatus,
    'default' | 'secondary' | 'destructive' | 'outline'
> = {
    menunggu: 'outline',
    diproses: 'secondary',
    selesai: 'default',
    batal: 'destructive',
};

function statusDotClass(status: LabOrderStatus): string {
    switch (status) {
        case 'menunggu':
            return 'bg-muted-foreground';
        case 'diproses':
            return 'bg-sky-600';
        case 'selesai':
            return 'bg-emerald-600';
        case 'batal':
            return 'bg-destructive';
    }
}

const labStatuses: readonly {
    status: LabOrderStatus;
    key: 'waiting' | 'in_progress' | 'done' | 'cancelled';
}[] = [
    { status: 'menunggu', key: 'waiting' },
    { status: 'diproses', key: 'in_progress' },
    { status: 'selesai', key: 'done' },
    { status: 'batal', key: 'cancelled' },
];

function LabOrdersPage(): ReactNode {
    const t = useT();
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareLabMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [counts, setCounts] = useState({
        waiting: 0,
        in_progress: 0,
        done: 0,
        cancelled: 0,
        total: 0,
    });
    const filterPanelId = useId();
    const allDates = search.from === ALL;
    const from = allDates ? '' : (search.from ?? metadata.today);
    const to = allDates ? '' : (search.to ?? from);
    const activeSection = search.section_id;
    const activeStatus = search.status;

    const setSearch = (next: Partial<z.infer<typeof searchSchema>>) =>
        void navigate({
            search: (current) =>
                Object.fromEntries(
                    Object.entries<string | undefined>({
                        ...current,
                        ...next,
                    }).filter(
                        ([, value]) => value !== undefined && value !== '',
                    ),
                ),
            replace: true,
        });

    const loader = useCallback<ListLoader<Row>>(
        async ({ query, cursor, sort, signal }) => {
            const { body } = await api.healthcareLabOrderQueue(
                {
                    query: {
                        q: query,
                        ...(!allDates && from ? { date_from: from } : {}),
                        ...(!allDates && to ? { date_to: to } : {}),
                        ...(activeSection ? { section_id: activeSection } : {}),
                        ...(activeStatus ? { status: activeStatus } : {}),
                        ...(cursor ? { cursor } : {}),
                        ...(sort
                            ? { sort: sort.columnId, direction: sort.direction }
                            : {}),
                    },
                },
                { signal },
            );
            setCounts(body.counts);
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [allDates, from, to, activeSection, activeStatus],
    );

    const list = useIncrementalList({
        loadItems: loader,
        query: search.q ?? '',
        getKey: (row) => row.id,
    });

    const openOrder = (row: Row) =>
        void navigate({
            to: '/healthcare/laboratory/orders/$id',
            params: { id: row.id },
        });

    return (
        <ListPageLayout
            header={
                <RecordActionBar
                    title={t('Antrean laboratorium')}
                    search={{
                        value: search.q ?? '',
                        onValueChange: (q) => setSearch({ q: q || undefined }),
                        label: t('Cari antrean lab'),
                        placeholder: t(
                            'Cari No. Order, NoReg, NRM, atau nama...',
                        ),
                    }}
                    filter={{
                        open: filtersOpen,
                        onOpenChange: setFiltersOpen,
                        active: Boolean(
                            activeSection ||
                            activeStatus ||
                            search.from ||
                            search.to,
                        ),
                        controls: filterPanelId,
                    }}
                    trailing={
                        <div
                            role="group"
                            aria-label={t('Saring menurut status')}
                            className="flex flex-wrap items-center gap-1 text-xs"
                        >
                            {labStatuses.map(({ status, key }) => (
                                <Button
                                    key={status}
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    aria-pressed={activeStatus === status}
                                    onClick={() =>
                                        setSearch({
                                            status:
                                                activeStatus === status
                                                    ? undefined
                                                    : status,
                                        })
                                    }
                                    className={cn(
                                        'gap-1.5 rounded-full font-normal',
                                        activeStatus === status &&
                                            'bg-accent font-semibold',
                                    )}
                                >
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            'size-1.5 shrink-0 rounded-full',
                                            statusDotClass(status),
                                        )}
                                    />
                                    {statusLabel(status, t)}
                                    <span className="font-semibold tabular-nums">
                                        {counts[key]}
                                    </span>
                                </Button>
                            ))}
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                aria-pressed={activeStatus === undefined}
                                onClick={() => setSearch({ status: undefined })}
                                className={cn(
                                    'gap-1.5 rounded-full font-normal',
                                    activeStatus === undefined &&
                                        'bg-accent font-semibold',
                                )}
                            >
                                {t('Total')}
                                <span className="font-semibold tabular-nums">
                                    {counts.total}
                                </span>
                            </Button>
                        </div>
                    }
                />
            }
            filterPanel={
                filtersOpen ? (
                    <FilterPane
                        id={filterPanelId}
                        title={t('Filter')}
                        onClose={() => setFiltersOpen(false)}
                    >
                        <div className="p-4">
                            <FormGrid columns={1}>
                                <FormControl>
                                    <DateRangePicker
                                        label={t('Tanggal')}
                                        value={{ from, to }}
                                        onValueChange={(next) => {
                                            if (!next.from && !next.to) {
                                                setSearch({
                                                    from: undefined,
                                                    to: undefined,
                                                });
                                                return;
                                            }
                                            const isDefault =
                                                next.from === metadata.today &&
                                                next.to === metadata.today;
                                            setSearch({
                                                from: isDefault
                                                    ? undefined
                                                    : next.from || undefined,
                                                to: isDefault
                                                    ? undefined
                                                    : next.to || undefined,
                                            });
                                        }}
                                    />
                                </FormControl>
                                {metadata.sections.length > 0 && (
                                    <FormControl>
                                        <Select
                                            label={t('Section Lab')}
                                            items={[
                                                {
                                                    value: ALL,
                                                    label: t('Semua lab'),
                                                },
                                                ...metadata.sections.map(
                                                    (s) => ({
                                                        value: s.id,
                                                        label: s.name,
                                                    }),
                                                ),
                                            ]}
                                            value={activeSection ?? ALL}
                                            onValueChange={(value) =>
                                                setSearch({
                                                    section_id:
                                                        value && value !== ALL
                                                            ? value
                                                            : undefined,
                                                })
                                            }
                                        />
                                    </FormControl>
                                )}
                            </FormGrid>
                        </div>
                    </FilterPane>
                ) : null
            }
            footer={
                <p className="p-3 text-sm text-muted-foreground">
                    {t(
                        '{count} order laboratorium dimuat. Pemeriksaan baru dibuat dari Registrasi atau Poli.',
                        { count: list.items.length },
                    )}
                </p>
            }
        >
            <DataTable
                data={list.items}
                getRowKey={(row) => row.id}
                getRowLabel={(row) => `${row.order_number} ${row.patient_name}`}
                showRowNumbers
                actionsPlacement="inline"
                actions={[{ id: 'open', label: t('Periksa') }]}
                onRowAction={(_, row) => openOrder(row)}
                onRowClick={(row) => openOrder(row)}
                sort={list.sort}
                onSortChange={list.onSortChange}
                serverSort
                incremental={list}
                emptyMessage={t(
                    'Belum ada order laboratorium untuk tanggal ini.',
                )}
                columns={[
                    {
                        id: 'order_number',
                        header: t('No. Order'),
                        width: 170,
                        cell: (row) => (
                            <DataTableText>{row.order_number}</DataTableText>
                        ),
                        sortValue: (row) => row.order_number,
                    },
                    {
                        id: 'patient_name',
                        header: t('Pasien'),
                        cell: (row) => (
                            <div>
                                <div className="font-medium">
                                    {row.patient_name}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {row.medical_record_number} ·{' '}
                                    {row.registration_number}
                                </div>
                            </div>
                        ),
                        sortValue: (row) => row.patient_name,
                    },
                    {
                        id: 'source',
                        header: t('Asal'),
                        width: 150,
                        cell: (row) => (
                            <DataTableText>
                                {row.source === 'poli'
                                    ? (row.source_section_name ?? t('Poli'))
                                    : t('Registrasi langsung')}
                            </DataTableText>
                        ),
                    },
                    {
                        id: 'items',
                        header: t('Pemeriksaan'),
                        width: 110,
                        cell: (row) => (
                            <Badge variant="secondary">
                                {t('{count} jasa', { count: row.item_count })}
                            </Badge>
                        ),
                    },
                    {
                        id: 'priority',
                        header: t('Prioritas'),
                        width: 110,
                        cell: (row) => (
                            <Badge
                                variant={
                                    row.priority === 'stat'
                                        ? 'destructive'
                                        : 'outline'
                                }
                            >
                                {row.priority === 'stat'
                                    ? t('Urgen')
                                    : t('Rutin')}
                            </Badge>
                        ),
                    },
                    {
                        id: 'status',
                        header: t('Status'),
                        width: 110,
                        cell: (row) => (
                            <Badge variant={statusVariant[row.status]}>
                                {statusLabel(row.status, t)}
                            </Badge>
                        ),
                        sortValue: (row) => row.status,
                    },
                ]}
            />
        </ListPageLayout>
    );
}

export const page = definePage({
    path: '/healthcare/laboratory/orders',
    layout: 'app',
    title: 'Antrean laboratorium',
    usageCategory: 'list',
    validateSearch: searchSchema,
    component: LabOrdersPage,
});
