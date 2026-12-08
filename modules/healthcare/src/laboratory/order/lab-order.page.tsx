import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl } from '@operations-metta/ui/form-control';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Switch } from '@operations-metta/ui/switch';
import { Textarea } from '@operations-metta/ui/textarea';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import {
    ArrowLeft,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Play,
    Plus,
    Receipt,
    Trash2,
    XCircle,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from 'react';
import { toast } from 'sonner';
import {
    api,
    definePage,
    errorText,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import { LabPicker } from './lab-picker.tsx';
import { LabSpecimenTab } from './lab-specimen-tab.tsx';
import { isLabInterpretation, type LabPriority } from './lab-order.statuses.ts';

type LabMeta = ApiBody<'healthcareLabMetadata'>;
type LabOrderDetail = ApiBody<'healthcareLabOrderShow'>['data'];

const LAB_SIDEBAR_WIDTH_KEY = 'metta.lab.sidebarWidth';
const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 240;
const MAX_SIDEBAR_WIDTH = 480;

function clampSidebarWidth(value: number): number {
    return Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, Math.round(value)),
    );
}

function readSidebarWidth(): number {
    if (typeof window === 'undefined') return DEFAULT_SIDEBAR_WIDTH;
    try {
        const raw = Number(window.localStorage.getItem(LAB_SIDEBAR_WIDTH_KEY));
        return Number.isFinite(raw) && raw > 0
            ? clampSidebarWidth(raw)
            : DEFAULT_SIDEBAR_WIDTH;
    } catch {
        return DEFAULT_SIDEBAR_WIDTH;
    }
}

function pickGenderReferenceClause(
    referenceRaw: string,
    gender: string | null,
): string {
    const trimmed = referenceRaw.trim();
    const isFemale = gender !== null && /^(f|p|w)/i.test(gender.trim());
    const lpMatch = trimmed.match(/^(?:L\/P|L\s*\/\s*P)\s+(.+?)\s*\/\s*(.+)$/i);
    if (lpMatch) {
        return (isFemale ? lpMatch[2] : lpMatch[1])?.trim() ?? trimmed;
    }
    const colonMatch = trimmed.match(
        /L\s*[:=]\s*([^/;]+)[/;]\s*P\s*[:=]\s*(.+)$/i,
    );
    if (colonMatch) {
        return (isFemale ? colonMatch[2] : colonMatch[1])?.trim() ?? trimmed;
    }
    return trimmed;
}

function evaluateLabInterpretation(
    valueRaw: string,
    referenceRaw: string,
    gender: string | null,
): 'normal' | 'tidak_normal' | '__none__' | null {
    const valTrim = valueRaw.trim();
    if (!valTrim) return '__none__';
    const refTrim = referenceRaw.trim();
    if (!refTrim) return null;

    const num = Number(valTrim.replace(',', '.'));
    if (Number.isFinite(num)) {
        const clause = pickGenderReferenceClause(refTrim, gender).replace(
            /,/g,
            '.',
        );
        const rangeMatch = clause.match(
            /^(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)$/,
        );
        if (rangeMatch && rangeMatch[1] && rangeMatch[2]) {
            const low = Number(rangeMatch[1]);
            const high = Number(rangeMatch[2]);
            return num >= low && num <= high ? 'normal' : 'tidak_normal';
        }
        const ltMatch = clause.match(/^(<=|<)\s*(-?\d+(?:\.\d+)?)$/);
        if (ltMatch && ltMatch[2]) {
            const bound = Number(ltMatch[2]);
            const ok = ltMatch[1] === '<=' ? num <= bound : num < bound;
            return ok ? 'normal' : 'tidak_normal';
        }
        const gtMatch = clause.match(/^(>=|>)\s*(-?\d+(?:\.\d+)?)$/);
        if (gtMatch && gtMatch[2]) {
            const bound = Number(gtMatch[2]);
            const ok = gtMatch[1] === '>=' ? num >= bound : num > bound;
            return ok ? 'normal' : 'tidak_normal';
        }
        return null;
    }

    const lowerVal = valTrim.toLowerCase();
    const lowerRef = refTrim.toLowerCase();
    if (lowerRef === 'negatif' || lowerRef === 'non reaktif') {
        if (lowerVal === lowerRef) return 'normal';
        if (
            lowerVal === 'positif' ||
            lowerVal === 'reaktif' ||
            lowerVal === '+'
        )
            return 'tidak_normal';
    }
    return null;
}

