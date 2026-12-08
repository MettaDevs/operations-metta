import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { FormControl } from '@operations-metta/ui/form-control';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { Select } from '@operations-metta/ui/select';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronDown, ChevronRight, FlaskConical, Send } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    errorText,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import { LabPicker } from './lab-picker.tsx';
import {
    isLabPriority,
    type LabInterpretation,
    type LabOrderStatus,
    type LabPriority,
} from './lab-order.statuses.ts';

export function useVisitLabOrderCount(visitId: string): number {
    const { data: orders } = useQuery(
        orpc.healthcareLabVisitOrders.queryOptions({
            input: { params: { visitId } },
            select: (response) => response.body.data,
        }),
    );
    return orders?.length ?? 0;
}

export function LabToolbarButton({
    visitId,
    onClick,
}: {
    visitId: string;
    onClick: () => void;
}): ReactNode {
    const t = useT();
    const count = useVisitLabOrderCount(visitId);

    return (
        <Button type="button" variant="ghost" size="command" onClick={onClick}>
            <FlaskConical aria-hidden="true" />
            {count > 0
                ? t('Laboratorium ({count})', { count })
                : t('Laboratorium')}
        </Button>
    );
}

type VisitOrder = ApiBody<'healthcareLabVisitOrders'>['data'][number];
type VisitOrderResult = VisitOrder['results'][number];

function orderStatusLabel(status: LabOrderStatus, t: TranslateFn): string {
    switch (status) {
        case 'menunggu':
            return t('Menunggu');
        case 'diproses':
            return t('Diproses');
        case 'selesai':
            return t('Selesai');
        case 'batal':
            return t('Batal');
    }
}

function interpretationLabel(
    interpretation: LabInterpretation,
    t: TranslateFn,
): string {
    switch (interpretation) {
        case 'normal':
            return t('Normal');
        case 'tidak_normal':
            return t('Tidak Normal');
        case 'kritis':
            return t('Kritis');
    }
}

