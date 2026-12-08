import { ActionButton } from '@operations-metta/ui/action-button';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { Select } from '@operations-metta/ui/select';
import { useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    type ApiBody,
} from '../../../platform/shell/index.ts';
import {
    paymentTermsChoice,
    PaymentTermsLookup,
    paymentTermsText,
} from '../payment-terms/payment-terms-lookup.tsx';
import {
    useVendorBankAccounts,
    vendorBankAccountText,
    VendorBankAccounts,
} from '../vendor-bank-account/vendor-bank-accounts.tsx';

export type Vendor = ApiBody<'purchasingVendorList'>['data'][number];
type Errors = Record<string, string[]>;

const statuses = [
    { value: 'active', label: 'Aktif' },
    { value: 'inactive', label: 'Nonaktif' },
];
const isStatus = (value: string | null): value is Vendor['status'] =>
    value === 'active' || value === 'inactive';

// Nilai pilihan "tanpa rekening utama"; Select menganggap nilai kosong sebagai belum memilih.
const NO_PREFERRED = 'none';

// Kartu vendor, dipakai daftar vendor dan pilihan Baru di dokumen penerimaan. Nomor terbit saat vendor disimpan.
export function VendorCard({
    vendor,
    canManage,
    portalContainer,
    onSaved,
    onClose,
}: {
    vendor: Vendor | null;
    canManage: boolean;
    portalContainer: RefObject<HTMLElement | null>;
    onSaved: (vendor: Vendor) => void;
    onClose: () => void;
}): ReactNode {
    const editing = vendor === null || canManage;
    const blank = {
        name: vendor?.name ?? '',
        tax_number: vendor?.tax_number ?? '',
        status: vendor?.status ?? 'active',
        payment_terms: vendor?.payment_terms ?? null,
        preferred: vendor?.preferred_bank_account?.id ?? NO_PREFERRED,
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [message, setMessage] = useState<string | null>(null);
    const dirty = JSON.stringify(form) !== JSON.stringify(blank);
    const t = useT();
    const accounts = useVendorBankAccounts(vendor?.id ?? null);
    const accountChoices = [
        { value: NO_PREFERRED, label: 'Tanpa rekening utama' },
        ...(accounts.data?.data ?? []).map((account) => ({
            value: account.id,
            label: vendorBankAccountText(account, t),
        })),
    ];
    usePageDialogRecord({
        recordTitle: vendor ? `${vendor.number} ${vendor.name}` : 'Vendor baru',
        editing,
        dirty,
    });

    const save = async () => {
        setBusy(true);
        setErrors({});
        setMessage(null);
        const body = {
            name: form.name,
            tax_number: form.tax_number || null,
            status: form.status,
            payment_terms_id: form.payment_terms?.id ?? null,
            // Vendor baru belum punya rekening.
            ...(vendor
                ? {
                      preferred_bank_account_id:
                          form.preferred === NO_PREFERRED
                              ? null
                              : form.preferred,
                  }
                : {}),
        };
        try {
            const { body: saved } = vendor
                ? await api.purchasingVendorUpdate({
                      params: { id: vendor.id },
                      body: { ...body, version: vendor.version },
                  })
                : await api.purchasingVendorCreate({ body });
            toast.success(vendor ? 'Vendor diperbarui.' : 'Vendor dibuat.');
            onSaved(saved.data);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, 'Vendor belum disimpan.'));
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
                                if (!vendor) {
                                    onClose();
                                    return;
                                }
                                setForm(blank);
                                setErrors({});
                            }}
                        />
                    </>
                )}
            </PageDialogToolbar>
            <FormErrorHeader
                errors={errors}
                message={message}
                operation="Vendor belum disimpan"
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl
                        error={errors.name?.[0]}
                        hint="Nama organisasi vendor di buku alamat."
                    >
                        <Input
                            label="Nama vendor"
                            required
                            maxLength={200}
                            data-error-field="name"
                            value={form.name}
                            readOnly={!editing}
                            onChange={(event) =>
                                setForm({ ...form, name: event.target.value })
                            }
                        />
                    </FormControl>
                    <FormControl error={errors.tax_number?.[0]}>
                        <Input
                            label="NPWP"
                            maxLength={32}
                            data-error-field="tax_number"
                            value={form.tax_number}
                            readOnly={!editing}
                            onChange={(event) =>
                                setForm({
                                    ...form,
                                    tax_number: event.target.value,
                                })
                            }
                        />
                    </FormControl>
                    {editing ? (
                        <PaymentTermsLookup
                            label="Termin pembayaran"
                            field="payment_terms_id"
                            value={form.payment_terms}
                            onChange={(terms) =>
                                setForm({
                                    ...form,
                                    payment_terms: paymentTermsChoice(terms),
                                })
                            }
                            error={errors.payment_terms_id?.[0]}
                            hint="Disalin ke purchase order dan faktur pembelian baru dari vendor ini, dan boleh diganti di dokumen itu."
                            portalContainer={portalContainer}
                        />
                    ) : (
                        <FormControl>
                            <Input
                                label="Termin pembayaran"
                                readOnly
                                value={paymentTermsText(form.payment_terms)}
                            />
                        </FormControl>
                    )}
                    <FormControl
                        error={errors.status?.[0]}
                        hint="Vendor nonaktif tidak bisa dipilih di penerimaan baru."
                        data-error-field="status"
                    >
                        {editing ? (
                            <Select
                                label="Status"
                                items={statuses}
                                value={form.status}
                                portalContainer={portalContainer}
                                onValueChange={(value) => {
                                    if (isStatus(value))
                                        setForm({ ...form, status: value });
                                }}
                            />
                        ) : (
                            <Input
                                label="Status"
                                readOnly
                                value={
                                    form.status === 'active'
                                        ? 'Aktif'
                                        : 'Nonaktif'
                                }
                            />
                        )}
                    </FormControl>
                    {vendor && (
                        <FormControl
                            error={errors.preferred_bank_account_id?.[0]}
                            hint="Terisi sebagai rekening tujuan di pembayaran baru ke vendor ini, dan boleh diganti di pembayaran itu."
                            data-error-field="preferred_bank_account_id"
                        >
                            {editing ? (
                                <Select
                                    label="Rekening utama"
                                    items={accountChoices}
                                    value={form.preferred}
                                    portalContainer={portalContainer}
                                    onValueChange={(value) =>
                                        setForm({
                                            ...form,
                                            preferred: value ?? NO_PREFERRED,
                                        })
                                    }
                                />
                            ) : (
                                <Input
                                    label="Rekening utama"
                                    readOnly
                                    value={
                                        vendor.preferred_bank_account
                                            ? vendorBankAccountText(
                                                  vendor.preferred_bank_account,
                                                  t,
                                              )
                                            : ''
                                    }
                                />
                            )}
                        </FormControl>
                    )}
                </FormGrid>
                <CollapsibleSectionGroup
                    defaultValue={['bank-accounts']}
                    className="mt-4"
                >
                    <CollapsibleSection
                        value="bank-accounts"
                        title="Rekening bank"
                    >
                        <VendorBankAccounts vendor={vendor} />
                    </CollapsibleSection>
                </CollapsibleSectionGroup>
            </PageDialogBody>
        </form>
    );
}
