import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { DateTimePicker } from '@operations-metta/ui/date-time-picker';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { Select } from '@operations-metta/ui/select';
import { Textarea } from '@operations-metta/ui/textarea';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { toast } from 'sonner';
import { api, errorText, type ApiBody } from '@core/platform/shell/index.ts';
import {
    isLabFastingStatus,
    isLabSpecimenStatus,
    type LabSpecimenStatus,
} from './lab-order.statuses.ts';

type OrderDetail = ApiBody<'healthcareLabOrderShow'>['data'];
type SpecimenRow = OrderDetail['specimens'][number];
type LabMeta = ApiBody<'healthcareLabMetadata'>;

export function LabSpecimenTab({
    order,
    metadata,
    editable,
    onUpdated,
    portalContainer,
    inDialog = false,
}: {
    order: OrderDetail;
    metadata: LabMeta;
    editable: boolean;
    onUpdated: () => void;
    portalContainer?: RefObject<HTMLDivElement | null>;
    inDialog?: boolean;
}): ReactNode {
    const t = useT();
    const [busy, setBusy] = useState(false);
    const [showExtra, setShowExtra] = useState(false);

    const specimenStatusItems: { value: LabSpecimenStatus; label: string }[] = [
        { value: 'available', label: t('Tersedia (available)') },
        { value: 'unavailable', label: t('Tidak tersedia (unavailable)') },
        { value: 'unsatisfactory', label: t('Tidak layak (unsatisfactory)') },
        {
            value: 'entered-in-error',
            label: t('Salah input (entered-in-error)'),
        },
    ];

    const fastingItems: { value: string; label: string }[] = [
        { value: '__none__', label: t('Tidak dicatat') },
        { value: 'F', label: t('Puasa (F)') },
        { value: 'NF', label: t('Tidak puasa (NF)') },
        { value: 'FNA', label: t('Tidak diketahui (FNA)') },
    ];
    const [form, setForm] = useState<{
        specimen_type_id: string;
        status: LabSpecimenStatus;
        national_specimen_number: string;
        quantity: string;
        quantity_unit: string;
        collected_at: string;
        collector_practitioner_id: string;
        collection_method: string;
        body_site: string;
        fasting_status: string;
        fasting_duration_hours: string;
        transported_at: string;
        received_at: string;
        receiver_practitioner_id: string;
        specimen_condition: string;
        expires_at: string;
        responsible_practitioner_id: string;
        note: string;
    }>({
        specimen_type_id: metadata.specimen_types[0]?.id ?? '',
        status: 'available',
        national_specimen_number: '',
        quantity: '',
        quantity_unit: 'mL',
        collected_at: '',
        collector_practitioner_id: '__none__',
        collection_method: '',
        body_site: '',
        fasting_status: '__none__',
        fasting_duration_hours: '',
        transported_at: '',
        received_at: '',
        receiver_practitioner_id: '__none__',
        specimen_condition: 'Baik / Layak',
        expires_at: '',
        responsible_practitioner_id: '__none__',
        note: '',
    });

    const selectedSpecimenType =
        metadata.specimen_types.find((st) => st.id === form.specimen_type_id) ??
        null;
    const selectedUnit =
        metadata.units.find(
            (u) =>
                u.name.toLowerCase() === form.quantity_unit.toLowerCase() ||
                u.code.toLowerCase() === form.quantity_unit.toLowerCase(),
        ) ?? null;
    const selectedCollector =
        metadata.practitioners.find(
            (p) => p.id === form.collector_practitioner_id,
        ) ?? null;
    const selectedReceiver =
        metadata.practitioners.find(
            (p) => p.id === form.receiver_practitioner_id,
        ) ?? null;

    const specimenTypeColumns = [
        {
            id: 'name',
            header: t('Jenis Spesimen'),
            width: 240,
            cell: (item: LabMeta['specimen_types'][number]) => item.name,
        },
        {
            id: 'snomed',
            header: t('Kode SNOMED'),
            width: 130,
            cell: (item: LabMeta['specimen_types'][number]) => item.snomed_code,
        },
    ];

    const unitColumns = [
        {
            id: 'code',
            header: t('Kode'),
            width: 110,
            cell: (item: LabMeta['units'][number]) => item.code,
        },
        {
            id: 'name',
            header: t('Nama'),
            width: 180,
            cell: (item: LabMeta['units'][number]) => item.name,
        },
    ];

    const practitionerColumns = [
        {
            id: 'name',
            header: t('Nama Petugas'),
            width: 220,
            cell: (item: LabMeta['practitioners'][number]) => item.name,
        },
        {
            id: 'profession',
            header: t('Profesi'),
            width: 160,
            cell: (item: LabMeta['practitioners'][number]) =>
                item.profession_name ?? '-',
        },
    ];

    const addSpecimen = async () => {
        setBusy(true);
        try {
            const selectedType = metadata.specimen_types.find(
                (t) => t.id === form.specimen_type_id,
            );
            await api.healthcareLabSpecimenCreate({
                params: { id: order.id },
                body: {
                    specimen_type_id: form.specimen_type_id || null,
                    specimen_type_name: selectedType?.name,
                    snomed_code: selectedType?.snomed_code ?? null,
                    status: form.status,
                    national_specimen_number:
                        form.national_specimen_number || null,
                    quantity: form.quantity || null,
                    quantity_unit: form.quantity_unit || null,
                    ucum_code: form.quantity_unit || null,
                    collected_at: form.collected_at || null,
                    collector_practitioner_id:
                        form.collector_practitioner_id === '__none__'
                            ? null
                            : form.collector_practitioner_id,
                    collection_method: form.collection_method || null,
                    body_site: form.body_site || null,
                    fasting_status: isLabFastingStatus(form.fasting_status)
                        ? form.fasting_status
                        : null,
                    fasting_duration_hours: form.fasting_duration_hours || null,
                    transported_at: form.transported_at || null,
                    received_at: form.received_at || null,
                    receiver_practitioner_id:
                        form.receiver_practitioner_id === '__none__'
                            ? null
                            : form.receiver_practitioner_id,
                    specimen_condition: form.specimen_condition || null,
                    expires_at: form.expires_at || null,
                    responsible_practitioner_id:
                        order.responsible_practitioner_id ?? null,
                    note: form.note || null,
                },
            });
            toast.success(t('Spesimen dicatat.'));
            setForm((prev) => ({
                ...prev,
                national_specimen_number: '',
                quantity: '',
                note: '',
            }));
            onUpdated();
        } catch (caught) {
            toast.error(errorText(caught, t('Spesimen belum tersimpan.')));
        } finally {
            setBusy(false);
        }
    };

    const removeSpecimen = async (specimenId: string, version: number) => {
        setBusy(true);
        try {
            await api.healthcareLabSpecimenDelete({
                params: { id: order.id, specimenId },
                body: { version },
            });
            toast.success(t('Spesimen dihapus.'));
            onUpdated();
        } catch (caught) {
            toast.error(errorText(caught, t('Spesimen belum dihapus.')));
        } finally {
            setBusy(false);
        }
    };

    const columns: DataTableColumn<SpecimenRow>[] = [
        {
            id: 'sample_number',
            header: t('No. Sampel'),
            cell: (sp) => (
                <div className="font-mono text-xs">
                    <div>{sp.sample_number}</div>
                    {sp.national_specimen_number && (
                        <div className="text-muted-foreground">
                            {t('ACSN: {acsn}', {
                                acsn: sp.national_specimen_number,
                            })}
                        </div>
                    )}
                </div>
            ),
        },
        {
            id: 'specimen_type',
            header: t('Jenis Spesimen'),
            cell: (sp) => (
                <div>
                    <div className="font-medium">{sp.specimen_type_name}</div>
                    {sp.snomed_code && (
                        <div className="text-xs text-muted-foreground">
                            {t('SNOMED: {code}', { code: sp.snomed_code })}
                        </div>
                    )}
                </div>
            ),
        },
        {
            id: 'quantity',
            header: t('Jumlah'),
            cell: (sp) =>
                sp.quantity ? `${sp.quantity} ${sp.quantity_unit ?? ''}` : '-',
        },
        {
            id: 'status',
            header: t('Status & Puasa'),
            cell: (sp) => (
                <div>
                    <div className="flex flex-wrap gap-1">
                        <Badge variant="outline">{sp.status}</Badge>
                        {sp.fasting_status && (
                            <Badge variant="secondary">
                                {t('Puasa: {status}', {
                                    status: sp.fasting_status,
                                })}
                            </Badge>
                        )}
                    </div>
                    {sp.specimen_condition && (
                        <div className="mt-1 text-xs text-muted-foreground">
                            {sp.specimen_condition}
                        </div>
                    )}
                </div>
            ),
        },
        {
            id: 'collection',
            header: t('Pengambilan & Penerimaan'),
            cell: (sp) => (
                <div className="text-xs">
                    <div>
                        {t('Ambil: {time}', { time: sp.collected_at })}
                        {sp.collector_name ? ` (${sp.collector_name})` : ''}
                    </div>
                    {sp.received_at && (
                        <div className="text-muted-foreground">
                            {t('Terima: {time}', { time: sp.received_at })}
                            {sp.receiver_name ? ` (${sp.receiver_name})` : ''}
                        </div>
                    )}
                </div>
            ),
        },
    ];

    if (editable) {
        columns.push({
            id: 'actions',
            header: t('Aksi'),
            width: 64,
            cell: (sp) => (
                <div className="flex justify-center">
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={t('Hapus spesimen')}
                        onClick={() => void removeSpecimen(sp.id, sp.version)}
                    >
                        <Trash2 className="size-4 text-destructive" />
                    </Button>
                </div>
            ),
        });
    }

    const content = (
        <div className="space-y-6">
            {editable && (
                <div className="space-y-4 rounded-lg border bg-card p-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">
                            {t('Catat Pengambilan & Penerimaan Spesimen')}
                        </h3>
                        {!inDialog && (
                            <ActionButton
                                action="save"
                                type="button"
                                pending={busy}
                                onClick={() => void addSpecimen()}
                            />
                        )}
                    </div>
                    <FormGrid>
                        <FormControl>
                            <InlineLookup
                                label={t('Jenis Spesimen')}
                                items={metadata.specimen_types}
                                value={selectedSpecimenType}
                                displayValue={selectedSpecimenType?.name ?? ''}
                                onValueChange={(item) =>
                                    setForm({
                                        ...form,
                                        specimen_type_id: item.id,
                                    })
                                }
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                getSearchText={(item) =>
                                    `${item.name} ${item.snomed_code} ${item.code}`
                                }
                                placeholder={t('Cari jenis spesimen…')}
                                showDetails={false}
                                showFullList={false}
                                portalContainer={portalContainer}
                                columns={specimenTypeColumns}
                            />
                        </FormControl>
                        <FormControl>
                            <Select
                                label={t('Status Spesimen')}
                                items={specimenStatusItems}
                                value={form.status}
                                onValueChange={(v) =>
                                    setForm({
                                        ...form,
                                        status: isLabSpecimenStatus(v)
                                            ? v
                                            : 'available',
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl>
                            <Input
                                label={t('Jumlah')}
                                inputMode="decimal"
                                placeholder={t('3')}
                                value={form.quantity}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        quantity: e.target.value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl>
                            <InlineLookup
                                label={t('Satuan')}
                                items={metadata.units}
                                value={selectedUnit}
                                displayValue={
                                    selectedUnit?.name ?? form.quantity_unit
                                }
                                onValueChange={(item) =>
                                    setForm({
                                        ...form,
                                        quantity_unit: item.name,
                                    })
                                }
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                getSearchText={(item) =>
                                    `${item.code} ${item.name}`
                                }
                                placeholder={t('Pilih satuan…')}
                                showDetails={false}
                                showFullList={false}
                                portalContainer={portalContainer}
                                columns={unitColumns}
                            />
                        </FormControl>
                        <FormControl>
                            <DateTimePicker
                                label={t('Waktu Pengambilan')}
                                value={form.collected_at}
                                onValueChange={(value) =>
                                    setForm({
                                        ...form,
                                        collected_at: value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl>
                            <InlineLookup
                                label={t('Petugas Pengambil')}
                                items={metadata.practitioners}
                                value={selectedCollector}
                                displayValue={selectedCollector?.name ?? ''}
                                onValueChange={(item) =>
                                    setForm({
                                        ...form,
                                        collector_practitioner_id: item.id,
                                    })
                                }
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                getSearchText={(item) =>
                                    `${item.name} ${item.profession_name ?? ''}`
                                }
                                placeholder={t('Belum dipilih')}
                                showDetails={false}
                                showFullList={false}
                                portalContainer={portalContainer}
                                columns={practitionerColumns}
                            />
                        </FormControl>
                        <FormControl>
                            <DateTimePicker
                                label={t('Waktu Diterima Lab')}
                                value={form.received_at}
                                onValueChange={(value) =>
                                    setForm({
                                        ...form,
                                        received_at: value,
                                    })
                                }
                            />
                        </FormControl>
                        <FormControl>
                            <InlineLookup
                                label={t('Petugas Penerima Lab')}
                                items={metadata.practitioners}
                                value={selectedReceiver}
                                displayValue={selectedReceiver?.name ?? ''}
                                onValueChange={(item) =>
                                    setForm({
                                        ...form,
                                        receiver_practitioner_id: item.id,
                                    })
                                }
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                getSearchText={(item) =>
                                    `${item.name} ${item.profession_name ?? ''}`
                                }
                                placeholder={t('Belum dipilih')}
                                showDetails={false}
                                showFullList={false}
                                portalContainer={portalContainer}
                                columns={practitionerColumns}
                            />
                        </FormControl>
                    </FormGrid>

                    <div className="border-t pt-3">
                        <button
                            type="button"
                            className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                            onClick={() => setShowExtra((prev) => !prev)}
                        >
                            {showExtra ? (
                                <ChevronUp className="size-3.5" />
                            ) : (
                                <ChevronDown className="size-3.5" />
                            )}
                            {t('Detail Tambahan (Opsional)')}
                        </button>
                    </div>

                    {showExtra && (
                        <div className="space-y-4">
                            <FormGrid>
                                <FormControl>
                                    <Input
                                        label={t('Metode Pengambilan')}
                                        placeholder={t('Venipuncture')}
                                        value={form.collection_method}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                collection_method:
                                                    e.target.value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <Input
                                        label={t('Lokasi Tubuh (Body Site)')}
                                        placeholder={t('Vena cubiti kanan')}
                                        value={form.body_site}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                body_site: e.target.value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <Select
                                        label={t('Status Puasa')}
                                        items={fastingItems}
                                        value={form.fasting_status}
                                        onValueChange={(v) =>
                                            setForm({
                                                ...form,
                                                fasting_status: v ?? '__none__',
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <Input
                                        label={t('Durasi Puasa (Jam)')}
                                        inputMode="decimal"
                                        placeholder={t('8')}
                                        value={form.fasting_duration_hours}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                fasting_duration_hours:
                                                    e.target.value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <DateTimePicker
                                        label={t('Waktu Pengiriman')}
                                        value={form.transported_at}
                                        onValueChange={(value) =>
                                            setForm({
                                                ...form,
                                                transported_at: value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <Input
                                        label={t('Kondisi Spesimen')}
                                        placeholder={t('Baik / Layak')}
                                        value={form.specimen_condition}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                specimen_condition:
                                                    e.target.value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <DateTimePicker
                                        label={t('Batas Waktu Stabilitas')}
                                        value={form.expires_at}
                                        onValueChange={(value) =>
                                            setForm({
                                                ...form,
                                                expires_at: value,
                                            })
                                        }
                                    />
                                </FormControl>
                                <FormControl>
                                    <Input
                                        label={t(
                                            'Nomor Spesimen Nasional / ACSN',
                                        )}
                                        placeholder={t(
                                            'Opsional untuk rujukan',
                                        )}
                                        value={form.national_specimen_number}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                national_specimen_number:
                                                    e.target.value,
                                            })
                                        }
                                    />
                                </FormControl>
                            </FormGrid>
                            <FormControl>
                                <Textarea
                                    label={t('Catatan Spesimen')}
                                    rows={2}
                                    value={form.note}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            note: e.target.value,
                                        })
                                    }
                                />
                            </FormControl>
                        </div>
                    )}
                </div>
            )}

            <div className="space-y-2 rounded-lg border bg-card p-4">
                <h3 className="text-sm font-semibold">
                    {t('Daftar Spesimen ({count})', {
                        count: order.specimens.length,
                    })}
                </h3>
                <DataTable
                    data={order.specimens}
                    columns={columns}
                    getRowKey={(sp) => sp.id}
                    getRowLabel={(sp) => sp.sample_number}
                    emptyMessage={t(
                        'Belum ada spesimen yang dicatat untuk order ini.',
                    )}
                />
            </div>
        </div>
    );

    if (!inDialog) return content;

    return (
        <>
            <PageDialogToolbar>
                {editable && (
                    <ActionButton
                        action="save"
                        type="button"
                        pending={busy}
                        onClick={() => void addSpecimen()}
                    />
                )}
            </PageDialogToolbar>
            <PageDialogBody className="py-3">{content}</PageDialogBody>
        </>
    );
}
