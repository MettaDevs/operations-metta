import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FilterPane } from '@operations-metta/ui/filter-pane';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { Switch } from '@operations-metta/ui/switch';
import { Textarea } from '@operations-metta/ui/textarea';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useCallback, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
    api,
    ApiError,
    definePage,
    errorText,
    FormErrorHeader,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';

// Kategori pengadaan, misalnya Pengadaan Barang, Pengadaan Jasa, atau Pengadaan Aset.

const route = getRouteApi('/_app/procurement/sourcing/procurement-categories');
const ALL = 'all';
type Category = ApiBody<'procurementCategoryList'>['data'][number];
type Permissions = ApiBody<'procurementCategoryMetadata'>['permissions'];
type Search = z.infer<typeof searchSchema>;
type Errors = Record<string, string[]>;
const searchSchema = z.object({
    q: z.string().max(200).optional(),
    status: z.enum(['active', 'inactive']).optional(),
});

function CategoryCard({
    category,
    permissions,
    onSaved,
    onClose,
}: {
    category: Category | null;
    permissions: Permissions;
    onSaved: (category: Category) => void;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const editing = category === null ? permissions.create : permissions.update;
    const blank = {
        code: category?.code ?? '',
        name: category?.name ?? '',
        description: category?.description ?? '',
        is_active: category?.is_active ?? true,
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [message, setMessage] = useState<string | null>(null);
    const { confirm, confirmation } = useConfirmation();
    const dirty = JSON.stringify(form) !== JSON.stringify(blank);
    usePageDialogRecord({
        recordTitle: category
            ? `${category.code} ${category.name}`
            : t('Kategori pengadaan baru'),
        editing,
        dirty,
    });

    const save = async () => {
        setBusy(true);
        setErrors({});
        setMessage(null);
        const body = {
            code: form.code,
            name: form.name,
            description: form.description || null,
            is_active: form.is_active,
        };
        try {
            const { body: saved } = category
                ? await api.procurementCategoryUpdate({
                      params: { id: category.id },
                      body: { ...body, version: category.version },
                  })
                : await api.procurementCategoryCreate({ body });
            toast.success(
                category
                    ? t('Kategori pengadaan diperbarui.')
                    : t('Kategori pengadaan dibuat.'),
            );
            onSaved(saved.data);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(
                        caught,
                        t('Kategori pengadaan belum disimpan.'),
                        t,
                    ),
                );
        } finally {
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!category) return;
        if (
            !(await confirm({
                title: t('Delete kategori {name}?', { name: category.name }),
                description: t(
                    'Kategori tidak bisa dipilih lagi untuk vendor atau permintaan pengadaan.',
                ),
                confirmLabel: t('Delete'),
                destructive: true,
            }))
        )
            return;
        setBusy(true);
        try {
            await api.procurementCategoryDelete({
                params: { id: category.id },
                body: { version: category.version },
            });
            toast.success('Kategori pengadaan dihapus.');
            onClose();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(
                        caught,
                        t('Kategori pengadaan belum dihapus.'),
                        t,
                    ),
                );
        } finally {
            setBusy(false);
        }
    };

    return (
        <form
            noValidate
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
        >
            <PageDialogToolbar>
                {editing && (
                    <>
                        <ActionButton
                            action="save"
                            type="submit"
                            disabled={busy}
                            pending={busy}
                        />
                        <ActionButton
                            action="cancel"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                if (!category) {
                                    onClose();
                                    return;
                                }
                                setForm(blank);
                                setErrors({});
                            }}
                        />
                    </>
                )}
                {category && permissions.delete && (
                    <ActionButton
                        action="archive"
                        disabled={busy}
                        onClick={() => void remove()}
                    />
                )}
            </PageDialogToolbar>
            <FormErrorHeader
                errors={errors}
                message={message}
                operation={t('Kategori pengadaan belum disimpan')}
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl error={errors.code?.[0]}>
                        <Input
                            label={t('Kode')}
                            required
                            maxLength={20}
                            data-error-field="code"
                            value={form.code}
                            readOnly={!editing}
                            onChange={(event) =>
                                setForm({ ...form, code: event.target.value })
                            }
                        />
                    </FormControl>
                    <FormControl error={errors.name?.[0]}>
                        <Input
                            label={t('Nama')}
                            required
                            maxLength={150}
                            data-error-field="name"
                            value={form.name}
                            readOnly={!editing}
                            onChange={(event) =>
                                setForm({ ...form, name: event.target.value })
                            }
                        />
                    </FormControl>
                    <FormControl error={errors.description?.[0]}>
                        <Textarea
                            label={t('Keterangan')}
                            maxLength={500}
                            data-error-field="description"
                            value={form.description}
                            readOnly={!editing}
                            onChange={(event) =>
                                setForm({
                                    ...form,
                                    description: event.target.value,
                                })
                            }
                        />
                    </FormControl>
                    <Field orientation="horizontal" className="w-auto">
                        <Switch
                            id="procurement-category-active"
                            checked={form.is_active}
                            disabled={!editing}
                            onCheckedChange={(checked) =>
                                setForm({ ...form, is_active: checked })
                            }
                        />
                        <FieldLabel htmlFor="procurement-category-active">
                            {t('Aktif')}
                        </FieldLabel>
                    </Field>
                </FormGrid>
            </PageDialogBody>
            {confirmation}
        </form>
    );
}

