import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    type ApiBody,
} from '../../../platform/shell/index.ts';

export type VendorBankAccount =
    ApiBody<'purchasingVendorBankAccountList'>['data'][number];
type Errors = Record<string, string[]>;
type VendorRef = { id: string; number: string; name: string };

// Kunci query bersama daftar rekening di kartu vendor dan pilihan rekening utama.
export const vendorBankAccountsKey = (vendorId: string) => [
    'purchasing-vendor-bank-accounts',
    vendorId,
];

export function useVendorBankAccounts(vendorId: string | null) {
    return useQuery({
        queryKey: vendorBankAccountsKey(vendorId ?? ''),
        queryFn: async () =>
            (
                await api.purchasingVendorBankAccountList({
                    query: { vendor_id: vendorId ?? '', per_page: 100 },
                })
            ).body,
        enabled: vendorId !== null,
    });
}

export const vendorBankAccountText = (
    account: {
        code: string;
        bank_name: string;
        account_number: string;
        holder_name: string;
    },
    t: TranslateFn,
) =>
    t('{code} · {bank} {number} a.n. {holder}', {
        code: account.code,
        bank: account.bank_name,
        number: account.account_number,
        holder: account.holder_name,
    });

const fields = [
    { key: 'code', max: 20 },
    { key: 'bank_name', max: 100 },
    { key: 'account_number', max: 30 },
    { key: 'holder_name', max: 150 },
] as const;
type Field = (typeof fields)[number]['key'];
type Form = Record<Field, string>;

function fieldLabel(field: Field, t: TranslateFn): string {
    switch (field) {
        case 'code':
            return t('Kode');
        case 'bank_name':
            return t('Nama bank');
        case 'account_number':
            return t('Nomor rekening');
        case 'holder_name':
            return t('Atas nama');
    }
}

function fieldHint(field: Field, t: TranslateFn): string | undefined {
    switch (field) {
        case 'code':
            return t(
                'Kode pendek untuk memilih rekening ini, misalnya BCA atau MANDIRI-2.',
            );
        case 'holder_name':
            return t(
                'Nama pemilik rekening seperti tertulis di bank, yang dicocokkan saat transfer.',
            );
        case 'bank_name':
        case 'account_number':
            return undefined;
    }
}

function AccountCard({
    vendor,
    account,
    canManage,
    onSaved,
    onClose,
}: {
    vendor: VendorRef;
    account: VendorBankAccount | null;
    canManage: boolean;
    onSaved: (account: VendorBankAccount) => void;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const editing = account === null || canManage;
    const blank: Form = {
        code: account?.code ?? '',
        bank_name: account?.bank_name ?? '',
        account_number: account?.account_number ?? '',
        holder_name: account?.holder_name ?? vendor.name,
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [message, setMessage] = useState<string | null>(null);
    const [operation, setOperation] = useState<'save' | 'delete'>('save');
    const { confirm, confirmation } = useConfirmation();
    usePageDialogRecord({
        recordTitle: account
            ? t('{vendor} · {code}', {
                  vendor: vendor.name,
                  code: account.code,
              })
            : t('Rekening baru {vendor}', { vendor: vendor.name }),
        editing,
        dirty: JSON.stringify(form) !== JSON.stringify(blank),
    });

    const save = async () => {
        setOperation('save');
        setBusy(true);
        setErrors({});
        setMessage(null);
        const body = { vendor_id: vendor.id, ...form };
        try {
            const { body: saved } = account
                ? await api.purchasingVendorBankAccountUpdate({
                      params: { id: account.id },
                      body: { ...body, version: account.version },
                  })
                : await api.purchasingVendorBankAccountCreate({ body });
            toast.success(
                account
                    ? t('Rekening vendor diperbarui.')
                    : t('Rekening vendor dibuat.'),
            );
            onSaved(saved.data);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(caught, t('Rekening vendor belum disimpan.'), t),
                );
        } finally {
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!account) return;
        if (
            !(await confirm({
                title: t('Delete rekening {code}?', { code: account.code }),
                description: t(
                    'Rekening ini tidak bisa dipilih lagi di pembayaran baru. Pembayaran yang sudah diposting tetap mencatatnya.',
                ),
                confirmLabel: t('Delete'),
                destructive: true,
            }))
        )
            return;
        setOperation('delete');
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            await api.purchasingVendorBankAccountDelete({
                params: { id: account.id },
                body: { version: account.version },
            });
            toast.success(t('Rekening vendor dihapus.'));
            onClose();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(caught, t('Rekening vendor belum dihapus.'), t),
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
                // Kartu ini terbuka di atas kartu vendor; submit-nya tidak boleh ikut menyimpan kartu vendor.
                event.stopPropagation();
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
                                if (!account) {
                                    onClose();
                                    return;
                                }
                                setForm(blank);
                                setErrors({});
                            }}
                        />
                    </>
                )}
                {account && canManage && (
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
                operation={
                    operation === 'save'
                        ? t('Rekening vendor belum disimpan')
                        : t('Rekening vendor belum dihapus')
                }
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl>
                        <Input
                            label={t('Vendor')}
                            readOnly
                            value={t('{number} - {name}', {
                                number: vendor.number,
                                name: vendor.name,
                            })}
                        />
                    </FormControl>
                    {fields.map((field) => (
                        <FormControl
                            key={field.key}
                            error={errors[field.key]?.[0]}
                            hint={fieldHint(field.key, t)}
                        >
                            <Input
                                label={fieldLabel(field.key, t)}
                                required
                                maxLength={field.max}
                                data-error-field={field.key}
                                value={form[field.key]}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        [field.key]: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                    ))}
                </FormGrid>
            </PageDialogBody>
            {confirmation}
        </form>
    );
}

