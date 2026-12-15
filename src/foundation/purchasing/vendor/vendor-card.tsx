import { ActionButton } from '@operations-metta/ui/action-button';
import { FactBox } from '@operations-metta/ui/fact-box';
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
    RecordAttachments,
    type ApiBody,
} from '../../../platform/shell/index.ts';
import {
    paymentTermsChoice,
    PaymentTermsLookup,
    paymentTermsText,
} from '../payment-terms/payment-terms-lookup.tsx';

export type Vendor = ApiBody<'purchasingVendorList'>['data'][number];
type Errors = Record<string, string[]>;

const statuses = [
    { value: 'active', label: 'Aktif' },
    { value: 'inactive', label: 'Nonaktif' },
];
const isStatus = (value: string | null): value is Vendor['status'] =>
    value === 'active' || value === 'inactive';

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
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [message, setMessage] = useState<string | null>(null);
    const [factBoxToolbar, setFactBoxToolbar] = useState<HTMLDivElement | null>(
        null,
    );
    const dirty = JSON.stringify(form) !== JSON.stringify(blank);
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
                <div
                    ref={setFactBoxToolbar}
                    className="ms-auto flex items-center gap-1"
                />
            </PageDialogToolbar>
            <FormErrorHeader
                errors={errors}
                message={message}
                operation="Vendor belum disimpan"
            />
            <PageDialogBody className="py-3">
                <FactBox
                    toolbarContainer={factBoxToolbar}
                    details={<VendorFacts vendor={vendor} />}
                    attachments={
                        <RecordAttachments
                            recordType="vendors"
                            recordId={vendor?.id ?? null}
                        />
                    }
                >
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
                                    setForm({
                                        ...form,
                                        name: event.target.value,
                                    })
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
                                        payment_terms:
                                            paymentTermsChoice(terms),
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
                    </FormGrid>
                </FactBox>
            </PageDialogBody>
        </form>
    );
}

// Ringkasan vendor di tab Detail FactBox.
function VendorFacts({ vendor }: { vendor: Vendor | null }): ReactNode {
    const t = useT();
    if (!vendor)
        return (
            <p className="px-1 text-sm text-muted-foreground">
                {t('Nomor vendor terbit saat disimpan.')}
            </p>
        );
    return (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-1 text-sm">
            <dt className="text-muted-foreground">{t('Nomor')}</dt>
            <dd>{vendor.number}</dd>
            <dt className="text-muted-foreground">{t('Termin pembayaran')}</dt>
            <dd>{paymentTermsText(vendor.payment_terms) || '—'}</dd>
        </dl>
    );
}
