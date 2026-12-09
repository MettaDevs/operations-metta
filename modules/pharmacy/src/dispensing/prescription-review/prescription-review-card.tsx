import { ActionButton } from '@operations-metta/ui/action-button';
import { Button } from '@operations-metta/ui/button';
import { FieldLegend, FieldSet } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useI18n, useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { Label } from '@operations-metta/ui/label';
import {
    PageDialogBody,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { RadioGroup, RadioGroupItem } from '@operations-metta/ui/radio-group';
import { Textarea } from '@operations-metta/ui/textarea';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    type ApiBody,
    type ErrorAction,
} from '@core/platform/shell/index.ts';
import { Fact } from '../prescription/prescription-display.tsx';
import type {
    clinicalBooleanFields,
    conformityFields,
    ReviewConformity,
} from './prescription-review.schema.ts';

type Prescription = ApiBody<'pharmacyDispensingShow'>['data']['prescription'];
type ReviewView = ApiBody<'pharmacyPrescriptionReviewShow'>;
type StoredReview = ReviewView['data'];

type ConformityField = (typeof conformityFields)[number];
type BooleanField = (typeof clinicalBooleanFields)[number];

type ReviewDraft = Record<ConformityField, ReviewConformity | null> &
    Record<BooleanField, boolean | null> & {
        notes: string;
    };

export const prescriptionReviewQueryKey = (prescriptionId: string) =>
    ['pharmacy-prescription-review', prescriptionId] as const;

function emptyDraft(): ReviewDraft {
    return {
        admin_identitas_pasien: null,
        admin_identitas_dokter: null,
        admin_tanggal_resep: null,
        admin_unit_asal: null,
        farmasetik_sediaan: null,
        farmasetik_dosis_jumlah: null,
        farmasetik_stabilitas: null,
        farmasetik_aturan_pakai: null,
        klinis_tepat_indikasi: null,
        klinis_duplikasi: null,
        klinis_alergi: null,
        klinis_kontraindikasi: null,
        klinis_interaksi: null,
        notes: '',
    };
}

function safeDefaultsDraft(notes: string): ReviewDraft {
    return {
        admin_identitas_pasien: 'sesuai',
        admin_identitas_dokter: 'sesuai',
        admin_tanggal_resep: 'sesuai',
        admin_unit_asal: 'sesuai',
        farmasetik_sediaan: 'sesuai',
        farmasetik_dosis_jumlah: 'sesuai',
        farmasetik_stabilitas: 'sesuai',
        farmasetik_aturan_pakai: 'sesuai',
        klinis_tepat_indikasi: 'sesuai',
        klinis_duplikasi: false,
        klinis_alergi: false,
        klinis_kontraindikasi: false,
        klinis_interaksi: false,
        notes,
    };
}

function draftFromStored(review: StoredReview): ReviewDraft {
    if (!review) return emptyDraft();
    return {
        admin_identitas_pasien: review.admin_identitas_pasien,
        admin_identitas_dokter: review.admin_identitas_dokter,
        admin_tanggal_resep: review.admin_tanggal_resep,
        admin_unit_asal: review.admin_unit_asal,
        farmasetik_sediaan: review.farmasetik_sediaan,
        farmasetik_dosis_jumlah: review.farmasetik_dosis_jumlah,
        farmasetik_stabilitas: review.farmasetik_stabilitas,
        farmasetik_aturan_pakai: review.farmasetik_aturan_pakai,
        klinis_tepat_indikasi: review.klinis_tepat_indikasi,
        klinis_duplikasi: review.klinis_duplikasi,
        klinis_alergi: review.klinis_alergi,
        klinis_kontraindikasi: review.klinis_kontraindikasi,
        klinis_interaksi: review.klinis_interaksi,
        notes: review.notes ?? '',
    };
}