function ProcurementCategoriesPage(): ReactNode {
    const t = useT();
    const { data: metadata } = useSuspenseQuery(
        orpc.procurementCategoryMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const { permissions } = metadata;
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [open, setOpen] = useState<Category | 'new' | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filterPanelId = useId();
    const { status } = search;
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
    const loader = useCallback<ListLoader<Category>>(
        async ({ query, cursor, sort, signal }) => {
            const { body } = await api.procurementCategoryList(
                {
                    query: {
                        q: query,
                        ...(status ? { status } : {}),
                        ...(cursor ? { cursor } : {}),
                        ...(sort
                            ? { sort: sort.columnId, direction: sort.direction }
                            : {}),
                    },
                },
                { signal },
            );
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [status],
    );
    const list = useIncrementalList({
        loadItems: loader,
        query: search.q ?? '',
        getKey: (category) => category.id,
    });

    return (
        <>
            <ListPageLayout
                header={
                    <RecordActionBar
                        title={t('Kategori pengadaan')}
                        search={{
                            value: search.q ?? '',
                            onValueChange: (q) => setSearch({ q }),
                            label: t('Cari kategori pengadaan'),
                            placeholder: t('Cari kode atau nama kategori...'),
                        }}
                        filter={{
                            open: filtersOpen,
                            onOpenChange: setFiltersOpen,
                            active: Boolean(status),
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
                            description={t(
                                'Hasil diperbarui otomatis saat filter diubah.',
                            )}
                            onClose={() => setFiltersOpen(false)}
                        >
                            <div className="p-4">
                                <FormGrid columns={1}>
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
                        {t('{count} kategori dimuat', {
                            count: list.items.length,
                        })}
                    </p>
                }
            >
                <DataTable
                    data={list.items}
                    getRowKey={(category) => category.id}
                    getRowLabel={(category) => category.name}
                    showRowNumbers
                    actionsPlacement="inline"
                    actions={[{ id: 'open', label: t('Buka') }]}
                    onRowAction={(_, category) => setOpen(category)}
                    onRowClick={(category) => setOpen(category)}
                    sort={list.sort}
                    onSortChange={list.onSortChange}
                    serverSort
                    incremental={list}
                    emptyMessage={
                        permissions.create
                            ? t(
                                  'Belum ada kategori pengadaan yang cocok. Pilih Baru untuk menambahkan.',
                              )
                            : t('Belum ada kategori pengadaan yang cocok.')
                    }
                    columns={[
                        {
                            id: 'code',
                            header: t('Kode'),
                            width: 120,
                            cell: (category) => (
                                <DataTableText>{category.code}</DataTableText>
                            ),
                            sortValue: (category) => category.code,
                        },
                        {
                            id: 'name',
                            header: t('Nama'),
                            width: 240,
                            cell: (category) => (
                                <DataTableText>{category.name}</DataTableText>
                            ),
                            sortValue: (category) => category.name,
                        },
                        {
                            id: 'description',
                            header: t('Keterangan'),
                            width: 320,
                            cell: (category) => (
                                <DataTableText>
                                    {category.description ?? '—'}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'status',
                            header: t('Status'),
                            width: 110,
                            cell: (category) => (
                                <Badge
                                    variant={
                                        category.is_active
                                            ? 'secondary'
                                            : 'outline'
                                    }
                                >
                                    {category.is_active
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
                    <PageDialogContent title={t('Kategori pengadaan')}>
                        <CategoryCard
                            key={
                                open === 'new'
                                    ? 'new'
                                    : `${open.id}:${open.version}`
                            }
                            category={open === 'new' ? null : open}
                            permissions={permissions}
                            onSaved={(category) => {
                                setOpen(category);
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
    path: '/procurement/sourcing/procurement-categories',
    layout: 'app',
    title: 'Kategori pengadaan',
    validateSearch: searchSchema,
    component: ProcurementCategoriesPage,
});
