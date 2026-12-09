import { ActionButton } from '@operations-metta/ui/action-button';
import { Button } from '@operations-metta/ui/button';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { Switch } from '@operations-metta/ui/switch';
import { InlineOptionLookup } from './inline-option-lookup.tsx';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useQueryClient } from '@tanstack/react-query';
import { VaccineDoseUnitSelect } from './vaccine-dose-unit-select.tsx';
import { normalizeVaccineDoseUnit } from './vaccine-dose-unit.ts';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';

export type Vaccine = ApiBody<'healthcareVaccineList'>['data'][number];
export type VaccineMetadata = ApiBody<'healthcareVaccineMetadata'>;

const EMPTY_VALUE = '__none__';
const PROGRAM_REASONS = [
    'IM-Dasar',
    'IM-Baduta',
    'IM-SD',
    'IM-WUS',
    'IM-Tambahan',
    'IM-Khusus',
    'IM-Pilihan',
] as const satisfies readonly NonNullable<Vaccine['program_reason']>[];

export function VaccineCard({
    vaccine,
    metadata,
    onSaved,
    onClose,
}: {
    vaccine: Vaccine | null;
    metadata: VaccineMetadata;
    onSaved: (vaccine: Vaccine) => void;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();
    const { permissions, categories, drugs } = metadata;
    const editing = vaccine === null ? permissions.create : permissions.update;
    const blank = {
        category_id: vaccine?.category_id ?? categories[0]?.id ?? '',
        code: vaccine?.code ?? '',
        name: vaccine?.name ?? '',
        age_group: vaccine?.age_group ?? ('semua' as const),
        drug_id: vaccine?.drug_id ?? null,
        cvx_group_code: vaccine?.cvx_group_code ?? '',
        cvx_code: vaccine?.cvx_code ?? '',
        program_reason: vaccine?.program_reason ?? null,
        default_dose_number: String(vaccine?.default_dose_number ?? 1),
        route_code: vaccine?.route_code ?? ('IM' as const),
        default_dose_quantity: String(vaccine?.default_dose_quantity ?? 0.5),
        dose_unit: normalizeVaccineDoseUnit(vaccine?.dose_unit) ?? 'mL',
        sort_order: String(vaccine?.sort_order ?? 0),
        is_active: vaccine?.is_active ?? true,
    };
    const [form, setForm] = useState(blank);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const { confirm, confirmation } = useConfirmation();
    const portalContainer = useRef<HTMLDivElement>(null);

    const recordTitle = vaccine
        ? `${vaccine.code} ${vaccine.name}`
        : t('Vaksin baru');
    const dirty = JSON.stringify(form) !== JSON.stringify(blank);
    usePageDialogRecord({
        recordTitle,
        editing,
        dirty,
    });

    const selectedDrug =
        drugs.find((item) => item.id === form.drug_id) ??
        (form.drug_id && vaccine?.drug_id === form.drug_id && vaccine.drug_name
            ? {
                  id: form.drug_id,
                  code: vaccine.drug_code ?? '',
                  name: vaccine.drug_name,
                  kfa_code: vaccine.kfa_code,
              }
            : null);

    const save = async () => {
        setBusy(true);
        setErrors({});
        setMessage(null);
        const payload = {
            category_id: form.category_id,
            code: form.code,
            name: form.name,
            age_group: form.age_group,
            drug_id: form.drug_id,
            cvx_group_code: form.cvx_group_code.trim() || null,
            cvx_code: form.cvx_code.trim() || null,
            program_reason: form.program_reason,
            default_dose_number: Number(form.default_dose_number) || 1,
            route_code: form.route_code,
            default_dose_quantity: Number(form.default_dose_quantity) || 0.5,
            dose_unit: normalizeVaccineDoseUnit(form.dose_unit) ?? 'mL',
            sort_order: Number(form.sort_order) || 0,
            is_active: form.is_active,
        };
        try {
            const { body: saved } = vaccine
                ? await api.healthcareVaccineUpdate({
                      params: { id: vaccine.id },
                      body: { ...payload, version: vaccine.version },
                  })
                : await api.healthcareVaccineCreate({ body: payload });
            await queryClient.invalidateQueries({
                queryKey: orpc.healthcareVaccineList.key(),
            });
            toast.success(
                vaccine ? t('Vaksin diperbarui.') : t('Vaksin ditambahkan.'),
            );
            onSaved(saved.data);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, t('Vaksin belum disimpan.')));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!vaccine) return;
        const accepted = await confirm({
            title: t('Hapus vaksin {name}?', { name: vaccine.name }),
            description: t(
                'Vaksin yang sudah dipakai pada catatan imunisasi pasien tidak dapat dihapus.',
            ),
            confirmLabel: t('Hapus'),
            destructive: true,
        });
        if (!accepted) return;
        setBusy(true);
        try {
            await api.healthcareVaccineDelete({
                params: { id: vaccine.id },
                body: { version: vaccine.version },
            });
            toast.success(t('Vaksin dihapus.'));
            onClose();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, t('Vaksin belum dihapus.')));
        } finally {
            setBusy(false);
        }
    };

    const categoryItems = categories.map((item) => ({
        value: item.id,
        label: item.name,
    }));

    return (
        <div ref={portalContainer} className="flex min-h-0 flex-1 flex-col">
            <form
                noValidate
                className="flex min-h-0 flex-1 flex-col"
                onSubmit={(event) => {
                    event.preventDefault();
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
                                    if (!vaccine) {
                                        onClose();
                                        return;
                                    }
                                    setForm(blank);
                                    setErrors({});
                                }}
                            />
                        </>
                    )}
                    {vaccine && permissions.delete && (
                        <ActionButton
                            action="delete"
                            disabled={busy}
                            onClick={() => void remove()}
                        />
                    )}
                </PageDialogToolbar>
                <FormErrorHeader
                    errors={errors}
                    message={message}
                    operation={t('Vaksin belum disimpan')}
                />
                <PageDialogBody className="py-3">
                    <FormGrid>
                        <FormControl
                            error={errors.category_id?.[0]}
                            data-error-field="category_id"
                        >
                            <InlineOptionLookup
                                label={t('Kategori vaksin')}
                                required
                                editable={editing}
                                portalContainer={portalContainer}
                                items={categoryItems}
                                value={form.category_id}
                                onChange={(value) => {
                                    if (value)
                                        setForm({
                                            ...form,
                                            category_id: value,
                                        });
                                }}
                                emptyMessage={t('Kategori tidak ditemukan.')}
                            />
                        </FormControl>
                        <FormControl
                            error={errors.age_group?.[0]}
                            data-error-field="age_group"
                        >
                            <InlineOptionLookup
                                label={t('Sasaran usia')}
                                editable={editing}
                                portalContainer={portalContainer}
                                items={[
                                    { value: 'anak', label: t('Anak') },
                                    { value: 'dewasa', label: t('Dewasa') },
                                    { value: 'semua', label: t('Semua usia') },
                                ]}
                                value={form.age_group}
                                onChange={(value) => {
                                    if (
                                        value === 'anak' ||
                                        value === 'dewasa' ||
                                        value === 'semua'
                                    )
                                        setForm({ ...form, age_group: value });
                                }}
                                emptyMessage={t('Sasaran tidak ditemukan.')}
                            />
                        </FormControl>
                        <FormControl error={errors.code?.[0]}>
                            <Input
                                label={t('Kode vaksin')}
                                required
                                maxLength={30}
                                data-error-field="code"
                                value={form.code}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        code: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl error={errors.name?.[0]}>
                            <Input
                                label={t('Nama vaksin')}
                                required
                                maxLength={150}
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
                        <FormControl
                            error={errors.drug_id?.[0]}
                            hint={t(
                                'Tautkan ke barang obat klinik ini agar stok, kode KFA, dan nomor batch otomatis terbaca di pemeriksaan.',
                            )}
                            data-error-field="drug_id"
                        >
                            <div className="flex items-end gap-2">
                                <div className="min-w-0 flex-1">
                                    <InlineLookup
                                        label={t('Barang obat / KFA bawaan')}
                                        disabled={!editing}
                                        items={drugs}
                                        value={selectedDrug}
                                        displayValue={selectedDrug?.name ?? ''}
                                        onValueChange={(item) =>
                                            setForm({
                                                ...form,
                                                drug_id: item.id,
                                            })
                                        }
                                        getItemValue={(item) => item.id}
                                        getItemLabel={(item) => item.name}
                                        getSearchText={(item) =>
                                            `${item.code} ${item.name} ${item.kfa_code ?? ''}`
                                        }
                                        placeholder={t('Cari barang vaksin…')}
                                        emptyMessage={t(
                                            'Barang tidak ditemukan.',
                                        )}
                                        showDetails={false}
                                        showFullList={false}
                                        portalContainer={portalContainer}
                                        columns={[
                                            {
                                                id: 'code',
                                                header: t('Kode'),
                                                width: 100,
                                                cell: (item) => item.code,
                                            },
                                            {
                                                id: 'name',
                                                header: t('Nama'),
                                                width: 220,
                                                cell: (item) => item.name,
                                            },
                                            {
                                                id: 'kfa_code',
                                                header: t('Kode KFA'),
                                                width: 110,
                                                cell: (item) =>
                                                    item.kfa_code ?? '-',
                                            },
                                        ]}
                                    />
                                </div>
                                {editing && form.drug_id && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                            setForm({ ...form, drug_id: null })
                                        }
                                    >
                                        {t('Lepas')}
                                    </Button>
                                )}
                            </div>
                        </FormControl>
                        <FormControl
                            error={errors.program_reason?.[0]}
                            data-error-field="program_reason"
                        >
                            <InlineOptionLookup
                                label={t('Alasan program (SATUSEHAT)')}
                                editable={editing}
                                portalContainer={portalContainer}
                                items={[
                                    {
                                        value: EMPTY_VALUE,
                                        label: t('Tidak ada bawaan'),
                                    },
                                    {
                                        value: 'IM-Dasar',
                                        label: t('IM-Dasar (Imunisasi Dasar)'),
                                    },
                                    {
                                        value: 'IM-Baduta',
                                        label: t('IM-Baduta (Anak < 2 thn)'),
                                    },
                                    {
                                        value: 'IM-SD',
                                        label: t('IM-SD (BIAS Anak Sekolah)'),
                                    },
                                    {
                                        value: 'IM-WUS',
                                        label: t('IM-WUS (Wanita Usia Subur)'),
                                    },
                                    {
                                        value: 'IM-Tambahan',
                                        label: t('IM-Tambahan'),
                                    },
                                    {
                                        value: 'IM-Khusus',
                                        label: t('IM-Khusus'),
                                    },
                                    {
                                        value: 'IM-Pilihan',
                                        label: t('IM-Pilihan'),
                                    },
                                ]}
                                value={form.program_reason ?? EMPTY_VALUE}
                                onChange={(value) =>
                                    setForm({
                                        ...form,
                                        program_reason:
                                            PROGRAM_REASONS.find(
                                                (reason) => reason === value,
                                            ) ?? null,
                                    })
                                }
                                emptyMessage={t('Alasan tidak ditemukan.')}
                            />
                        </FormControl>
                        <FormControl
                            error={errors.cvx_group_code?.[0]}
                            hint={t('Contoh: VG45 (Hep B), VG17 (Pentabio).')}
                        >
                            <Input
                                label={t('Kode CVX Group KFA')}
                                maxLength={20}
                                data-error-field="cvx_group_code"
                                value={form.cvx_group_code}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        cvx_group_code: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl
                            error={errors.cvx_code?.[0]}
                            hint={t(
                                'Kode standar HL7 CVX, misalnya 43 atau 198.',
                            )}
                        >
                            <Input
                                label={t('Kode HL7 CVX')}
                                maxLength={20}
                                data-error-field="cvx_code"
                                value={form.cvx_code}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        cvx_code: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl
                            error={errors.route_code?.[0]}
                            data-error-field="route_code"
                        >
                            <InlineOptionLookup
                                label={t('Rute pemberian')}
                                editable={editing}
                                portalContainer={portalContainer}
                                items={[
                                    {
                                        value: 'IM',
                                        code: 'IM',
                                        label: t('IM (Intramuskular)'),
                                    },
                                    {
                                        value: 'PO',
                                        code: 'PO',
                                        label: t('PO (Oral / Tetes)'),
                                    },
                                    {
                                        value: 'SC',
                                        code: 'SC',
                                        label: t('SC (Subkutan)'),
                                    },
                                    {
                                        value: 'ID',
                                        code: 'ID',
                                        label: t('ID (Intradermal)'),
                                    },
                                ]}
                                value={form.route_code}
                                onChange={(value) => {
                                    if (
                                        value === 'IM' ||
                                        value === 'PO' ||
                                        value === 'SC' ||
                                        value === 'ID'
                                    )
                                        setForm({ ...form, route_code: value });
                                }}
                                emptyMessage={t('Rute tidak ditemukan.')}
                            />
                        </FormControl>
                        <FormControl error={errors.default_dose_number?.[0]}>
                            <Input
                                label={t('Nomor dosis bawaan')}
                                inputMode="numeric"
                                data-error-field="default_dose_number"
                                value={form.default_dose_number}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        default_dose_number: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl error={errors.default_dose_quantity?.[0]}>
                            <Input
                                label={t('Volume dosis bawaan')}
                                inputMode="decimal"
                                data-error-field="default_dose_quantity"
                                value={form.default_dose_quantity}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        default_dose_quantity:
                                            event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl
                            error={errors.dose_unit?.[0]}
                            data-error-field="dose_unit"
                        >
                            <VaccineDoseUnitSelect
                                label={t('Satuan dosis (UCUM)')}
                                value={form.dose_unit}
                                editable={editing}
                                portalContainer={portalContainer}
                                onChange={(dose_unit) =>
                                    setForm({ ...form, dose_unit })
                                }
                            />
                        </FormControl>
                        <FormControl error={errors.sort_order?.[0]}>
                            <Input
                                label={t('Urutan tampil')}
                                inputMode="numeric"
                                data-error-field="sort_order"
                                value={form.sort_order}
                                readOnly={!editing}
                                onChange={(event) =>
                                    setForm({
                                        ...form,
                                        sort_order: event.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <Field orientation="horizontal" className="w-auto">
                            <Switch
                                id="vaccine-active"
                                checked={form.is_active}
                                disabled={!editing}
                                onCheckedChange={(checked) =>
                                    setForm({ ...form, is_active: checked })
                                }
                            />
                            <FieldLabel htmlFor="vaccine-active">
                                {t('Vaksin aktif')}
                            </FieldLabel>
                        </Field>
                    </FormGrid>
                </PageDialogBody>
                {confirmation}
            </form>
        </div>
    );
}