// Rekening bank vendor di kartu vendor (Vendor Card › Bank Accounts di BC).
export function VendorBankAccounts({
    vendor,
}: {
    vendor: VendorRef | null;
}): ReactNode {
    const t = useT();
    const [open, setOpen] = useState<VendorBankAccount | 'new' | null>(null);
    const queryClient = useQueryClient();
    const accounts = useVendorBankAccounts(vendor?.id ?? null);
    const reload = () =>
        void queryClient.invalidateQueries({
            queryKey: vendorBankAccountsKey(vendor?.id ?? ''),
        });

    if (!vendor)
        return (
            <p className="text-sm text-muted-foreground">
                {t('Rekening bank bisa ditambahkan setelah vendor disimpan.')}
            </p>
        );
    const rows = accounts.data?.data ?? [];
    const canManage = accounts.data?.can_manage ?? false;
    return (
        <div className="space-y-2">
            {canManage && (
                <ActionButton
                    action="create"
                    type="button"
                    onClick={() => setOpen('new')}
                />
            )}
            <DataTable<VendorBankAccount>
                data={rows}
                scrollMode="inline"
                getRowKey={(row) => row.id}
                getRowLabel={(row) => row.code}
                onRowClick={(row) => setOpen(row)}
                emptyMessage={
                    accounts.isError
                        ? errorText(
                              accounts.error,
                              t('Rekening vendor belum bisa dimuat.'),
                              t,
                          )
                        : accounts.isPending
                          ? t('Memuat…')
                          : canManage
                            ? t(
                                  'Belum ada rekening. Pilih Baru untuk menambahkan.',
                              )
                            : t('Belum ada rekening.')
                }
                columns={[
                    {
                        id: 'code',
                        header: t('Kode'),
                        width: 120,
                        cell: (row) => (
                            <DataTableText>{row.code}</DataTableText>
                        ),
                    },
                    {
                        id: 'bank_name',
                        header: t('Nama bank'),
                        width: 150,
                        cell: (row) => (
                            <DataTableText>{row.bank_name}</DataTableText>
                        ),
                    },
                    {
                        id: 'account_number',
                        header: t('Nomor rekening'),
                        width: 170,
                        cell: (row) => (
                            <DataTableText>{row.account_number}</DataTableText>
                        ),
                    },
                    {
                        id: 'holder_name',
                        header: t('Atas nama'),
                        width: 200,
                        cell: (row) => (
                            <DataTableText>{row.holder_name}</DataTableText>
                        ),
                    },
                    {
                        id: 'preferred',
                        header: t('Utama'),
                        width: 90,
                        cell: (row) =>
                            row.is_preferred ? (
                                <Badge variant="outline">{t('Utama')}</Badge>
                            ) : null,
                    },
                ]}
            />
            {open && (
                <PageDialog
                    open
                    onOpenChange={(next) => {
                        if (!next) setOpen(null);
                    }}
                >
                    <PageDialogContent title={t('Rekening vendor')}>
                        <AccountCard
                            key={
                                open === 'new'
                                    ? 'new'
                                    : `${open.id}:${open.version}`
                            }
                            vendor={vendor}
                            account={open === 'new' ? null : open}
                            canManage={canManage}
                            onSaved={(saved) => {
                                setOpen(saved);
                                reload();
                            }}
                            onClose={() => {
                                setOpen(null);
                                reload();
                            }}
                        />
                    </PageDialogContent>
                </PageDialog>
            )}
        </div>
    );
}
