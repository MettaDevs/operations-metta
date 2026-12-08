import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import { MultiSelect } from '@operations-metta/ui/multi-select';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Switch } from '@operations-metta/ui/switch';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useCallback, useId, useRef, useState } from 'react';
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

const route = getRouteApi('/_app/healthcare/laboratory/packages');
const searchSchema = z.object({
    q: z.string().max(200).optional(),
});
type LabPackage = ApiBody<'healthcareLabPackageList'>['data'][number];
type Metadata = ApiBody<'healthcareLabPackageMetadata'>;

function LabPackageCard({
    pkg,
    metadata,
    onSaved,
    onClose,
}: {
    pkg: LabPackage | null;
    metadata: Metadata;
    onSaved: () => void;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const editing = metadata.permissions.update;
    const blank = {
        code: pkg?.code ?? '',
        name: pkg?.name ?? '',
        sort_order: String(pkg?.sort_order ?? 0),
        is_active: pkg?.is_active ?? true,
        procedure_ids: pkg?.items.map((item) => item.procedure_id) ?? [],
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const { confirm, confirmation } = useConfirmation();
    const activeId = useId();
    const portalContainer = useRef<HTMLFormElement>(null);
    const dirty = JSON.stringify(form) !== JSON.stringify(blank);

    usePageDialogRecord({
        recordTitle: pkg ? `${pkg.code} ${pkg.name}` : t('Paket lab baru'),
        editing,
        dirty,
    });

    const procedureItems = metadata.procedures
        .filter((item) => item.active || form.procedure_ids.includes(item.id))
        .map((item) => ({
            value: item.id,
            label: `${item.code} · ${item.name}${item.category_name ? ` (${item.category_name})` : ''}`,
        }));

    const save = async () => {
        setBusy(true);
        setErrors({});
        setMessage(null);
        const body = {
            code: form.code,
            name: form.name,
            sort_order: Number(form.sort_order) || 0,
            is_active: form.is_active,
            procedure_ids: form.procedure_ids,
        };
        try {
            if (pkg) {
                await api.healthcareLabPackageUpdate({
                    params: { id: pkg.id },
                    body: { ...body, version: pkg.version },
                });
                toast.success(t('Paket laboratorium diperbarui.'));
            } else {
                await api.healthcareLabPackageCreate({ body });
                toast.success(t('Paket laboratorium dibuat.'));
            }
            onSaved();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(caught, t('Paket laboratorium belum disimpan.')),
                );
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!pkg) return;
        if (
            !(await confirm({
                title: t('Hapus paket {name}?', { name: pkg.name }),
                description: t(
                    'Paket ini tidak lagi muncul di tombol pilih cepat Registrasi dan Poli.',
                ),
                confirmLabel: t('Hapus'),
                destructive: true,
            }))
        )
            return;
        setBusy(true);
        try {
            await api.healthcareLabPackageDelete({
                params: { id: pkg.id },
                body: { version: pkg.version },
            });
            toast.success(t('Paket laboratorium dihapus.'));
            onClose();
        } catch (caught) {
            setMessage(
                errorText(caught, t('Paket laboratorium belum dihapus.')),
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <form
            ref={portalContainer}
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
                                if (!pkg) {
                                    onClose();
                                    return;
                                }
                                setForm(blank);
                                setErrors({});
                            }}
                        />
                    </>
                )}
                {pkg && metadata.permissions.delete && (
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
                operation={t('Paket laboratorium belum disimpan')}
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl error={errors.code?.[0]}>
                        <Input
                            label={t('Kode')}
                            required
                            maxLength={40}
                            value={form.code}
                            readOnly={!editing}
                            onChange={(e) =>
                                setForm({ ...form, code: e.target.value })
                            }
                        />
                    </FormControl>
                    <FormControl error={errors.name?.[0]}>
                        <Input
                            label={t('Nama paket')}
                            required
                            maxLength={150}
                            value={form.name}
                            readOnly={!editing}
                            onChange={(e) =>
                                setForm({ ...form, name: e.target.value })
                            }
                        />
                    </FormControl>
                    <FormControl error={errors.sort_order?.[0]}>
                        <Input
                            label={t('Urutan')}
                            inputMode="numeric"
                            value={form.sort_order}
                            readOnly={!editing}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    sort_order: e.target.value,
                                })
                            }
                        />
                    </FormControl>
                    <Field orientation="horizontal" className="w-auto">
                        <Switch
                            id={activeId}
                            checked={form.is_active}
                            disabled={!editing}
                            onCheckedChange={(checked) =>
                                setForm({ ...form, is_active: checked })
                            }
                        />
                        <FieldLabel htmlFor={activeId}>{t('Aktif')}</FieldLabel>
                    </Field>
                </FormGrid>
                <div className="mt-4">
                    <FormControl
                        error={errors.procedure_ids?.[0]}
                        hint={t(
                            'Hanya Jasa yang sudah memiliki parameter di tab Detail Lab yang muncul di sini.',
                        )}
                    >
                        {editing ? (
                            <MultiSelect
                                label={t('Daftar Jasa Lab dalam paket')}
                                items={procedureItems}
                                value={form.procedure_ids}
                                onValueChange={(procedure_ids) =>
                                    setForm({ ...form, procedure_ids })
                                }
                                placeholder={t('Pilih Jasa Lab...')}
                                searchPlaceholder={t('Cari jasa lab...')}
                                emptyMessage={t(
                                    'Belum ada Jasa dengan Detail Lab aktif.',
                                )}
                                portalContainer={portalContainer}
                            />
                        ) : (
                            <Input
                                label={t('Daftar Jasa Lab dalam paket')}
                                value={(pkg?.items ?? [])
                                    .map((item) => item.procedure_name)
                                    .join(', ')}
                                readOnly
                            />
                        )}
                    </FormControl>
                </div>
            </PageDialogBody>
            {confirmation}
        </form>
    );
}