export function LabOrderPanel({
    visitId,
    sourceDestinationId,
    requesterPractitionerId,
    canOrder,
    open: controlledOpen,
    onOpenChange,
}: {
    visitId: string;
    sourceDestinationId: string;
    requesterPractitionerId: string | null;
    canOrder: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const open = controlledOpen ?? uncontrolledOpen;
    const setOpen = onOpenChange ?? setUncontrolledOpen;
    const [sectionId, setSectionId] = useState<string>('');
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [priority, setPriority] = useState<LabPriority>('routine');
    const [clinicalNote, setClinicalNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [expandedOrders, setExpandedOrders] = useState<
        Record<string, boolean>
    >({});

    const isExpanded = (order: VisitOrder) =>
        expandedOrders[order.id] ??
        (order.status === 'selesai' ||
            order.results.some((r) => Boolean(r.value)));

    const toggleOrder = (order: VisitOrder) =>
        setExpandedOrders((prev) => ({
            ...prev,
            [order.id]: !isExpanded(order),
        }));

    const resultColumns: DataTableColumn<VisitOrderResult>[] = [
        {
            id: 'parameter',
            header: t('Parameter'),
            width: 220,
            cell: (row) => {
                const indent =
                    row.level === 2 ? 'pl-4' : row.level === 3 ? 'pl-8' : '';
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
            width: 120,
            cell: (row) => {
                if (row.is_parent) return null;
                return <span className="font-medium">{row.value || '-'}</span>;
            },
        },
        {
            id: 'reference_value',
            header: t('Nilai Rujukan'),
            width: 140,
            cell: (row) => {
                if (row.is_parent) return null;
                return row.reference_value || '-';
            },
        },
        {
            id: 'unit',
            header: t('Satuan'),
            width: 88,
            cell: (row) => {
                if (row.is_parent) return null;
                return row.unit || '-';
            },
        },
        {
            id: 'interpretation',
            header: t('Status'),
            width: 120,
            cell: (row) => {
                if (row.is_parent || !row.interpretation) return null;
                return (
                    <Badge
                        variant={
                            row.interpretation === 'kritis'
                                ? 'destructive'
                                : row.interpretation === 'tidak_normal'
                                  ? 'secondary'
                                  : 'outline'
                        }
                    >
                        {interpretationLabel(row.interpretation, t)}
                    </Badge>
                );
            },
        },
    ];

    const priorityItems: { value: LabPriority; label: string }[] = [
        { value: 'routine', label: t('Tidak Urgen (Rutin)') },
        { value: 'stat', label: t('Urgen (STAT)') },
    ];

    const { data: orders, refetch: refetchOrders } = useQuery(
        orpc.healthcareLabVisitOrders.queryOptions({
            input: { params: { visitId } },
            select: (response) => response.body.data,
        }),
    );

    const { data: catalog } = useQuery(
        orpc.healthcareLabCatalog.queryOptions({
            input: { query: { visit_id: visitId } },
            select: (response) => response.body,
        }),
    );

    const effectiveSectionId = sectionId || catalog?.section_id || '';

    const submitOrder = async () => {
        if (!effectiveSectionId) {
            toast.error(t('Belum ada section Laboratorium yang aktif.'));
            return;
        }
        if (selectedIds.length === 0) {
            toast.error(t('Pilih minimal satu pemeriksaan laboratorium.'));
            return;
        }
        setBusy(true);
        try {
            await api.healthcareLabOrderCreate({
                body: {
                    visit_id: visitId,
                    section_id: effectiveSectionId,
                    source: 'poli',
                    source_destination_id: sourceDestinationId,
                    procedure_ids: selectedIds,
                    priority,
                    clinical_note: clinicalNote.trim() || null,
                    requester_practitioner_id: requesterPractitionerId,
                },
            });
            toast.success(t('Order laboratorium dikirim ke antrean Lab.'));
            setSelectedIds([]);
            setClinicalNote('');
            setPriority('routine');
            await Promise.all([
                refetchOrders(),
                queryClient.invalidateQueries({
                    queryKey: orpc.healthcareLabVisitOrders.queryKey({
                        input: { params: { visitId } },
                    }),
                }),
            ]);
        } catch (caught) {
            toast.error(
                errorText(caught, t('Order laboratorium belum terkirim.')),
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <PageDialog open={open} onOpenChange={setOpen}>
            <PageDialogContent title={t('Pemeriksaan Laboratorium')}>
                <PageDialogToolbar>
                    {canOrder && (
                        <Button
                            type="button"
                            size="sm"
                            disabled={busy || selectedIds.length === 0}
                            onClick={() => void submitOrder()}
                        >
                            <Send aria-hidden="true" />
                            {busy ? t('Mengirim...') : t('Kirim Order Lab')}
                        </Button>
                    )}
                </PageDialogToolbar>
                <PageDialogBody className="space-y-6 py-3">
                    {orders && orders.length > 0 && (
                        <div className="space-y-2">
                            <p className="text-xs font-medium text-muted-foreground uppercase">
                                {t(
                                    'Order Laboratorium Kunjungan Ini ({count})',
                                    {
                                        count: orders.length,
                                    },
                                )}
                            </p>
                            <div className="space-y-2">
                                {orders.map((order) => {
                                    const openCard = isExpanded(order);
                                    const activeItems = order.items.filter(
                                        (item) => item.status === 'aktif',
                                    );
                                    return (
                                        <div
                                            key={order.id}
                                            className="overflow-hidden rounded-md border text-sm"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-3 py-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        toggleOrder(order)
                                                    }
                                                    className="flex items-center gap-2 text-left"
                                                >
                                                    {openCard ? (
                                                        <ChevronDown className="size-4 text-muted-foreground" />
                                                    ) : (
                                                        <ChevronRight className="size-4 text-muted-foreground" />
                                                    )}
                                                    <div>
                                                        <div className="font-medium">
                                                            {`${order.order_number} · ${order.section_name}`}
                                                        </div>
                                                        <div className="text-xs text-muted-foreground">
                                                            {t(
                                                                '{count} pemeriksaan',
                                                                {
                                                                    count: order.item_count,
                                                                },
                                                            )}{' '}
                                                            ·{' '}
                                                            {order.priority ===
                                                            'stat'
                                                                ? t('Urgen')
                                                                : t('Rutin')}
                                                        </div>
                                                    </div>
                                                </button>
                                                <div className="flex items-center gap-2">
                                                    {order.critical_result && (
                                                        <Badge variant="destructive">
                                                            {t('Hasil Kritis')}
                                                        </Badge>
                                                    )}
                                                    <Badge
                                                        variant={
                                                            order.status ===
                                                            'selesai'
                                                                ? 'default'
                                                                : order.status ===
                                                                    'batal'
                                                                  ? 'destructive'
                                                                  : 'secondary'
                                                        }
                                                    >
                                                        {orderStatusLabel(
                                                            order.status,
                                                            t,
                                                        )}
                                                    </Badge>
                                                    <Link
                                                        to="/healthcare/laboratory/orders/$id"
                                                        params={{
                                                            id: order.id,
                                                        }}
                                                        onClick={() =>
                                                            setOpen(false)
                                                        }
                                                        className="text-xs font-medium text-primary hover:underline"
                                                    >
                                                        {t('Buka')}
                                                    </Link>
                                                </div>
                                            </div>
                                            {openCard && (
                                                <div className="space-y-3 border-t p-3">
                                                    {activeItems.map((item) => {
                                                        const itemResults =
                                                            order.results.filter(
                                                                (r) =>
                                                                    r.order_item_id ===
                                                                    item.id,
                                                            );
                                                        return (
                                                            <div
                                                                key={item.id}
                                                                className="space-y-1.5"
                                                            >
                                                                <div className="flex items-center justify-between text-xs font-semibold">
                                                                    <span>
                                                                        {
                                                                            item.procedure_name
                                                                        }
                                                                    </span>
                                                                    {item.category_name && (
                                                                        <span className="font-normal text-muted-foreground">
                                                                            {
                                                                                item.category_name
                                                                            }
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <DataTable
                                                                    data={
                                                                        itemResults
                                                                    }
                                                                    columns={
                                                                        resultColumns
                                                                    }
                                                                    getRowKey={(
                                                                        row,
                                                                    ) => row.id}
                                                                    getRowLabel={(
                                                                        row,
                                                                    ) =>
                                                                        row.name
                                                                    }
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                    {(order.conclusion ||
                                                        order.examiner_name ||
                                                        order.responsible_name ||
                                                        order.external_referral) && (
                                                        <div className="space-y-1 rounded-md bg-muted/30 p-2.5 text-xs">
                                                            {order.conclusion && (
                                                                <div>
                                                                    <span className="font-medium">
                                                                        {t(
                                                                            'Kesimpulan: {text}',
                                                                            {
                                                                                text: order.conclusion,
                                                                            },
                                                                        )}
                                                                    </span>
                                                                </div>
                                                            )}
                                                            {(order.examiner_name ||
                                                                order.responsible_name) && (
                                                                <div className="text-muted-foreground">
                                                                    {order.examiner_name &&
                                                                        t(
                                                                            'Pemeriksa: {name}',
                                                                            {
                                                                                name: order.examiner_name,
                                                                            },
                                                                        )}
                                                                    {order.examiner_name &&
                                                                    order.responsible_name
                                                                        ? ' · '
                                                                        : ''}
                                                                    {order.responsible_name &&
                                                                        t(
                                                                            'DPJP Lab: {name}',
                                                                            {
                                                                                name: order.responsible_name,
                                                                            },
                                                                        )}
                                                                </div>
                                                            )}
                                                            {order.external_referral &&
                                                                order.external_vendor_name && (
                                                                    <div className="text-muted-foreground">
                                                                        {t(
                                                                            'Dirujuk ke: {vendor}',
                                                                            {
                                                                                vendor: order.external_vendor_name,
                                                                            },
                                                                        )}
                                                                    </div>
                                                                )}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {canOrder ? (
                        <div className="space-y-4">
                            <p className="text-xs font-medium text-muted-foreground uppercase">
                                {t('Tambah Order Pemeriksaan Baru')}
                            </p>
                            {catalog && catalog.sections.length > 1 && (
                                <FormControl>
                                    <Select
                                        label={t('Section Laboratorium')}
                                        items={catalog.sections.map((s) => ({
                                            value: s.id,
                                            label: s.name,
                                        }))}
                                        value={effectiveSectionId}
                                        onValueChange={(v) => {
                                            setSectionId(v ?? '');
                                            setSelectedIds([]);
                                        }}
                                    />
                                </FormControl>
                            )}
                            <div className="grid gap-3 sm:grid-cols-2">
                                <FormControl>
                                    <Select
                                        label={t('Prioritas')}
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
                                </FormControl>
                                <FormControl>
                                    <Input
                                        label={t('Catatan klinis / indikasi')}
                                        placeholder={t('Opsional')}
                                        value={clinicalNote}
                                        onChange={(e) =>
                                            setClinicalNote(e.target.value)
                                        }
                                    />
                                </FormControl>
                            </div>
                            <LabPicker
                                sectionId={effectiveSectionId || undefined}
                                visitId={visitId}
                                selectedIds={selectedIds}
                                onChange={setSelectedIds}
                            />
                        </div>
                    ) : (
                        (!orders || orders.length === 0) && (
                            <p className="text-sm text-muted-foreground">
                                {t(
                                    'Belum ada order laboratorium untuk kunjungan ini. Mulai pemeriksaan terlebih dahulu untuk membuat order Lab.',
                                )}
                            </p>
                        )
                    )}
                </PageDialogBody>
            </PageDialogContent>
        </PageDialog>
    );
}