function formatDateTime(iso: string, formatRegion: string): string {
    return new Intl.DateTimeFormat(formatRegion, {
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(new Date(iso));
}

function formatBirth(
    birthDate: string | null,
    formatRegion: string,
    t: TranslateFn,
): string | null {
    if (!birthDate) return null;
    const born = new Date(`${birthDate}T00:00:00`);
    const now = new Date();
    let years = now.getFullYear() - born.getFullYear();
    if (
        now.getMonth() < born.getMonth() ||
        (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())
    )
        years -= 1;
    const dateLabel = new Intl.DateTimeFormat(formatRegion, {
        dateStyle: 'medium',
    }).format(born);
    return `${dateLabel} (${t('{years} th', { years })})`;
}

export function PrescriptionReviewCard({
    prescription,
    onDone,
}: {
    prescription: Prescription;
    onDone: () => void;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();
    const key = prescriptionReviewQueryKey(prescription.id);
    const stored = useQuery({
        queryKey: key,
        queryFn: async () =>
            (
                await api.pharmacyPrescriptionReviewShow({
                    params: { id: prescription.id },
                })
            ).body,
        refetchOnWindowFocus: false,
    });

    if (!stored.data)
        return (
            <div className="space-y-3 p-6">
                <p
                    role={stored.isError ? 'alert' : 'status'}
                    className={
                        stored.isError
                            ? 'text-sm text-destructive'
                            : 'text-sm text-muted-foreground'
                    }
                >
                    {stored.isError
                        ? errorText(
                              stored.error,
                              t('Pengkajian resep belum dapat dimuat.'),
                              t,
                          )
                        : t('Memuat pengkajian resep…')}
                </p>
                {stored.isError && (
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => void stored.refetch()}
                    >
                        {t('Coba lagi')}
                    </Button>
                )}
            </div>
        );

    const view = stored.data;
    return (
        <PrescriptionReviewForm
            key={`${view.data?.id ?? 'baru'}:${view.data?.version ?? 0}`}
            prescription={prescription}
            view={view}
            onSaved={(next) => {
                queryClient.setQueryData(key, next);
                onDone();
            }}
            onClose={onDone}
        />
    );
}

function PrescriptionReviewForm({
    prescription,
    view,
    onSaved,
    onClose,
}: {
    prescription: Prescription;
    view: ReviewView;
    onSaved: (next: ReviewView) => void;
    onClose: () => void;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const idPrefix = useId();
    const storedReview = view.data;
    const cancelled = prescription.queue_status === 'dibatalkan';
    const editing = !cancelled && view.permissions.review;
    const initial = draftFromStored(storedReview);
    const [draft, setDraft] = useState<ReviewDraft>(initial);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [errorActions, setErrorActions] = useState<readonly ErrorAction[]>(
        [],
    );
    const [message, setMessage] = useState<string | null>(null);

    const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
    usePageDialogRecord({
        recordTitle: t('Pengkajian resep {number}', {
            number: prescription.prescription_number,
        }),
        editing,
        dirty: editing && dirty,
    });

    const administrativeItems: {
        field: ConformityField;
        code: string;
        label: string;
    }[] = [
        {
            field: 'admin_identitas_pasien',
            code: '1.1',
            label: t(
                'Apakah nama, umur, jenis kelamin, berat badan dan tinggi badan pasien sudah sesuai?',
            ),
        },
        {
            field: 'admin_identitas_dokter',
            code: '1.2',
            label: t(
                'Apakah nama, nomor ijin, alamat dan paraf dokter sudah sesuai?',
            ),
        },
        {
            field: 'admin_tanggal_resep',
            code: '1.3',
            label: t('Apakah tanggal resep sudah sesuai?'),
        },
        {
            field: 'admin_unit_asal',
            code: '1.4',
            label: t('Apakah ruangan/unit asal resep sudah sesuai?'),
        },
    ];

    const pharmaceuticalItems: {
        field: ConformityField;
        code: string;
        label: string;
    }[] = [
        {
            field: 'farmasetik_sediaan',
            code: '2.1',
            label: t(
                'Apakah nama obat, bentuk dan kekuatan sediaan sudah sesuai?',
            ),
        },
        {
            field: 'farmasetik_dosis_jumlah',
            code: '2.2',
            label: t('Apakah dosis dan jumlah obat sudah sesuai?'),
        },
        {
            field: 'farmasetik_stabilitas',
            code: '2.3',
            label: t('Apakah stabilitas obat sudah sesuai?'),
        },
        {
            field: 'farmasetik_aturan_pakai',
            code: '2.4',
            label: t('Apakah aturan dan cara penggunaan obat sudah sesuai?'),
        },
    ];

    const clinicalConformityItem: {
        field: ConformityField;
        code: string;
        label: string;
    } = {
        field: 'klinis_tepat_indikasi',
        code: '3.1',
        label: t(
            'Apakah ketepatan indikasi, dosis, dan waktu penggunaan obat sudah sesuai?',
        ),
    };

    const clinicalBooleanItems: {
        field: BooleanField;
        code: string;
        label: string;
    }[] = [
        {
            field: 'klinis_duplikasi',
            code: '3.2',
            label: t('Apakah terdapat duplikasi pengobatan?'),
        },
        {
            field: 'klinis_alergi',
            code: '3.3',
            label: t(
                'Apakah terdapat Alergi dan Reaksi Obat yang Tidak Dikehendaki (ROTD)?',
            ),
        },
        {
            field: 'klinis_kontraindikasi',
            code: '3.4',
            label: t('Apakah terdapat kontraindikasi pengobatan?'),
        },
        {
            field: 'klinis_interaksi',
            code: '3.5',
            label: t('Apakah terdapat interaksi obat?'),
        },
    ];

    const conformityOptions: { value: ReviewConformity; label: string }[] = [
        { value: 'sesuai', label: t('Sesuai') },
        { value: 'tidak_sesuai', label: t('Tidak Sesuai') },
    ];

    const booleanOptions: { value: 'ya' | 'tidak'; label: string }[] = [
        { value: 'ya', label: t('Ya') },
        { value: 'tidak', label: t('Tidak') },
    ];

    const clearFieldError = (field: string) => {
        setErrors((current) => {
            if (!(field in current)) return current;
            const next = { ...current };
            delete next[field];
            return next;
        });
    };

    const applySafeDefaults = () => {
        setDraft((current) => safeDefaultsDraft(current.notes));
        setErrors({});
        setErrorActions([]);
        setMessage(null);
    };

    const save = async () => {
        if (!editing) return;
        const missing: Record<string, string[]> = {};
        for (const item of [
            ...administrativeItems,
            ...pharmaceuticalItems,
            clinicalConformityItem,
        ]) {
            const value = draft[item.field];
            if (value !== 'sesuai' && value !== 'tidak_sesuai')
                missing[item.field] = [t('Pilih Sesuai atau Tidak Sesuai.')];
        }
        for (const item of clinicalBooleanItems) {
            if (draft[item.field] === null)
                missing[item.field] = [t('Pilih Ya atau Tidak.')];
        }

        setMessage(null);
        setErrorActions([]);
        if (Object.keys(missing).length) {
            setErrors(missing);
            return;
        }

        const conformity = (field: ConformityField) => {
            const value = draft[field];
            if (value !== 'sesuai' && value !== 'tidak_sesuai')
                throw new Error(`Missing conformity value for ${field}`);
            return value;
        };
        const flag = (field: BooleanField) => draft[field] === true;

        const body = {
            admin_identitas_pasien: conformity('admin_identitas_pasien'),
            admin_identitas_dokter: conformity('admin_identitas_dokter'),
            admin_tanggal_resep: conformity('admin_tanggal_resep'),
            admin_unit_asal: conformity('admin_unit_asal'),
            farmasetik_sediaan: conformity('farmasetik_sediaan'),
            farmasetik_dosis_jumlah: conformity('farmasetik_dosis_jumlah'),
            farmasetik_stabilitas: conformity('farmasetik_stabilitas'),
            farmasetik_aturan_pakai: conformity('farmasetik_aturan_pakai'),
            klinis_tepat_indikasi: conformity('klinis_tepat_indikasi'),
            klinis_duplikasi: flag('klinis_duplikasi'),
            klinis_alergi: flag('klinis_alergi'),
            klinis_kontraindikasi: flag('klinis_kontraindikasi'),
            klinis_interaksi: flag('klinis_interaksi'),
            notes: draft.notes.trim() || null,
            version: storedReview?.version ?? null,
        };

        setBusy(true);
        setErrors({});
        try {
            const { body: next } = await api.pharmacyPrescriptionReviewSave({
                params: { id: prescription.id },
                body,
            });
            toast.success(
                t('Pengkajian resep {number} disimpan.', {
                    number: prescription.prescription_number,
                }),
            );
            onSaved(next);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422) {
                setErrors(caught.errors);
                setErrorActions(caught.actions);
            } else {
                setMessage(
                    errorText(caught, t('Pengkajian resep belum disimpan.'), t),
                );
            }
        } finally {
            setBusy(false);
        }
    };

    const renderConformityRow = (item: {
        field: ConformityField;
        code: string;
        label: string;
    }) => (
        <FormControl key={item.field} error={errors[item.field]?.[0]}>
            <div
                data-error-field={item.field}
                className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between"
            >
                <span className="text-sm font-medium">
                    {`${item.code} ${item.label}`}
                </span>
                <RadioGroup
                    aria-label={item.label}
                    disabled={!editing || busy}
                    value={draft[item.field] ?? ''}
                    onValueChange={(value) => {
                        if (value !== 'sesuai' && value !== 'tidak_sesuai')
                            return;
                        clearFieldError(item.field);
                        setDraft((current) => ({
                            ...current,
                            [item.field]: value,
                        }));
                    }}
                    className="flex shrink-0 flex-row gap-4"
                >
                    {conformityOptions.map((option) => (
                        <div
                            key={option.value}
                            className="flex items-center gap-2"
                        >
                            <RadioGroupItem
                                id={`${idPrefix}-${item.field}-${option.value}`}
                                value={option.value}
                            />
                            <Label
                                htmlFor={`${idPrefix}-${item.field}-${option.value}`}
                                className="font-normal"
                            >
                                {option.label}
                            </Label>
                        </div>
                    ))}
                </RadioGroup>
            </div>
        </FormControl>
    );

    const renderBooleanRow = (item: {
        field: BooleanField;
        code: string;
        label: string;
    }) => {
        const currentValue = draft[item.field];
        return (
            <FormControl key={item.field} error={errors[item.field]?.[0]}>
                <div
                    data-error-field={item.field}
                    className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between"
                >
                    <span className="text-sm font-medium">
                        {`${item.code} ${item.label}`}
                    </span>
                    <RadioGroup
                        aria-label={item.label}
                        disabled={!editing || busy}
                        value={
                            currentValue === null
                                ? ''
                                : currentValue
                                  ? 'ya'
                                  : 'tidak'
                        }
                        onValueChange={(value) => {
                            if (value !== 'ya' && value !== 'tidak') return;
                            clearFieldError(item.field);
                            setDraft((current) => ({
                                ...current,
                                [item.field]: value === 'ya',
                            }));
                        }}
                        className="flex shrink-0 flex-row gap-4"
                    >
                        {booleanOptions.map((option) => (
                            <div
                                key={option.value}
                                className="flex items-center gap-2"
                            >
                                <RadioGroupItem
                                    id={`${idPrefix}-${item.field}-${option.value}`}
                                    value={option.value}
                                />
                                <Label
                                    htmlFor={`${idPrefix}-${item.field}-${option.value}`}
                                    className="font-normal"
                                >
                                    {option.label}
                                </Label>
                            </div>
                        ))}
                    </RadioGroup>
                </div>
            </FormControl>
        );
    };

    return (
        <form
            noValidate
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void save();
            }}
        >
            {editing && (
                <PageDialogToolbar>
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
                            if (storedReview) {
                                setDraft(initial);
                                setErrors({});
                                setErrorActions([]);
                                setMessage(null);
                            } else {
                                onClose();
                            }
                        }}
                    />
                    <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        title={t('Isi seluruh butir sesuai standar aman.')}
                        onClick={applySafeDefaults}
                    >
                        <CheckCheck aria-hidden="true" />
                        {t('Isi standar aman')}
                    </Button>
                </PageDialogToolbar>
            )}
            <FormErrorHeader
                errors={errors}
                errorActions={errorActions}
                message={message}
                operation={t('Pengkajian resep belum disimpan')}
            />
            <PageDialogBody className="space-y-5 py-3">
                {!editing && (
                    <p className="text-sm text-muted-foreground">
                        {cancelled
                            ? t(
                                  'Resep ini sudah dibatalkan sehingga pengkajian bersifat baca saja.',
                              )
                            : t(
                                  'Anda hanya memiliki akses lihat untuk pengkajian resep.',
                              )}
                    </p>
                )}
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md border p-3 text-sm md:grid-cols-4">
                    <Fact label={t('No resep')}>
                        {prescription.prescription_number}
                    </Fact>
                    <Fact label={t('Diterbitkan')}>
                        {formatDateTime(prescription.issued_at, formatRegion)}
                    </Fact>
                    <Fact label={t('Dokter')}>{prescription.doctor_name}</Fact>
                    <Fact label={t('Ruangan / unit asal')}>
                        {`${prescription.section_name} · ${prescription.operating_unit_name}`}
                    </Fact>
                    <Fact label={t('Pasien')}>{prescription.patient_name}</Fact>
                    <Fact label={t('NRM')}>
                        {prescription.medical_record_number}
                    </Fact>
                    <Fact label={t('Tanggal lahir')}>
                        {formatBirth(prescription.birth_date, formatRegion, t)}
                    </Fact>
                    {storedReview && (
                        <Fact label={t('Pengkaji')}>
                            {`${storedReview.reviewer.name} · ${formatDateTime(storedReview.reviewed_at, formatRegion)}`}
                        </Fact>
                    )}
                </dl>

                <FieldSet className="gap-1 divide-y">
                    <FieldLegend className="text-sm">
                        {t('1. Persyaratan Administrasi')}
                    </FieldLegend>
                    {administrativeItems.map(renderConformityRow)}
                </FieldSet>

                <FieldSet className="gap-1 divide-y">
                    <FieldLegend className="text-sm">
                        {t('2. Persyaratan Farmasetik')}
                    </FieldLegend>
                    {pharmaceuticalItems.map(renderConformityRow)}
                </FieldSet>

                <FieldSet className="gap-1 divide-y">
                    <FieldLegend className="text-sm">
                        {t('3. Persyaratan Klinis')}
                    </FieldLegend>
                    {renderConformityRow(clinicalConformityItem)}
                    {clinicalBooleanItems.map(renderBooleanRow)}
                </FieldSet>

                <FormGrid columns={1}>
                    <FormControl
                        error={errors.notes?.[0]}
                        hint={t(
                            'Catatan tambahan hasil pengkajian resep (opsional, maksimal 500 karakter).',
                        )}
                    >
                        <Textarea
                            label={t('Catatan pengkajian')}
                            maxLength={500}
                            rows={2}
                            readOnly={!editing}
                            data-error-field="notes"
                            value={draft.notes}
                            onChange={(event) => {
                                clearFieldError('notes');
                                setDraft((current) => ({
                                    ...current,
                                    notes: event.target.value,
                                }));
                            }}
                        />
                    </FormControl>
                </FormGrid>
            </PageDialogBody>
        </form>
    );
}