function LabPackagesPage(): ReactNode {
    const t = useT();
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareLabPackageMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [open, setOpen] = useState<LabPackage | 'new' | null>(null);
    const loader = useCallback<ListLoader<LabPackage>>(
        async ({ query, cursor, sort, signal }) => {
            const { body } = await api.healthcareLabPackageList(
                {
                    query: {
                        q: query,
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
        [],
    );
    const list = useIncrementalList({
        loadItems: loader,
        query: search.q ?? '',
        getKey: (pkg) => pkg.id,
    });

    return (
        <>
            <ListPageLayout
                header={
                    <RecordActionBar
                        title={t('Paket laboratorium')}
                        search={{
                            value: search.q ?? '',
                            onValueChange: (q) =>
                                void navigate({
                                    search: { q: q || undefined },
                                    replace: true,
                                }),
                            label: t('Cari paket laboratorium'),
                            placeholder: t('Cari kode atau nama paket...'),
                        }}
                    >
                        {metadata.permissions.create && (
                            <ActionButton
                                action="create"
                                onClick={() => setOpen('new')}
                            />
                        )}
                    </RecordActionBar>
                }
                footer={
                    <p className="p-3 text-sm text-muted-foreground">
                        {t('{count} paket dimuat', {
                            count: list.items.length,
                        })}
                    </p>
                }
            >
                <DataTable
                    data={list.items}
                    getRowKey={(pkg) => pkg.id}
                    getRowLabel={(pkg) => `${pkg.code} ${pkg.name}`}
                    showRowNumbers
                    actionsPlacement="inline"
                    actions={[{ id: 'open', label: t('Buka') }]}
                    onRowAction={(_, pkg) => setOpen(pkg)}
                    onRowClick={(pkg) => setOpen(pkg)}
                    sort={list.sort}
                    onSortChange={list.onSortChange}
                    serverSort
                    incremental={list}
                    emptyMessage={t(
                        'Belum ada paket laboratorium. Pilih Baru untuk menambahkan.',
                    )}
                    columns={[
                        {
                            id: 'code',
                            header: t('Kode'),
                            width: 140,
                            cell: (pkg) => (
                                <DataTableText>{pkg.code}</DataTableText>
                            ),
                            sortValue: (pkg) => pkg.code,
                        },
                        {
                            id: 'name',
                            header: t('Nama paket'),
                            cell: (pkg) => (
                                <DataTableText>{pkg.name}</DataTableText>
                            ),
                            sortValue: (pkg) => pkg.name,
                        },
                        {
                            id: 'items',
                            header: t('Jumlah jasa'),
                            width: 120,
                            cell: (pkg) => (
                                <Badge variant="secondary">
                                    {t('{count} jasa', {
                                        count: pkg.items.length,
                                    })}
                                </Badge>
                            ),
                        },
                        {
                            id: 'status',
                            header: t('Status'),
                            width: 110,
                            cell: (pkg) => (
                                <Badge
                                    variant={
                                        pkg.is_active ? 'default' : 'secondary'
                                    }
                                >
                                    {pkg.is_active ? t('Aktif') : t('Nonaktif')}
                                </Badge>
                            ),
                        },
                    ]}
                />
            </ListPageLayout>
            <PageDialog
                open={open !== null}
                onOpenChange={(next) => !next && setOpen(null)}
            >
                <PageDialogContent title={t('Paket laboratorium')}>
                    {open !== null && (
                        <LabPackageCard
                            key={open === 'new' ? 'new' : open.id}
                            pkg={open === 'new' ? null : open}
                            metadata={metadata}
                            onSaved={() => {
                                setOpen(null);
                                list.reload();
                            }}
                            onClose={() => {
                                setOpen(null);
                                list.reload();
                            }}
                        />
                    )}
                </PageDialogContent>
            </PageDialog>
        </>
    );
}

export const page = definePage({
    path: '/healthcare/laboratory/packages',
    layout: 'app',
    title: 'Paket laboratorium',
    usageCategory: 'administration',
    validateSearch: searchSchema,
    component: LabPackagesPage,
});
