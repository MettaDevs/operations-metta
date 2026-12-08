import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { Switch } from '@operations-metta/ui/switch';
import { Textarea } from '@operations-metta/ui/textarea';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { ArrowLeft, CheckCircle2, Play, Receipt, XCircle } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    definePage,
    errorText,
    orpc,
} from '@core/platform/shell/index.ts';
import { LabSpecimenTab } from './lab-specimen-tab.tsx';
import {
    isLabPriority,
    isLabInterpretation,
    type LabPriority,
} from './lab-order.statuses.ts';

const route = getRouteApi('/_app/healthcare/laboratory/orders/$id');

type ResultDraft = {
    value: string;
    reference_value: string;
    unit: string;
    interpretation: string;
    specimen_id: string;
    note: string;
};

function LabOrderDetailPage(): ReactNode {
    const t = useT();
    const { id } = route.useParams();
    const navigate = route.useNavigate();

    const priorityItems: { value: LabPriority; label: string }[] = [
        { value: 'routine', label: t('Tidak Urgen (Rutin)') },
        { value: 'stat', label: t('Urgen (STAT)') },
    ];

    const interpretationItems: { value: string; label: string }[] = [
        { value: '__none__', label: '-' },
        { value: 'normal', label: t('Normal') },
        { value: 'tidak_normal', label: t('Tidak Normal') },
        { value: 'kritis', label: t('Kritis') },
    ];
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareLabMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const { data: order, refetch } = useSuspenseQuery(
        orpc.healthcareLabOrderShow.queryOptions({
            input: { params: { id } },
            select: (response) => response.body.data,
        }),
    );

    const [activeTab, setActiveTab] = useState<'results' | 'specimens'>(
        'results',
    );
    const [busy, setBusy] = useState(false);
    const { confirm, confirmation } = useConfirmation();
    const criticalId = useId();
    const referralId = useId();

    const [priority, setPriority] = useState<LabPriority>(order.priority);
    const [criticalResult, setCriticalResult] = useState(order.critical_result);
    const [conclusion, setConclusion] = useState(order.conclusion ?? '');
    const [examinerId, setExaminerId] = useState(
        order.examiner_practitioner_id ?? '__none__',
    );
    const [responsibleId, setResponsibleId] = useState(
        order.responsible_practitioner_id ?? '__none__',
    );
    const [externalReferral, setExternalReferral] = useState(
        order.external_referral,
    );
    const [externalVendorName, setExternalVendorName] = useState(
        order.external_vendor_name ?? '',
    );
    const [externalReferralNote, setExternalReferralNote] = useState(
        order.external_referral_note ?? '',
    );
    const [resultDrafts, setResultDrafts] = useState<
        Record<string, ResultDraft>
    >(() =>
        Object.fromEntries(
            order.results.map((r) => [
                r.id,
                {
                    value: r.value ?? '',
                    reference_value: r.reference_value ?? '',
                    unit: r.unit ?? '',
                    interpretation: r.interpretation ?? '__none__',
                    specimen_id: r.specimen_id ?? '__none__',
                    note: r.note ?? '',
                },
            ]),
        ),
    );

    const editable = metadata.permissions.manage && order.status !== 'batal';

    const practitionerItems = [
        { value: '__none__', label: t('Belum dipilih') },
        ...metadata.practitioners.map((p) => ({
            value: p.id,
            label: p.profession_name
                ? `${p.name} · ${p.profession_name}`
                : p.name,
        })),
    ];

    const specimenItems = [
        { value: '__none__', label: '-' },
        ...order.specimens.map((s) => ({
            value: s.id,
            label: `${s.sample_number} · ${s.specimen_type_name}`,
        })),
    ];

    const patchResult = (resultId: string, patch: Partial<ResultDraft>) => {
        setResultDrafts((prev) => ({
            ...prev,
            [resultId]: {
                ...(prev[resultId] ?? {
                    value: '',
                    reference_value: '',
                    unit: '',
                    interpretation: '__none__',
                    specimen_id: '__none__',
                    note: '',
                }),
                ...patch,
            },
        }));
    };

    const buildSaveBody = () => ({
        priority,
        critical_result: criticalResult,
        conclusion: conclusion || null,
        examiner_practitioner_id: examinerId === '__none__' ? null : examinerId,
        responsible_practitioner_id:
            responsibleId === '__none__' ? null : responsibleId,
        external_referral: externalReferral,
        external_vendor_name: externalVendorName || null,
        external_referral_note: externalReferralNote || null,
        results: order.results
            .filter((r) => !r.is_parent)
            .map((r) => {
                const draft = resultDrafts[r.id];
                return {
                    id: r.id,
                    value: draft?.value ?? null,
                    reference_value: draft?.reference_value ?? null,
                    unit: draft?.unit ?? null,
                    interpretation:
                        !draft || !isLabInterpretation(draft.interpretation)
                            ? null
                            : draft.interpretation,
                    specimen_id:
                        !draft || draft.specimen_id === '__none__'
                            ? null
                            : draft.specimen_id,
                    note: draft?.note || null,
                };
            }),
        version: order.version,
    });

    const startOrder = async () => {
        setBusy(true);
        try {
            await api.healthcareLabOrderStart({
                params: { id: order.id },
                body: { version: order.version },
            });
            toast.success(t('Pemeriksaan laboratorium dimulai.'));
            await refetch();
        } catch (caught) {
            toast.error(errorText(caught, t('Gagal memulai pemeriksaan lab.')));
        } finally {
            setBusy(false);
        }
    };

    const saveOrder = async (complete: boolean) => {
        setBusy(true);
        try {
            if (complete) {
                await api.healthcareLabOrderComplete({
                    params: { id: order.id },
                    body: buildSaveBody(),
                });
                toast.success(t('Pemeriksaan laboratorium diselesaikan.'));
            } else {
                await api.healthcareLabOrderSave({
                    params: { id: order.id },
                    body: buildSaveBody(),
                });
                toast.success(t('Hasil pemeriksaan laboratorium disimpan.'));
            }
            await refetch();
        } catch (caught) {
            toast.error(errorText(caught, t('Hasil lab belum tersimpan.')));
        } finally {
            setBusy(false);
        }
    };

    const sendCharges = async () => {
        setBusy(true);
        try {
            await api.healthcareLabOrderSendCharges({
                params: { id: order.id },
            });
            toast.success(t('Tagihan pemeriksaan Lab dikirim ke Kasir.'));
            await refetch();
        } catch (caught) {
            toast.error(
                errorText(caught, t('Gagal mengirim tagihan ke Kasir.')),
            );
        } finally {
            setBusy(false);
        }
    };

    const cancelItem = async (itemId: string, name: string) => {
        if (
            !(await confirm({
                title: t('Batalkan pemeriksaan {name}?', { name }),
                description: t(
                    'Item pemeriksaan ini akan ditandai batal dan dihapus dari tagihan terbuka.',
                ),
                confirmLabel: t('Batalkan item'),
                destructive: true,
            }))
        )
            return;
        setBusy(true);
        try {
            await api.healthcareLabOrderCancelItem({
                params: { id: order.id },
                body: {
                    item_id: itemId,
                    reason: t('Dibatalkan petugas lab'),
                    version: order.version,
                },
            });
            toast.success(t('Item pemeriksaan dibatalkan.'));
            await refetch();
        } catch (caught) {
            toast.error(errorText(caught, t('Item gagal dibatalkan.')));
        } finally {
            setBusy(false);
        }
    };

    const cancelWholeOrder = async () => {
        if (
            !(await confirm({
                title: t('Batalkan seluruh order {orderNumber}?', {
                    orderNumber: order.order_number,
                }),
                description: t(
                    'Order laboratorium akan dibatalkan dan tidak dapat diproses lagi.',
                ),
                confirmLabel: t('Batalkan order'),
                destructive: true,
            }))
        )
            return;
        setBusy(true);
        try {
            await api.healthcareLabOrderCancel({
                params: { id: order.id },
                body: {
                    reason: t('Dibatalkan petugas laboratorium'),
                    version: order.version,
                },
            });
            toast.success(t('Order laboratorium dibatalkan.'));
            await refetch();
        } catch (caught) {
            toast.error(errorText(caught, t('Order gagal dibatalkan.')));
        } finally {
            setBusy(false);
        }
    };

    type ResultRow = (typeof order.results)[number];
    const resultColumns: DataTableColumn<ResultRow>[] = [
        {
            id: 'parameter',
            header: t('Parameter'),
            width: 220,
            cell: (row) => {
                const indent =
                    row.level === 2 ? 'pl-5' : row.level === 3 ? 'pl-10' : '';
                if (row.is_parent) {
                    return (
                        <div className={`font-semibold ${indent}`}>
                            {row.name}
                        </div>
                    );
                }
                return (
                    <div className={indent}>
                        <div>{row.name}</div>
                        {row.loinc_code && (
                            <div className="text-xs text-muted-foreground">
                                {t('LOINC: {code}', { code: row.loinc_code })}
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            id: 'value',
            header: t('Hasil'),
            width: 144,
            cell: (row) => {
                if (row.is_parent) return null;
                const draft = resultDrafts[row.id];
                return (
                    <Input
                        aria-label={t('Hasil {name}', { name: row.name })}
                        value={draft?.value ?? ''}
                        readOnly={!editable}
                        onChange={(e) =>
                            patchResult(row.id, { value: e.target.value })
                        }
                    />
                );
            },
        },
        {
            id: 'reference_value',
            header: t('Nilai Rujukan'),
            width: 160,
            cell: (row) => {
                if (row.is_parent) return null;
                const draft = resultDrafts[row.id];
                return (
                    <Input
                        aria-label={t('Nilai rujukan {name}', {
                            name: row.name,
                        })}
                        value={draft?.reference_value ?? ''}
                        readOnly={!editable}
                        onChange={(e) =>
                            patchResult(row.id, {
                                reference_value: e.target.value,
                            })
                        }
                    />
                );
            },
        },
        {
            id: 'unit',
            header: t('Satuan'),
            width: 112,
            cell: (row) => {
                if (row.is_parent) return null;
                const draft = resultDrafts[row.id];
                return (
                    <Input
                        aria-label={t('Satuan {name}', { name: row.name })}
                        value={draft?.unit ?? ''}
                        readOnly={!editable}
                        onChange={(e) =>
                            patchResult(row.id, { unit: e.target.value })
                        }
                    />
                );
            },
        },
        {
            id: 'interpretation',
            header: t('Status'),
            width: 144,
            cell: (row) => {
                if (row.is_parent) return null;
                const draft = resultDrafts[row.id];
                return editable ? (
                    <Select
                        aria-label={t('Status hasil {name}', {
                            name: row.name,
                        })}
                        items={interpretationItems}
                        value={draft?.interpretation ?? '__none__'}
                        onValueChange={(val) =>
                            patchResult(row.id, {
                                interpretation: val ?? '__none__',
                            })
                        }
                    />
                ) : (
                    <span>
                        {interpretationItems.find(
                            (i) =>
                                i.value ===
                                (draft?.interpretation ?? '__none__'),
                        )?.label ?? '-'}
                    </span>
                );
            },
        },
        {
            id: 'specimen',
            header: t('Spesimen'),
            width: 176,
            cell: (row) => {
                if (row.is_parent) return null;
                const draft = resultDrafts[row.id];
                return editable ? (
                    <Select
                        aria-label={t('Spesimen {name}', { name: row.name })}
                        items={specimenItems}
                        value={draft?.specimen_id ?? '__none__'}
                        onValueChange={(val) =>
                            patchResult(row.id, {
                                specimen_id: val ?? '__none__',
                            })
                        }
                    />
                ) : (
                    <span>
                        {specimenItems.find(
                            (i) =>
                                i.value === (draft?.specimen_id ?? '__none__'),
                        )?.label ?? '-'}
                    </span>
                );
            },
        },
    ];

    return (
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
            <RecordActionBar
                title={t('Pemeriksaan Lab · {orderNumber}', {
                    orderNumber: order.order_number,
                })}
                preferenceKey="healthcare.lab-order"
                defaultPinned={false}
                groups={[
                    {
                        id: 'home',
                        label: t('Home'),
                        actions: [
                            {
                                id: 'back',
                                label: t('Kembali'),
                                icon: <ArrowLeft aria-hidden="true" />,
                                onSelect: () =>
                                    void navigate({
                                        to: '/healthcare/laboratory/orders',
                                    }),
                            },
                            ...(editable && !order.charges_sent_at
                                ? [
                                      {
                                          id: 'send-charges',
                                          label: t('Kirim Tagihan ke Kasir'),
                                          icon: <Receipt aria-hidden="true" />,
                                          disabled: busy,
                                          onSelect: () => void sendCharges(),
                                      },
                                  ]
                                : []),
                        ],
                    },
                ]}
                trailing={
                    <>
                        {editable && order.status === 'menunggu' && (
                            <Button
                                type="button"
                                size="command"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void startOrder()}
                            >
                                <Play aria-hidden="true" />
                                {t('Mulai Periksa')}
                            </Button>
                        )}
                        {editable && (
                            <ActionButton
                                action="save"
                                type="button"
                                disabled={busy}
                                pending={busy}
                                onClick={() => void saveOrder(false)}
                            />
                        )}
                        {editable && order.status !== 'selesai' && (
                            <Button
                                type="button"
                                size="command"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void saveOrder(true)}
                            >
                                <CheckCircle2 aria-hidden="true" />
                                {t('Selesai')}
                            </Button>
                        )}
                        {editable && order.status !== 'selesai' && (
                            <Button
                                type="button"
                                size="command"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void cancelWholeOrder()}
                            >
                                <XCircle aria-hidden="true" />
                                {t('Batalkan Order')}
                            </Button>
                        )}
                    </>
                }
            />

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div className="space-y-6">
                    <div className="grid gap-3 rounded-md border bg-muted/20 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                            <div className="text-xs text-muted-foreground">
                                {t('Pasien')}
                            </div>
                            <div className="font-semibold">
                                {order.patient_name}
                            </div>
                            <div className="text-xs text-muted-foreground">
                                {t('NRM {mrn} · NoReg {reg}', {
                                    mrn: order.medical_record_number,
                                    reg: order.registration_number,
                                })}
                            </div>
                        </div>
                        <div>
                            <div className="text-xs text-muted-foreground">
                                {t('Asal Order')}
                            </div>
                            <div className="font-medium">
                                {order.source === 'poli'
                                    ? (order.source_section_name ?? t('Poli'))
                                    : t('Registrasi langsung')}
                            </div>
                            {order.requester_name && (
                                <div className="text-xs text-muted-foreground">
                                    {t('Peminta: {name}', {
                                        name: order.requester_name,
                                    })}
                                </div>
                            )}
                        </div>
                        <div>
                            <div className="text-xs text-muted-foreground">
                                {t('Status & Penjamin')}
                            </div>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                                <Badge>{order.status}</Badge>
                                {order.patient_type_name && (
                                    <Badge variant="outline">
                                        {order.patient_type_name}
                                    </Badge>
                                )}
                            </div>
                        </div>
                        <div>
                            <div className="text-xs text-muted-foreground">
                                {t('Status Kasir')}
                            </div>
                            <div className="pt-0.5">
                                <Badge
                                    variant={
                                        order.charges_sent_at
                                            ? 'default'
                                            : 'secondary'
                                    }
                                >
                                    {order.charges_sent_at
                                        ? t('Tagihan terkirim ke Kasir')
                                        : t('Belum dikirim ke Kasir')}
                                </Badge>
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                                {t('Kebijakan: {timing}', {
                                    timing:
                                        order.policy.charge_timing ===
                                        'saat_order'
                                            ? t('Tagih saat order')
                                            : t('Tagih saat selesai'),
                                })}
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-2 border-b">
                        <button
                            type="button"
                            className={`border-b-2 px-4 py-2 text-sm font-medium ${
                                activeTab === 'results'
                                    ? 'border-primary text-primary'
                                    : 'border-transparent text-muted-foreground'
                            }`}
                            onClick={() => setActiveTab('results')}
                        >
                            {t('Hasil Pemeriksaan ({count} jasa)', {
                                count: order.items.length,
                            })}
                        </button>
                        <button
                            type="button"
                            className={`border-b-2 px-4 py-2 text-sm font-medium ${
                                activeTab === 'specimens'
                                    ? 'border-primary text-primary'
                                    : 'border-transparent text-muted-foreground'
                            }`}
                            onClick={() => setActiveTab('specimens')}
                        >
                            {t('Pengambilan Spesimen ({count})', {
                                count: order.specimens.length,
                            })}
                        </button>
                    </div>

                    {activeTab === 'specimens' ? (
                        <LabSpecimenTab
                            order={order}
                            metadata={metadata}
                            editable={editable}
                            onUpdated={() => void refetch()}
                        />
                    ) : (
                        <div className="space-y-6">
                            <p className="text-xs text-muted-foreground">
                                {t(
                                    'Daftar pemeriksaan di bawah ini berasal dari order Registrasi atau Poli. Penambahan pemeriksaan baru hanya dilakukan dari Registrasi atau Poli.',
                                )}
                            </p>

                            {order.items.map((item) => {
                                const itemResults = order.results.filter(
                                    (r) => r.order_item_id === item.id,
                                );
                                const cancelled = item.status === 'batal';
                                return (
                                    <div
                                        key={item.id}
                                        className="overflow-hidden rounded-md border"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                                            <div className="flex items-center gap-2">
                                                <span className="font-semibold">
                                                    {item.procedure_name}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    ({item.procedure_code})
                                                </span>
                                                {item.category_name && (
                                                    <Badge variant="outline">
                                                        {item.category_name}
                                                    </Badge>
                                                )}
                                                {cancelled && (
                                                    <Badge variant="destructive">
                                                        {t('Dibatalkan')}
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="text-sm font-medium">
                                                    {t('Rp {amount}', {
                                                        amount: Number(
                                                            item.tariff,
                                                        ).toLocaleString(
                                                            'id-ID',
                                                        ),
                                                    })}
                                                </span>
                                                {editable && !cancelled && (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="ghost"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            void cancelItem(
                                                                item.id,
                                                                item.procedure_name,
                                                            )
                                                        }
                                                    >
                                                        {t('Batalkan item')}
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {!cancelled && (
                                            <DataTable
                                                data={itemResults}
                                                columns={resultColumns}
                                                getRowKey={(row) => row.id}
                                                getRowLabel={(row) => row.name}
                                            />
                                        )}
                                    </div>
                                );
                            })}

                            <div className="grid gap-4 lg:grid-cols-2">
                                <div className="space-y-4 rounded-md border p-4">
                                    <h3 className="text-sm font-semibold">
                                        {t('Kesimpulan, Prioritas & Pemeriksa')}
                                    </h3>
                                    <FormGrid>
                                        <FormControl>
                                            {editable ? (
                                                <Select
                                                    label={t(
                                                        'Prioritas Pemeriksaan',
                                                    )}
                                                    items={priorityItems}
                                                    value={priority}
                                                    onValueChange={(v) =>
                                                        setPriority(
                                                            isLabPriority(v)
                                                                ? v
                                                                : 'routine',
                                                        )
                                                    }
                                                />
                                            ) : (
                                                <Input
                                                    label={t(
                                                        'Prioritas Pemeriksaan',
                                                    )}
                                                    value={
                                                        priorityItems.find(
                                                            (i) =>
                                                                i.value ===
                                                                priority,
                                                        )?.label ?? priority
                                                    }
                                                    readOnly
                                                />
                                            )}
                                        </FormControl>
                                        <Field
                                            orientation="horizontal"
                                            className="w-auto self-end pb-2"
                                        >
                                            <Switch
                                                id={criticalId}
                                                checked={criticalResult}
                                                disabled={!editable}
                                                onCheckedChange={
                                                    setCriticalResult
                                                }
                                            />
                                            <FieldLabel htmlFor={criticalId}>
                                                {t('Hasil Kritis')}
                                            </FieldLabel>
                                        </Field>
                                        <FormControl>
                                            {editable ? (
                                                <Select
                                                    label={t(
                                                        'Petugas Pemeriksa / Analis',
                                                    )}
                                                    items={practitionerItems}
                                                    value={examinerId}
                                                    onValueChange={(v) =>
                                                        setExaminerId(
                                                            v ?? '__none__',
                                                        )
                                                    }
                                                />
                                            ) : (
                                                <Input
                                                    label={t(
                                                        'Petugas Pemeriksa / Analis',
                                                    )}
                                                    value={
                                                        practitionerItems.find(
                                                            (i) =>
                                                                i.value ===
                                                                examinerId,
                                                        )?.label ?? '-'
                                                    }
                                                    readOnly
                                                />
                                            )}
                                        </FormControl>
                                        <FormControl>
                                            {editable ? (
                                                <Select
                                                    label={t(
                                                        'Penanggung Jawab (DPJP Lab)',
                                                    )}
                                                    items={practitionerItems}
                                                    value={responsibleId}
                                                    onValueChange={(v) =>
                                                        setResponsibleId(
                                                            v ?? '__none__',
                                                        )
                                                    }
                                                />
                                            ) : (
                                                <Input
                                                    label={t(
                                                        'Penanggung Jawab (DPJP Lab)',
                                                    )}
                                                    value={
                                                        practitionerItems.find(
                                                            (i) =>
                                                                i.value ===
                                                                responsibleId,
                                                        )?.label ?? '-'
                                                    }
                                                    readOnly
                                                />
                                            )}
                                        </FormControl>
                                    </FormGrid>
                                    <FormControl>
                                        <Textarea
                                            label={t(
                                                'Kesimpulan / Saran (DiagnosticReport.conclusion)',
                                            )}
                                            rows={3}
                                            value={conclusion}
                                            readOnly={!editable}
                                            onChange={(e) =>
                                                setConclusion(e.target.value)
                                            }
                                        />
                                    </FormControl>
                                </div>

                                <div className="space-y-4 rounded-md border p-4">
                                    <h3 className="text-sm font-semibold">
                                        {t('Rujuk Laboratorium Eksternal')}
                                    </h3>
                                    <Field
                                        orientation="horizontal"
                                        className="w-auto"
                                    >
                                        <Switch
                                            id={referralId}
                                            checked={externalReferral}
                                            disabled={!editable}
                                            onCheckedChange={
                                                setExternalReferral
                                            }
                                        />
                                        <FieldLabel htmlFor={referralId}>
                                            {t('Dirujuk ke Vendor / Lab Lain')}
                                        </FieldLabel>
                                    </Field>
                                    {externalReferral && (
                                        <div className="space-y-3">
                                            <FormControl>
                                                <Input
                                                    label={t(
                                                        'Nama Lab / Vendor Rujukan',
                                                    )}
                                                    value={externalVendorName}
                                                    readOnly={!editable}
                                                    onChange={(e) =>
                                                        setExternalVendorName(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </FormControl>
                                            <FormControl>
                                                <Textarea
                                                    label={t('Catatan Rujukan')}
                                                    rows={3}
                                                    value={externalReferralNote}
                                                    readOnly={!editable}
                                                    onChange={(e) =>
                                                        setExternalReferralNote(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </FormControl>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            {confirmation}
        </div>
    );
}

export const page = definePage({
    path: '/healthcare/laboratory/orders/$id',
    layout: 'app',
    title: 'Pemeriksaan laboratorium',
    usageCategory: 'task',
    component: LabOrderDetailPage,
});
