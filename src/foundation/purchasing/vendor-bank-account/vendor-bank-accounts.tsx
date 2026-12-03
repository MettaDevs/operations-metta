import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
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

export const vendorBankAccountText = (account: {
    code: string;
    bank_name: string;
    account_number: string;
    holder_name: string;
}) =>
    `${account.code} · ${account.bank_name} ${account.account_number} a.n. ${account.holder_name}`;

const fields = [
    {
        key: 'code',
        label: 'Kode',
        max: 20,
        hint: 'Kode pendek untuk memilih rekening ini, misalnya BCA atau MANDIRI-2.',
    },
    { key: 'bank_name', label: 'Nama bank', max: 100, hint: undefined },
    {
        key: 'account_number',
        label: 'Nomor rekening',
        max: 30,
        hint: undefined,
    },
    {
        key: 'holder_name',
        label: 'Atas nama',
        max: 150,
        hint: 'Nama pemilik rekening seperti tertulis di bank, yang dicocokkan saat transfer.',
    },
] as const;
type Form = Record<(typeof fields)[number]['key'], string>;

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
    const [operation, setOperation] = useState('belum disimpan');
    const { confirm, confirmation } = useConfirmation();
    usePageDialogRecord({
        recordTitle: account
            ? `${vendor.name} · ${account.code}`
            : `Rekening baru ${vendor.name}`,
        editing,
        dirty: JSON.stringify(form) !== JSON.stringify(blank),
    });

    const save = async () => {
        setOperation('belum disimpan');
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
                    ? 'Rekening vendor diperbarui.'
                    : 'Rekening vendor dibuat.',
            );
            onSaved(saved.data);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(caught, 'Rekening vendor belum disimpan.'),
                );
        } finally {
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!account) return;
        if (
            !(await confirm({
                title: `Delete rekening ${account.code}?`,
                description:
                    'Rekening ini tidak bisa dipilih lagi di pembayaran baru. Pembayaran yang sudah diposting tetap mencatatnya.',
                confirmLabel: 'Delete',
                destructive: true,
            }))
        )
            return;
        setOperation('belum dihapus');
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            await api.purchasingVendorBankAccountDelete({
                params: { id: account.id },
                body: { version: account.version },
            });
            toast.success('Rekening vendor dihapus.');
            onClose();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(errorText(caught, 'Rekening vendor belum dihapus.'));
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
                operation={`Rekening vendor ${operation}`}
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl>
                        <Input
                            label="Vendor"
                            readOnly
                            value={`${vendor.number} - ${vendor.name}`}
                        />
                    </FormControl>
                    {fields.map((field) => (
                        <FormControl
                            key={field.key}
                            error={errors[field.key]?.[0]}
                            hint={field.hint}
                        >
                            <Input
                                label={field.label}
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
                Rekening bank bisa ditambahkan setelah vendor disimpan.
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
                              'Rekening vendor belum bisa dimuat.',
                          )
                        : accounts.isPending
                          ? 'Memuat…'
                          : canManage
                            ? 'Belum ada rekening. Pilih Baru untuk menambahkan.'
                            : 'Belum ada rekening.'
                }
                columns={[
                    {
                        id: 'code',
                        header: 'Kode',
                        width: 120,
                        cell: (row) => (
                            <DataTableText>{row.code}</DataTableText>
                        ),
                    },
                    {
                        id: 'bank_name',
                        header: 'Bank',
                        width: 150,
                        cell: (row) => (
                            <DataTableText>{row.bank_name}</DataTableText>
                        ),
                    },
                    {
                        id: 'account_number',
                        header: 'Nomor rekening',
                        width: 170,
                        cell: (row) => (
                            <DataTableText>{row.account_number}</DataTableText>
                        ),
                    },
                    {
                        id: 'holder_name',
                        header: 'Atas nama',
                        width: 200,
                        cell: (row) => (
                            <DataTableText>{row.holder_name}</DataTableText>
                        ),
                    },
                    {
                        id: 'preferred',
                        header: 'Utama',
                        width: 90,
                        cell: (row) =>
                            row.is_preferred ? (
                                <Badge variant="outline">Utama</Badge>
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
                    <PageDialogContent title="Rekening vendor">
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
