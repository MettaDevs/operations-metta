import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { FormControl } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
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
import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { api, errorText, orpc } from '@core/platform/shell/index.ts';
import { LabPicker } from './lab-picker.tsx';
import { isLabPriority, type LabPriority } from './lab-order.statuses.ts';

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

    const priorityItems: { value: LabPriority; label: string }[] = [
        { value: 'routine', label: t('Tidak Urgen (Rutin)') },
        { value: 'stat', label: t('Urgen (STAT)') },
    ];

    const { data: orders } = useQuery(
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
            void queryClient.invalidateQueries({
                queryKey: orpc.healthcareLabVisitOrders.queryKey({
                    input: { params: { visitId } },
                }),
            });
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
                            {busy ? t('Mengirim...') : t('Kirim Order Lab')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setOpen(false)}
                    >
                        {t('Tutup')}
                    </Button>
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
                                {orders.map((order) => (
                                    <div
                                        key={order.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                                    >
                                        <div>
                                            <div className="font-medium">
                                                {`${order.order_number} · ${order.section_name}`}
                                            </div>
                                            <div className="text-xs text-muted-foreground">
                                                {t('{count} pemeriksaan', {
                                                    count: order.item_count,
                                                })}{' '}
                                                ·{' '}
                                                {order.priority === 'stat'
                                                    ? t('Urgen')
                                                    : t('Rutin')}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Badge
                                                variant={
                                                    order.status === 'selesai'
                                                        ? 'default'
                                                        : order.status ===
                                                            'batal'
                                                          ? 'destructive'
                                                          : 'secondary'
                                                }
                                            >
                                                {order.status}
                                            </Badge>
                                            <Link
                                                to="/healthcare/laboratory/orders/$id"
                                                params={{ id: order.id }}
                                                onClick={() => setOpen(false)}
                                                className="text-xs font-medium text-primary hover:underline"
                                            >
                                                {t('Lihat hasil')}
                                            </Link>
                                        </div>
                                    </div>
                                ))}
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