function PatientFactRow({
    label,
    value,
}: {
    label: string;
    value: string | null | undefined;
}): ReactNode {
    return (
        <div className="grid grid-cols-[minmax(120px,42%)_1fr] gap-2 border-b border-border/50 py-1.5 text-xs last:border-b-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 font-medium break-words text-foreground">
                <span className="mr-1.5 text-muted-foreground">:</span>
                {value && value.trim() !== '' ? value : '-'}
            </dd>
        </div>
    );
}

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
    const { formatRegion } = useI18n();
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

    const [patientCardOpen, setPatientCardOpen] = useState(true);
    const [specimenDialogOpen, setSpecimenDialogOpen] = useState(false);
    const specimenDialogRef = useRef<HTMLDivElement>(null);
    const [addItemsDialogOpen, setAddItemsDialogOpen] = useState(false);
    const [pickedProcedureIds, setPickedProcedureIds] = useState<string[]>([]);
    const splitContainerRef = useRef<HTMLDivElement>(null);
    const [sidebarWidth, setSidebarWidth] = useState<number>(readSidebarWidth);
    const [resizing, setResizing] = useState(false);
    const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

    useEffect(() => {
        splitContainerRef.current?.style.setProperty(
            '--lab-sidebar-w',
            `${String(sidebarWidth)}px`,
        );
        try {
            window.localStorage.setItem(
                LAB_SIDEBAR_WIDTH_KEY,
                String(sidebarWidth),
            );
        } catch {
            // Abaikan bila localStorage tidak tersedia.
        }
    }, [sidebarWidth]);

    const handleSplitterPointerDown = (
        event: ReactPointerEvent<HTMLDivElement>,
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { startX: event.clientX, startWidth: sidebarWidth };
        setResizing(true);
    };

    const handleSplitterPointerMove = (
        event: ReactPointerEvent<HTMLDivElement>,
    ) => {
        if (!dragRef.current) return;
        const delta = event.clientX - dragRef.current.startX;
        setSidebarWidth(clampSidebarWidth(dragRef.current.startWidth + delta));
    };

    const handleSplitterPointerUp = (
        event: ReactPointerEvent<HTMLDivElement>,
    ) => {
        if (!dragRef.current) return;
        dragRef.current = null;
        setResizing(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const handleSplitterKeyDown = (
        event: ReactKeyboardEvent<HTMLDivElement>,
    ) => {
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            setSidebarWidth((w) => clampSidebarWidth(w - 16));
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            setSidebarWidth((w) => clampSidebarWidth(w + 16));
        } else if (event.key === 'Home') {
            event.preventDefault();
            setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
        }
    };

    const editable = metadata.permissions.manage && order.status !== 'batal';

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

    const unitColumns = [
        {
            id: 'code',
            header: t('Kode'),
            width: 100,
            cell: (item: LabMeta['units'][number]) => item.code,
        },
        {
            id: 'name',
            header: t('Nama'),
            width: 160,
            cell: (item: LabMeta['units'][number]) => item.name,
        },
    ];

    const specimenOptions = [
        {
            id: '__none__',
            sample_number: '-',
            specimen_type_name: t('Belum dipilih'),
        },
        ...order.specimens.map((s) => ({
            id: s.id,
            sample_number: s.sample_number,
            specimen_type_name: s.specimen_type_name,
        })),
    ];

    const specimenColumns = [
        {
            id: 'code',
            header: t('No. Sampel'),
            width: 180,
            cell: (item: (typeof specimenOptions)[number]) =>
                item.sample_number,
        },
        {
            id: 'type',
            header: t('Jenis Spesimen'),
            width: 180,
            cell: (item: (typeof specimenOptions)[number]) =>
                item.specimen_type_name,
        },
    ];

    const priorityColumns = [
        {
            id: 'label',
            header: t('Prioritas'),
            width: 200,
            cell: (item: (typeof priorityItems)[number]) => item.label,
        },
    ];

    const interpretationColumns = [
        {
            id: 'label',
            header: t('Status'),
            width: 160,
            cell: (item: (typeof interpretationItems)[number]) => item.label,
        },
    ];

    const selectedExaminer =
        metadata.practitioners.find((p) => p.id === examinerId) ?? null;
    const selectedResponsible =
        metadata.practitioners.find((p) => p.id === responsibleId) ?? null;
    const selectedPriority =
        priorityItems.find((p) => p.value === priority) ?? null;

    const profile: LabOrderDetail['patient_profile'] = order.patient_profile;
    const ageLabel =
        profile.age_years !== null
            ? t('{years} Tahun, {months} Bulan, {days} Hari', {
                  years: profile.age_years,
                  months: profile.age_months ?? 0,
                  days: profile.age_days ?? 0,
              })
            : null;
    const birthPlaceAndDate = [profile.birth_place, profile.birth_date]
        .filter(Boolean)
        .join(' / ');

    const draftOf = (r: LabOrderDetail['results'][number]): ResultDraft =>
        resultDrafts[r.id] ?? {
            value: r.value ?? '',
            reference_value: r.reference_value ?? '',
            unit: r.unit ?? '',
            interpretation: r.interpretation ?? '__none__',
            specimen_id: r.specimen_id ?? '__none__',
            note: r.note ?? '',
        };

    const patchResult = (
        result: LabOrderDetail['results'][number],
        patch: Partial<ResultDraft>,
    ) => {
        setResultDrafts((prev) => {
            const current = prev[result.id] ?? {
                value: result.value ?? '',
                reference_value: result.reference_value ?? '',
                unit: result.unit ?? '',
                interpretation: result.interpretation ?? '__none__',
                specimen_id: result.specimen_id ?? '__none__',
                note: result.note ?? '',
            };
            const next: ResultDraft = { ...current, ...patch };
            if (
                patch.value !== undefined ||
                patch.reference_value !== undefined
            ) {
                const auto = evaluateLabInterpretation(
                    next.value,
                    next.reference_value,
                    order.patient_gender,
                );
                if (auto !== null) {
                    next.interpretation = auto;
                }
            }
            return { ...prev, [result.id]: next };
        });
    };

    const addProceduresToOrder = async () => {
        if (pickedProcedureIds.length === 0) return;
        setBusy(true);
        try {
            await api.healthcareLabOrderAddItems({
                params: { id: order.id },
                body: {
                    procedure_ids: pickedProcedureIds,
                    version: order.version,
                },
            });
            toast.success(t('Pemeriksaan laboratorium ditambahkan.'));
            setPickedProcedureIds([]);
            setAddItemsDialogOpen(false);
            await refetch();
        } catch (caught) {
            toast.error(
                errorText(caught, t('Gagal menambahkan pemeriksaan lab.')),
            );
        } finally {
            setBusy(false);
        }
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
                const draft = draftOf(r);
                return {
                    id: r.id,
                    value: draft.value,
                    reference_value: draft.reference_value,
                    unit: draft.unit,
                    interpretation: !isLabInterpretation(draft.interpretation)
                        ? null
                        : draft.interpretation,
                    specimen_id:
                        draft.specimen_id === '__none__'
                            ? null
                            : draft.specimen_id,
                    note: draft.note || null,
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

    type OrderItem = (typeof order.items)[number];
    type ResultRow = (typeof order.results)[number];
    type UnifiedRow =
        | { kind: 'item'; id: string; item: OrderItem }
        | { kind: 'result'; id: string; result: ResultRow };

    const unifiedRows: UnifiedRow[] = [];
    for (const item of order.items) {
        unifiedRows.push({ kind: 'item', id: `item-${item.id}`, item });
        if (item.status !== 'batal') {
            for (const row of order.results) {
                if (row.order_item_id === item.id) {
                    unifiedRows.push({
                        kind: 'result',
                        id: row.id,
                        result: row,
                    });
                }
            }
        }
    }

    const unifiedColumns: DataTableColumn<UnifiedRow>[] = [
        {
            id: 'pemeriksaan',
            header: t('Pemeriksaan'),
            minWidth: 160,
            cell: (entry) => {
                if (entry.kind === 'item') {
                    const { item } = entry;
                    const cancelled = item.status === 'batal';
                    const title = item.category_name
                        ? `${item.category_name} / (${item.procedure_name})`
                        : item.procedure_name;
                    return (
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                            <span>{title}</span>
                            {cancelled && (
                                <Badge variant="destructive">
                                    {t('Dibatalkan')}
                                </Badge>
                            )}
                        </div>
                    );
                }
                const { result } = entry;
                const indent =
                    result.level === 1
                        ? 'pl-4'
                        : result.level === 2
                          ? 'pl-8'
                          : 'pl-12';
                if (result.is_parent) {
                    return (
                        <div className={`font-semibold ${indent}`}>
                            {result.name}
                        </div>
                    );
                }
                return (
                    <div className={indent}>
                        <div className="rounded border bg-muted/30 px-2 py-1 text-sm">
                            {result.name}
                        </div>
                        {result.loinc_code && (
                            <div className="mt-0.5 text-xs text-muted-foreground">
                                {t('LOINC: {code}', {
                                    code: result.loinc_code,
                                })}
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            id: 'tarif',
            header: t('Tarif'),
            width: 82,
            cell: (entry) => {
                if (entry.kind !== 'item') return null;
                return (
                    <span className="font-medium tabular-nums">
                        {t('Rp {amount}', {
                            amount: Number(entry.item.tariff).toLocaleString(
                                formatRegion,
                            ),
                        })}
                    </span>
                );
            },
        },
        {
            id: 'value',
            header: t('Hasil'),
            width: 84,
            cell: (entry) => {
                if (entry.kind !== 'result' || entry.result.is_parent) {
                    return null;
                }
                const { result } = entry;
                const draft = draftOf(result);
                return (
                    <Input
                        aria-label={t('Hasil {name}', { name: result.name })}
                        value={draft.value}
                        readOnly={!editable}
                        onChange={(e) =>
                            patchResult(result, { value: e.target.value })
                        }
                    />
                );
            },
        },
        {
            id: 'reference_value',
            header: t('Nilai Rujukan'),
            width: 106,
            cell: (entry) => {
                if (entry.kind !== 'result' || entry.result.is_parent) {
                    return null;
                }
                const { result } = entry;
                const draft = draftOf(result);
                return (
                    <Input
                        aria-label={t('Nilai rujukan {name}', {
                            name: result.name,
                        })}
                        value={draft.reference_value}
                        readOnly={!editable}
                        onChange={(e) =>
                            patchResult(result, {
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
            width: 96,
            cell: (entry) => {
                if (entry.kind !== 'result' || entry.result.is_parent) {
                    return null;
                }
                const { result } = entry;
                const draft = draftOf(result);
                const selectedUnit =
                    metadata.units.find(
                        (u) =>
                            u.name.toLowerCase() === draft.unit.toLowerCase() ||
                            u.code.toLowerCase() === draft.unit.toLowerCase(),
                    ) ?? null;
                return editable ? (
                    <InlineLookup
                        label=""
                        aria-label={t('Satuan {name}', { name: result.name })}
                        items={metadata.units}
                        value={selectedUnit}
                        displayValue={draft.unit}
                        onValueChange={(item) =>
                            patchResult(result, { unit: item.name })
                        }
                        getItemValue={(item) => item.id}
                        getItemLabel={(item) => item.name}
                        getSearchText={(item) => `${item.code} ${item.name}`}
                        placeholder={t('Satuan…')}
                        showDetails={false}
                        showFullList={false}
                        columns={unitColumns}
                    />
                ) : (
                    <span>{draft.unit || '-'}</span>
                );
            },
        },
        {
            id: 'specimen',
            header: t('Sampel'),
            width: 144,
            cell: (entry) => {
                if (entry.kind !== 'result' || entry.result.is_parent) {
                    return null;
                }
                const { result } = entry;
                const draft = draftOf(result);
                const selectedSpecimen =
                    specimenOptions.find((s) => s.id === draft.specimen_id) ??
                    null;
                return editable ? (
                    <InlineLookup
                        label=""
                        aria-label={t('Spesimen {name}', { name: result.name })}
                        items={specimenOptions}
                        value={selectedSpecimen}
                        displayValue={selectedSpecimen?.sample_number ?? '-'}
                        onValueChange={(item) =>
                            patchResult(result, {
                                specimen_id: item.id,
                            })
                        }
                        getItemValue={(item) => item.id}
                        getItemLabel={(item) => item.sample_number}
                        getSearchText={(item) =>
                            `${item.sample_number} ${item.specimen_type_name}`
                        }
                        placeholder="-"
                        showDetails={false}
                        showFullList={false}
                        onCreate={() => setSpecimenDialogOpen(true)}
                        columns={specimenColumns}
                    />
                ) : (
                    <span className="tabular-nums">
                        {selectedSpecimen?.sample_number ?? '-'}
                    </span>
                );
            },
        },
        {
            id: 'interpretation',
            header: t('Status'),
            width: 120,
            cell: (entry) => {
                if (entry.kind !== 'result' || entry.result.is_parent) {
                    return null;
                }
                const { result } = entry;
                const draft = draftOf(result);
                const selectedInterpretation =
                    interpretationItems.find(
                        (i) => i.value === draft.interpretation,
                    ) ?? null;
                const dotClass =
                    draft.interpretation === 'normal'
                        ? 'bg-emerald-500'
                        : draft.interpretation === 'tidak_normal' ||
                            draft.interpretation === 'kritis'
                          ? 'bg-destructive'
                          : 'bg-muted-foreground/30';
                return editable ? (
                    <div className="flex items-center gap-1.5">
                        <span
                            aria-hidden="true"
                            className={`size-2 shrink-0 rounded-full ${dotClass}`}
                        />
                        <div className="min-w-0 flex-1">
                            <InlineLookup
                                label=""
                                aria-label={t('Status hasil {name}', {
                                    name: result.name,
                                })}
                                items={interpretationItems}
                                value={selectedInterpretation}
                                displayValue={
                                    selectedInterpretation?.label ?? '-'
                                }
                                onValueChange={(item) =>
                                    patchResult(result, {
                                        interpretation: item.value,
                                    })
                                }
                                getItemValue={(item) => item.value}
                                getItemLabel={(item) => item.label}
                                getSearchText={(item) => item.label}
                                showDetails={false}
                                showFullList={false}
                                columns={interpretationColumns}
                            />
                        </div>
                    </div>
                ) : (
                    <Badge
                        variant={
                            draft.interpretation === 'normal'
                                ? 'default'
                                : draft.interpretation === 'tidak_normal' ||
                                    draft.interpretation === 'kritis'
                                  ? 'destructive'
                                  : 'secondary'
                        }
                    >
                        {selectedInterpretation?.label ?? '-'}
                    </Badge>
                );
            },
        },
    ];

    if (editable) {
        unifiedColumns.push({
            id: 'actions',
            header: t('Aksi'),
            width: 44,
            cell: (entry) => {
                if (entry.kind !== 'item' || entry.item.status === 'batal') {
                    return null;
                }
                return (
                    <div className="flex justify-center">
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            aria-label={t('Batalkan item')}
                            title={t('Batalkan item')}
                            onClick={() =>
                                void cancelItem(
                                    entry.item.id,
                                    entry.item.procedure_name,
                                )
                            }
                        >
                            <Trash2 className="size-4 text-destructive" />
                        </Button>
                    </div>
                );
            },
        });
    }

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
            >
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
            </RecordActionBar>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div
                    ref={splitContainerRef}
                    className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-0"
                >
                    <aside className="w-full shrink-0 rounded-lg border bg-card lg:w-[var(--lab-sidebar-w,320px)]">
                        <button
                            type="button"
                            className="flex w-full items-center justify-between border-b px-4 py-3 text-left text-xs font-semibold tracking-wide uppercase"
                            onClick={() => setPatientCardOpen((prev) => !prev)}
                        >
                            <span>{t('Data Pasien')}</span>
                            {patientCardOpen ? (
                                <ChevronUp className="size-4 text-muted-foreground" />
                            ) : (
                                <ChevronDown className="size-4 text-muted-foreground" />
                            )}
                        </button>
                        {patientCardOpen && (
                            <div className="p-4">
                                <dl>
                                    <PatientFactRow
                                        label={t('NRM')}
                                        value={order.medical_record_number}
                                    />
                                    <PatientFactRow
                                        label={t('NRM LAMA')}
                                        value={profile.old_number}
                                    />
                                    <PatientFactRow
                                        label={t('No. Dokumen RM')}
                                        value={profile.document_number}
                                    />
                                    <PatientFactRow
                                        label={t('Golongan Darah')}
                                        value={profile.blood_type}
                                    />
                                    <PatientFactRow
                                        label={t('Nama Pasien')}
                                        value={order.patient_name}
                                    />
                                    <PatientFactRow
                                        label={t('E-mail')}
                                        value={profile.email}
                                    />
                                    <PatientFactRow
                                        label={t('No. Identitas')}
                                        value={profile.nik}
                                    />
                                    <PatientFactRow
                                        label={t('No. KK')}
                                        value={profile.family_card_number}
                                    />
                                    <PatientFactRow
                                        label={t('Tempat / Tanggal Lahir')}
                                        value={birthPlaceAndDate}
                                    />
                                    <PatientFactRow
                                        label={t('Umur')}
                                        value={ageLabel}
                                    />
                                    <PatientFactRow
                                        label={t('Status Perkawinan')}
                                        value={profile.marital_status}
                                    />
                                    <PatientFactRow
                                        label={t('Agama')}
                                        value={profile.religion}
                                    />
                                    <PatientFactRow
                                        label={t('Pendidikan')}
                                        value={profile.education}
                                    />
                                    <PatientFactRow
                                        label={t('Pekerjaan')}
                                        value={profile.occupation_name}
                                    />
                                    <PatientFactRow
                                        label={t('No. HP')}
                                        value={profile.phone}
                                    />
                                    <PatientFactRow
                                        label={t('Jenis Kelamin')}
                                        value={profile.gender}
                                    />
                                    <PatientFactRow
                                        label={t('Status di Kartu Keluarga')}
                                        value={profile.family_status}
                                    />
                                    <PatientFactRow
                                        label={t('Warganegara')}
                                        value={profile.nationality_name}
                                    />
                                    <PatientFactRow
                                        label={t('Alamat')}
                                        value={profile.address}
                                    />
                                    <PatientFactRow
                                        label={t('Provinsi')}
                                        value={profile.province_name}
                                    />
                                    <PatientFactRow
                                        label={t('Kabupaten/Kota')}
                                        value={profile.regency_name}
                                    />
                                    <PatientFactRow
                                        label={t('Kecamatan')}
                                        value={profile.district_name}
                                    />
                                    <PatientFactRow
                                        label={t('Kelurahan/Desa')}
                                        value={profile.village_name}
                                    />
                                </dl>
                            </div>
                        )}
                    </aside>

                    <div
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={t('Ubah lebar panel kiri')}
                        aria-valuemin={MIN_SIDEBAR_WIDTH}
                        aria-valuemax={MAX_SIDEBAR_WIDTH}
                        aria-valuenow={sidebarWidth}
                        title={t(
                            'Geser untuk mengubah lebar panel, klik ganda untuk reset',
                        )}
                        onPointerDown={handleSplitterPointerDown}
                        onPointerMove={handleSplitterPointerMove}
                        onPointerUp={handleSplitterPointerUp}
                        onPointerCancel={handleSplitterPointerUp}
                        onDoubleClick={() =>
                            setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
                        }
                        onKeyDown={handleSplitterKeyDown}
                        className="group hidden focus-visible:outline-none lg:flex lg:w-4 lg:shrink-0 lg:cursor-col-resize lg:items-stretch lg:justify-center lg:self-stretch lg:select-none"
                    >
                        <span
                            aria-hidden="true"
                            className={
                                resizing
                                    ? 'my-1 w-0.5 rounded-full bg-primary/60'
                                    : 'my-1 w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-border/80 group-focus-visible:bg-primary/60'
                            }
                        />
                    </div>

                    <div className="min-w-0 flex-1 space-y-6">
                        <div className="space-y-4 rounded-lg border bg-card p-4">
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                <FormControl>
                                    <Input
                                        label={t('Dokter Pengirim')}
                                        value={
                                            order.requester_name
                                                ? `${order.requester_name} (${
                                                      order.source === 'poli'
                                                          ? (order.source_section_name ??
                                                            t('Poli'))
                                                          : t(
                                                                'Registrasi langsung',
                                                            )
                                                  })`
                                                : order.source === 'poli'
                                                  ? (order.source_section_name ??
                                                    t('Poli'))
                                                  : t('Registrasi langsung')
                                        }
                                        readOnly
                                    />
                                </FormControl>
                                <FormControl>
                                    {editable ? (
                                        <InlineLookup
                                            label={t(
                                                'Petugas Pemeriksa / Analis',
                                            )}
                                            items={metadata.practitioners}
                                            value={selectedExaminer}
                                            displayValue={
                                                selectedExaminer?.name ?? ''
                                            }
                                            onValueChange={(item) =>
                                                setExaminerId(item.id)
                                            }
                                            getItemValue={(item) => item.id}
                                            getItemLabel={(item) => item.name}
                                            getSearchText={(item) =>
                                                `${item.name} ${item.profession_name ?? ''}`
                                            }
                                            placeholder={t('Belum dipilih')}
                                            showDetails={false}
                                            showFullList={false}
                                            columns={practitionerColumns}
                                        />
                                    ) : (
                                        <Input
                                            label={t(
                                                'Petugas Pemeriksa / Analis',
                                            )}
                                            value={
                                                selectedExaminer?.name ?? '-'
                                            }
                                            readOnly
                                        />
                                    )}
                                </FormControl>
                                <FormControl>
                                    {editable ? (
                                        <InlineLookup
                                            label={t(
                                                'Penanggung Jawab (DPJP Lab)',
                                            )}
                                            items={metadata.practitioners}
                                            value={selectedResponsible}
                                            displayValue={
                                                selectedResponsible?.name ?? ''
                                            }
                                            onValueChange={(item) =>
                                                setResponsibleId(item.id)
                                            }
                                            getItemValue={(item) => item.id}
                                            getItemLabel={(item) => item.name}
                                            getSearchText={(item) =>
                                                `${item.name} ${item.profession_name ?? ''}`
                                            }
                                            placeholder={t('Belum dipilih')}
                                            showDetails={false}
                                            showFullList={false}
                                            columns={practitionerColumns}
                                        />
                                    ) : (
                                        <Input
                                            label={t(
                                                'Penanggung Jawab (DPJP Lab)',
                                            )}
                                            value={
                                                selectedResponsible?.name ?? '-'
                                            }
                                            readOnly
                                        />
                                    )}
                                </FormControl>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <FormControl>
                                    {editable ? (
                                        <InlineLookup
                                            label={t('Prioritas Pemeriksaan')}
                                            items={priorityItems}
                                            value={selectedPriority}
                                            displayValue={
                                                selectedPriority?.label ?? ''
                                            }
                                            onValueChange={(item) =>
                                                setPriority(item.value)
                                            }
                                            getItemValue={(item) => item.value}
                                            getItemLabel={(item) => item.label}
                                            getSearchText={(item) => item.label}
                                            showDetails={false}
                                            showFullList={false}
                                            columns={priorityColumns}
                                        />
                                    ) : (
                                        <Input
                                            label={t('Prioritas Pemeriksaan')}
                                            value={
                                                selectedPriority?.label ??
                                                priority
                                            }
                                            readOnly
                                        />
                                    )}
                                </FormControl>
                                <div>
                                    <div className="text-xs text-muted-foreground">
                                        {t('Status & Penjamin')}
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 pt-1.5">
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
                                    <div className="pt-1.5">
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
                                <Field
                                    orientation="horizontal"
                                    className="w-auto self-center"
                                >
                                    <Switch
                                        id={criticalId}
                                        checked={criticalResult}
                                        disabled={!editable}
                                        onCheckedChange={setCriticalResult}
                                    />
                                    <FieldLabel htmlFor={criticalId}>
                                        {t('Hasil Kritis')}
                                    </FieldLabel>
                                </Field>
                            </div>
                        </div>

                        <div className="space-y-4 rounded-lg border bg-card p-4">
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
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-xs text-muted-foreground">
                                            {t(
                                                'Daftar pemeriksaan di bawah ini berasal dari order Registrasi atau Poli.',
                                            )}
                                        </p>
                                        {editable &&
                                            order.status !== 'selesai' && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={busy}
                                                        onClick={() => {
                                                            setPickedProcedureIds(
                                                                [],
                                                            );
                                                            setAddItemsDialogOpen(
                                                                true,
                                                            );
                                                        }}
                                                    >
                                                        <Plus className="mr-1.5 size-4" />
                                                        {t(
                                                            'Tambah Pemeriksaan',
                                                        )}
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        className="border-destructive/30 text-destructive hover:bg-destructive/10"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            void cancelWholeOrder()
                                                        }
                                                    >
                                                        <Trash2 className="mr-1.5 size-4" />
                                                        {t('Batalkan Semua')}
                                                    </Button>
                                                </div>
                                            )}
                                    </div>

                                    <DataTable
                                        flush
                                        showRowNumbers={false}
                                        data={unifiedRows}
                                        columns={unifiedColumns}
                                        getRowKey={(entry) => entry.id}
                                        getRowLabel={(entry) =>
                                            entry.kind === 'item'
                                                ? entry.item.procedure_name
                                                : entry.result.name
                                        }
                                    />

                                    <div className="grid gap-4 lg:grid-cols-2">
                                        <div className="space-y-4 rounded-lg border bg-card p-4">
                                            <h3 className="text-sm font-semibold">
                                                {t('Kesimpulan / Saran')}
                                            </h3>
                                            <FormControl>
                                                <Textarea
                                                    label={t(
                                                        'Catatan kesimpulan',
                                                    )}
                                                    rows={4}
                                                    value={conclusion}
                                                    readOnly={!editable}
                                                    onChange={(e) =>
                                                        setConclusion(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </FormControl>
                                        </div>

                                        <div className="space-y-4 rounded-lg border bg-card p-4">
                                            <h3 className="text-sm font-semibold">
                                                {t(
                                                    'Rujuk Laboratorium Eksternal',
                                                )}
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
                                                <FieldLabel
                                                    htmlFor={referralId}
                                                >
                                                    {t(
                                                        'Dirujuk ke Vendor / Lab Lain',
                                                    )}
                                                </FieldLabel>
                                            </Field>
                                            {externalReferral && (
                                                <div className="space-y-3">
                                                    <FormControl>
                                                        <Input
                                                            label={t(
                                                                'Nama Lab / Vendor Rujukan',
                                                            )}
                                                            value={
                                                                externalVendorName
                                                            }
                                                            readOnly={!editable}
                                                            onChange={(e) =>
                                                                setExternalVendorName(
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                        />
                                                    </FormControl>
                                                    <FormControl>
                                                        <Textarea
                                                            label={t(
                                                                'Catatan Rujukan',
                                                            )}
                                                            rows={3}
                                                            value={
                                                                externalReferralNote
                                                            }
                                                            readOnly={!editable}
                                                            onChange={(e) =>
                                                                setExternalReferralNote(
                                                                    e.target
                                                                        .value,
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
                </div>
            </div>
            <PageDialog
                open={addItemsDialogOpen}
                onOpenChange={setAddItemsDialogOpen}
            >
                <PageDialogContent title={t('Tambah Pemeriksaan Lab')}>
                    <PageDialogToolbar>
                        <ActionButton
                            action="save"
                            type="button"
                            pending={busy}
                            disabled={pickedProcedureIds.length === 0}
                            onClick={() => void addProceduresToOrder()}
                        />
                    </PageDialogToolbar>
                    <PageDialogBody className="py-3">
                        <LabPicker
                            sectionId={order.section_id}
                            visitId={order.visit_id}
                            patientTypeId={order.patient_type_id ?? undefined}
                            selectedIds={pickedProcedureIds}
                            onChange={setPickedProcedureIds}
                            disabled={busy}
                        />
                    </PageDialogBody>
                </PageDialogContent>
            </PageDialog>
            <PageDialog
                open={specimenDialogOpen}
                onOpenChange={setSpecimenDialogOpen}
            >
                <PageDialogContent title={t('Pengambilan Spesimen')}>
                    <div ref={specimenDialogRef}>
                        <LabSpecimenTab
                            order={order}
                            metadata={metadata}
                            editable={editable}
                            inDialog
                            portalContainer={specimenDialogRef}
                            onUpdated={() => void refetch()}
                        />
                    </div>
                </PageDialogContent>
            </PageDialog>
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
