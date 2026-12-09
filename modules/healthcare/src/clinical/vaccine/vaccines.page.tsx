import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FilterPane } from '@operations-metta/ui/filter-pane';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import {
    PageDialog,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useCallback, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { api, definePage, orpc } from '@core/platform/shell/index.ts';
import { VaccineCard, type Vaccine } from './vaccine-card.tsx';

const route = getRouteApi('/_app/healthcare/clinical/vaccines');
const ALL = 'all';
type Search = z.infer<typeof searchSchema>;
const searchSchema = z.object({
    q: z.string().max(200).optional(),
    age_group: z.enum(['anak', 'dewasa', 'semua']).optional(),
    category_id: z.string().max(50).optional(),
    status: z.enum(['active', 'inactive']).optional(),
});

function VaccinesPage(): ReactNode {
    const t = useT();
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareVaccineMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const { permissions, categories } = metadata;
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [open, setOpen] = useState<Vaccine | 'new' | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filterPanelId = useId();
    const { age_group, category_id, status } = search;

    const setSearch = (next: Partial<Search>) =>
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

    const loader = useCallback<ListLoader<Vaccine>>(
        async ({ query, cursor, sort, signal }) => {
            const { body } = await api.healthcareVaccineList(
                {
                    query: {
                        q: query,
                        ...(cursor ? { cursor } : {}),
                        ...(search.age_group
                            ? { age_group: search.age_group }
                            : {}),
                        ...(search.category_id
                            ? { category_id: search.category_id }
                            : {}),
                        ...(search.status ? { status: search.status } : {}),
                        ...(sort
                            ? { sort: sort.columnId, direction: sort.direction }
                            : {}),
                    },
                },
                { signal },
            );
            return {
                items: body.data,
                nextCursor: body.next_cursor,
            };
        },
        [search.age_group, search.category_id, search.status],
    );

    const list = useIncrementalList({
        loadItems: loader,
        query: search.q ?? '',
        getKey: (vaccine) => vaccine.id,
    });

    const ageLabel = (value: Vaccine['age_group']) => {
        switch (value) {
            case 'anak':
                return t('Anak');
            case 'dewasa':
                return t('Dewasa');
            case 'semua':
                return t('Semua usia');
        }
    };

    return (
        <>
            <ListPageLayout
                header={
                    <RecordActionBar
                        title={t('Vaksin')}
                        search={{
                            value: search.q ?? '',
                            onValueChange: (q) => setSearch({ q }),
                            label: t('Cari vaksin'),
                            placeholder: t(
                                'Cari kode, nama, kategori, atau CVX…',
                            ),
                        }}
                        filter={{
                            open: filtersOpen,
                            onOpenChange: setFiltersOpen,
                            active: Boolean(age_group || category_id || status),
                            controls: filterPanelId,
                        }}
                    >
                        {permissions.create && (
                            <ActionButton
                                action="create"
                                onClick={() => setOpen('new')}
                            />
                        )}
                    </RecordActionBar>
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
                                        <Select
                                            label={t('Kategori')}
                                            items={[
                                                {
                                                    value: ALL,
                                                    label: t('Semua kategori'),
                                                },
                                                ...categories.map((cat) => ({
                                                    value: cat.id,
                                                    label: cat.name,
                                                })),
                                            ]}
                                            value={category_id ?? ALL}
                                            onValueChange={(value) =>
                                                setSearch({
                                                    category_id:
                                                        value && value !== ALL
                                                            ? value
                                                            : undefined,
                                                })
                                            }
                                            searchPlaceholder={t(
                                                'Cari kategori',
                                            )}
                                            emptyMessage={t(
                                                'Kategori tidak ditemukan.',
                                            )}
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Select
                                            label={t('Sasaran usia')}
                                            items={[
                                                {
                                                    value: ALL,
                                                    label: t('Semua sasaran'),
                                                },
                                                {
                                                    value: 'anak',
                                                    label: t('Anak'),
                                                },
                                                {
                                                    value: 'dewasa',
                                                    label: t('Dewasa'),
                                                },
                                                {
                                                    value: 'semua',
                                                    label: t('Semua usia'),
                                                },
                                            ]}
                                            value={age_group ?? ALL}
                                            onValueChange={(value) =>
                                                setSearch({
                                                    age_group:
                                                        value === 'anak' ||
                                                        value === 'dewasa' ||
                                                        value === 'semua'
                                                            ? value
                                                            : undefined,
                                                })
                                            }
                                            searchPlaceholder={t(
                                                'Cari sasaran',
                                            )}
                                            emptyMessage={t(
                                                'Sasaran tidak ditemukan.',
                                            )}
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Select
                                            label={t('Status')}
                                            items={[
                                                {
                                                    value: ALL,
                                                    label: t('Semua status'),
                                                },
                                                {
                                                    value: 'active',
                                                    label: t('Aktif'),
                                                },
                                                {
                                                    value: 'inactive',
                                                    label: t('Nonaktif'),
                                                },
                                            ]}
                                            value={status ?? ALL}
                                            onValueChange={(value) =>
                                                setSearch({
                                                    status:
                                                        value === 'active' ||
                                                        value === 'inactive'
                                                            ? value
                                                            : undefined,
                                                })
                                            }
                                            searchPlaceholder={t('Cari status')}
                                            emptyMessage={t(
                                                'Status tidak ditemukan.',
                                            )}
                                        />
                                    </FormControl>
                                </FormGrid>
                            </div>
                        </FilterPane>
                    ) : null
                }
                footer={
                    <p className="p-3 text-sm text-muted-foreground">
                        {t('{count} vaksin dimuat', {
                            count: list.items.length,
                        })}
                    </p>
                }
            >
                <DataTable
                    data={list.items}
                    getRowKey={(vaccine) => vaccine.id}
                    getRowLabel={(vaccine) => `${vaccine.code} ${vaccine.name}`}
                    showRowNumbers
                    actionsPlacement="inline"
                    actions={[{ id: 'open', label: t('Buka') }]}
                    onRowAction={(_, vaccine) => setOpen(vaccine)}
                    onRowClick={(vaccine) => setOpen(vaccine)}
                    sort={list.sort}
                    onSortChange={list.onSortChange}
                    serverSort
                    incremental={list}
                    emptyMessage={
                        permissions.create
                            ? t(
                                  'Belum ada vaksin yang cocok. Pilih Baru untuk menambahkan.',
                              )
                            : t('Belum ada vaksin yang cocok.')
                    }
                    columns={[
                        {
                            id: 'code',
                            header: t('Kode'),
                            width: 110,
                            cell: (vaccine) => (
                                <DataTableText>{vaccine.code}</DataTableText>
                            ),
                            sortValue: (vaccine) => vaccine.code,
                        },
                        {
                            id: 'name',
                            header: t('Nama vaksin'),
                            width: 260,
                            cell: (vaccine) => (
                                <DataTableText>{vaccine.name}</DataTableText>
                            ),
                            sortValue: (vaccine) => vaccine.name,
                        },
                        {
                            id: 'category_name',
                            header: t('Kategori'),
                            width: 180,
                            cell: (vaccine) => (
                                <DataTableText>
                                    {vaccine.category_name}
                                </DataTableText>
                            ),
                            sortValue: (vaccine) => vaccine.category_name,
                        },
                        {
                            id: 'age_group',
                            header: t('Sasaran'),
                            width: 110,
                            cell: (vaccine) => (
                                <DataTableText>
                                    {ageLabel(vaccine.age_group)}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'drug_name',
                            header: t('Obat / Kode KFA'),
                            width: 240,
                            cell: (vaccine) => (
                                <DataTableText>
                                    {vaccine.drug_name
                                        ? `${vaccine.drug_name}${vaccine.kfa_code ? ` (${vaccine.kfa_code})` : ''}`
                                        : '-'}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'codes',
                            header: t('CVX / Program'),
                            width: 160,
                            cell: (vaccine) => (
                                <DataTableText>
                                    {[
                                        vaccine.cvx_group_code,
                                        vaccine.cvx_code,
                                        vaccine.program_reason,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ') || '-'}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'status',
                            header: t('Status'),
                            width: 110,
                            cell: (vaccine) => (
                                <Badge
                                    variant={
                                        vaccine.is_active
                                            ? 'secondary'
                                            : 'outline'
                                    }
                                >
                                    {vaccine.is_active
                                        ? t('Aktif')
                                        : t('Nonaktif')}
                                </Badge>
                            ),
                        },
                    ]}
                />
            </ListPageLayout>
            {open && (
                <PageDialog
                    open
                    onOpenChange={(next) => {
                        if (!next) setOpen(null);
                    }}
                >
                    <PageDialogContent title={t('Vaksin')}>
                        <VaccineCard
                            key={
                                open === 'new'
                                    ? 'new'
                                    : `${open.id}:${open.version}`
                            }
                            vaccine={open === 'new' ? null : open}
                            metadata={metadata}
                            onSaved={(saved) => {
                                setOpen(saved);
                                list.reload();
                            }}
                            onClose={() => {
                                setOpen(null);
                                list.reload();
                            }}
                        />
                    </PageDialogContent>
                </PageDialog>
            )}
        </>
    );
}

export const page = definePage({
    path: '/healthcare/clinical/vaccines',
    layout: 'app',
    title: 'Vaksin',
    validateSearch: searchSchema,
    component: VaccinesPage,
});
