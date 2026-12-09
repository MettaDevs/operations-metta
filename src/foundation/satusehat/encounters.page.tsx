import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FilterPane } from '@operations-metta/ui/filter-pane';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useI18n, useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
    api,
    definePage,
    errorText,
    orpc,
    type ApiBody,
} from '../../platform/shell/index.ts';
import {
    deliveryStatusLabel,
    deliveryStatusSchema,
} from './satusehat-monitoring.ts';

type Encounter = ApiBody<'satusehatEncounterList'>['data'][number];
const route = getRouteApi('/_app/satusehat/encounters');
const issueLabel: Record<string, string> = {
    cancelled_before_send: 'Kunjungan dibatalkan sebelum dikirim',
    patient_missing: 'Data pasien belum ditemukan',
    patient_invalid_identity: 'Periksa identitas pasien',
    patient_not_found: 'IHS pasien belum ditemukan',
    patient_needs_verification: 'IHS pasien perlu diverifikasi',
    practitioner_missing: 'Data nakes belum ditemukan',
    practitioner_invalid_identity: 'Periksa identitas nakes',
    practitioner_not_found: 'IHS nakes belum ditemukan',
    practitioner_needs_verification: 'IHS nakes perlu diverifikasi',
    location_mapping_required: 'Lokasi belum dipetakan ke SATUSEHAT',
    discharge_mapping_required: 'Kode cara pulang belum dipetakan',
    condition_mapping_required: 'Pemetaan SNOMED CT diagnosis belum tersedia',
    complaint_mapping_required: 'Pemetaan SNOMED CT keluhan belum tersedia',
    consciousness_mapping_required:
        'Pemetaan SNOMED CT kesadaran belum tersedia',
    allergy_mapping_required:
        'Pemetaan obat penyebab alergi atau pencatat belum lengkap',
    prognosis_mapping_required: 'Pemetaan SNOMED CT prognosis belum tersedia',
    discharge_condition_mapping_required:
        'Pemetaan SNOMED CT keadaan saat pulang belum tersedia',
    follow_up_date_required: 'Tanggal kontrol ulang belum diisi',
    referral_destination_required: 'Tujuan rujukan eksternal belum diisi',
    care_plan_author_required:
        'Penulis rencana perawatan belum terhubung ke data nakes',
    facility_mapping_required: 'Koneksi fasyankes belum tersedia',
    vital_performer_required:
        'Pemeriksa tanda vital belum terhubung ke data nakes',
    clinical_reconciliation_required:
        'Periksa hasil kirim data klinis di SATUSEHAT',
    connection_disabled: 'Pengiriman Sandbox belum aktif',
    reconciliation_required: 'Periksa ID Encounter di SATUSEHAT',
    service_unavailable: 'SATUSEHAT sedang tidak dapat dihubungi',
    remote_validation: 'SATUSEHAT menolak data pada percobaan terakhir',
    remote_validation_required:
        'Bagian data yang diwajibkan SATUSEHAT belum terisi',
    remote_validation_value: 'Nilai atau kode data tidak diterima SATUSEHAT',
    remote_not_found: 'Data rujukan tidak ditemukan di SATUSEHAT',
    credentials_or_scope: 'Koneksi fasyankes ditolak oleh SATUSEHAT',
    rate_limited: 'SATUSEHAT membatasi jumlah permintaan',
    remote_conflict: 'Data bertentangan dengan catatan SATUSEHAT',
    lab_mapping_required: 'Pemetaan kode atau petugas lab belum lengkap',
    lab_result_required: 'Hasil pemeriksaan lab belum lengkap',
    lab_specimen_required: 'Hasil lab belum terhubung ke spesimen',
    medication_kfa_required: 'Kode KFA obat belum tersedia',
    medication_reconciliation_required: 'Periksa ID Medication di SATUSEHAT',
    medication_quantity_mapping_required:
        'Jumlah atau satuan obat belum dapat dipetakan',
    medication_route_mapping_required: 'Rute pemberian obat belum dipetakan',
    medication_timing_required: 'Aturan waktu pemberian obat belum lengkap',
    medication_prescriber_required: 'Dokter yang meresepkan belum tersedia',
    medication_dispenser_required:
        'Petugas penyerahan obat belum terhubung ke data nakes',
    medication_handover_time_required:
        'Waktu penyiapan atau penyerahan obat belum lengkap',
    medication_prescription_required:
        'Penyerahan obat belum terhubung ke resep SATUSEHAT',
    medication_stock_required:
        'Pengeluaran stok untuk penyerahan obat belum tercatat',
    medication_compound_unsupported: 'Pengiriman obat racikan belum didukung',
    medication_substitution_unsupported:
        'Pengiriman obat pengganti belum didukung',
    medication_multiple_batches_unsupported:
        'Pengiriman obat dari beberapa batch belum didukung',
    review_reviewer_required: 'Pengkaji resep belum terhubung ke data nakes',
    review_prescription_required:
        'Pengkajian resep belum terhubung ke resep SATUSEHAT',
    immunization_mapping_required:
        'Data vaksin KFA, batch, kedaluwarsa, atau pelaksana imunisasi belum lengkap',
};
const retryable = new Set(['retry', 'blocked', 'uncertain']);
function formatDateTime(time: number, formatRegion: string): string {
    return new Intl.DateTimeFormat(formatRegion, {
        dateStyle: 'short',
        timeStyle: 'short',
    }).format(time);
}

const vitalLabels: Record<string, string> = {
    '8480-6': 'Tekanan darah sistolik',
    '8462-4': 'Tekanan darah diastolik',
    '8302-2': 'Tinggi badan',
    '29463-7': 'Berat badan',
    '8280-0': 'Lingkar perut',
    '8867-4': 'Denyut nadi',
    '9279-1': 'Frekuensi napas',
    '59408-5': 'Saturasi oksigen',
    '8310-5': 'Suhu tubuh',
    '67775-7': 'Tingkat kesadaran',
};

function resourceLabel(key: string, t: TranslateFn): string {
    if (key.startsWith('diagnosis-')) return t('Condition / Diagnosis');
    if (key.startsWith('chief-')) return t('Condition / Keluhan utama');
    if (key.startsWith('additional-')) return t('Condition / Keluhan tambahan');
    if (key.startsWith('allergy-'))
        return t('AllergyIntolerance / Alergi obat');
    if (key.startsWith('past-illness-'))
        return t('Condition / Riwayat penyakit dahulu');
    if (key.startsWith('present-illness-'))
        return t('Condition / Riwayat penyakit sekarang');
    if (key.startsWith('prognosis-'))
        return t('ClinicalImpression / Prognosis');
    if (key.startsWith('discharge-condition-'))
        return t('Condition / Keadaan saat pulang');
    if (key.startsWith('follow-up-'))
        return t('ServiceRequest / Kontrol ulang');
    if (key.startsWith('referral-'))
        return t('ServiceRequest / Rujukan eksternal');
    if (key.startsWith('procedure-')) return t('Procedure / Tindakan');
    if (key.startsWith('education-')) return t('Procedure / Edukasi');
    if (key.startsWith('care-plan-plan-')) return t('CarePlan / Rencana rawat');
    if (key.startsWith('care-plan-nursing-'))
        return t('CarePlan / Instruksi keperawatan');
    if (key === 'resume') return t('Composition / Resume medis');
    if (key === 'MedicationRequest' || key.startsWith('prescription-'))
        return t('MedicationRequest / Resep');
    if (key === 'MedicationDispense' || key.startsWith('dispense-'))
        return t('MedicationDispense / Penyerahan obat');
    if (
        key === 'QuestionnaireResponse' ||
        key.startsWith('prescription-review-')
    )
        return t('QuestionnaireResponse / Pengkajian resep');
    if (
        key === 'ServiceRequest' ||
        key.startsWith('lab-order-') ||
        key.startsWith('lab-request-')
    )
        return t('ServiceRequest / Permintaan lab');
    if (key === 'Specimen' || key.startsWith('lab-specimen-'))
        return t('Specimen / Spesimen lab');
    if (key.startsWith('lab-result-')) return t('Observation / Hasil lab');
    if (key === 'DiagnosticReport' || key.startsWith('lab-report-'))
        return t('DiagnosticReport / Laporan lab');
    if (key.startsWith('immunization-kipi-'))
        return t('Observation / KIPI imunisasi');
    if (key === 'Immunization' || key.startsWith('immunization-'))
        return t('Immunization / Imunisasi');
    if (key.startsWith('vital-')) {
        const code = /\d+-\d+$/.exec(key)?.[0];
        return (
            'Observation / ' +
            t(code && vitalLabels[code] ? vitalLabels[code] : 'Tanda vital')
        );
    }
    return key;
}

function jobStatus(row: Encounter, t: TranslateFn): string {
    return row.issue_code === 'cancelled_before_send'
        ? t('Dibatalkan')
        : deliveryStatusLabel(row.state, t);
}

function EncounterDetail({ id }: { id: string }): ReactNode {
    const t = useT();
    const query = useQuery(
        orpc.satusehatEncounterStatus.queryOptions({
            input: { params: { id } },
        }),
    );
    if (query.isPending)
        return (
            <p role="status" className="text-sm text-muted-foreground">
                {t('Memuat rincian pengiriman…')}
            </p>
        );
    if (query.isError)
        return (
            <div className="space-y-3">
                <p role="alert" className="text-sm">
                    {errorText(
                        query.error,
                        t('Rincian pengiriman gagal dimuat.'),
                        t,
                    )}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => void query.refetch()}
                >
                    {t('Coba lagi')}
                </Button>
            </div>
        );

    const { data: job, resources } = query.data.body;
    const failedResource =
        job.issue_resource_key ?? job.issue_field?.split('.')[0];
    const error = job.issue_code
        ? t(issueLabel[job.issue_code] ?? 'Periksa rincian pengiriman')
        : null;
    const tracked = [
        {
            resource_key: 'Encounter',
            remote_id: job.remote_id,
            create_pending: !job.remote_id && job.state === 'uncertain',
        },
        ...resources,
    ];

    return (
        <div className="space-y-5">
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-4 gap-y-2 text-sm">
                <dt>{t('NoReg')}</dt>
                <dd className="font-medium">{job.registration_number}</dd>
                <dt>{t('Status pengiriman')}</dt>
                <dd>{jobStatus(job, t)}</dd>
                {error && (
                    <>
                        <dt>{t('Keterangan terakhir')}</dt>
                        <dd>{error}</dd>
                    </>
                )}
                {failedResource && (
                    <>
                        <dt>{t('Data bermasalah')}</dt>
                        <dd>{resourceLabel(failedResource, t)}</dd>
                    </>
                )}
                {job.issue_field && (
                    <>
                        <dt>{t('Bagian data')}</dt>
                        <dd className="break-all">{job.issue_field}</dd>
                    </>
                )}
                {job.http_status !== null && (
                    <>
                        <dt>{t('Respons SATUSEHAT')}</dt>
                        <dd>
                            {t('HTTP {status}', { status: job.http_status })}
                        </dd>
                    </>
                )}
                {job.issue_rule && (
                    <>
                        <dt>{t('Aturan SATUSEHAT')}</dt>
                        <dd>{job.issue_rule}</dd>
                    </>
                )}
            </dl>
            <section
                aria-label={t('Rincian data pengiriman')}
                className="space-y-2"
            >
                <h3 className="text-sm font-semibold">
                    {t('Rincian data pengiriman')}
                </h3>
                <ul className="divide-y divide-border text-sm">
                    {tracked.map((item) => {
                        const hasIssue = item.resource_key === failedResource;
                        const state =
                            hasIssue &&
                            job.issue_code?.startsWith('remote_validation')
                                ? t('Ditolak pada percobaan terakhir')
                                : item.create_pending
                                  ? t('Hasil belum dikonfirmasi')
                                  : hasIssue && !item.remote_id
                                    ? t('Perlu diperiksa')
                                    : item.remote_id
                                      ? t('Diterima')
                                      : t('Belum diterima');
                        return (
                            <li
                                key={item.resource_key}
                                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2"
                            >
                                <span>
                                    {resourceLabel(item.resource_key, t)}
                                </span>
                                <Badge
                                    variant={hasIssue ? 'outline' : 'secondary'}
                                >
                                    {state}
                                </Badge>
                            </li>
                        );
                    })}
                </ul>
            </section>
        </div>
    );
}

function SatusehatEncountersPage(): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const { q, status } = route.useSearch();
    const navigate = route.useNavigate();
    const queryClient = useQueryClient();
    const filterPanelId = useId();
    const [filtersOpen, setFiltersOpen] = useState(Boolean(status));
    const [canManage, setCanManage] = useState(false);
    const [retrying, setRetrying] = useState(false);
    const [retryError, setRetryError] = useState<string | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const loader = useCallback(
        async ({
            query,
            cursor,
            signal,
        }: {
            query: string;
            cursor: string | null;
            signal: AbortSignal;
        }) => {
            const { body } = await api.satusehatEncounterList(
                {
                    query: {
                        ...(query ? { q: query } : {}),
                        ...(status ? { status } : {}),
                        ...(cursor ? { cursor } : {}),
                    },
                },
                { signal },
            );
            if (!signal.aborted) setCanManage(body.can_manage);
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [status],
    );
    const list = useIncrementalList({
        loadItems: loader,
        query: q ?? '',
        getKey: (row) => row.visit_id,
    });

    async function retry(row: Encounter) {
        setRetryError(null);
        setRetrying(true);
        try {
            await api.satusehatEncounterRetry({
                params: { id: row.visit_id },
                body: {},
            });
            toast.success(t('Pengiriman masuk antrean lagi.'));
            list.reload();
            void queryClient.invalidateQueries({
                queryKey:
                    orpc.satusehatEncounterSummary.queryOptions().queryKey,
            });
        } catch (error) {
            setRetryError(
                errorText(
                    error,
                    t('Pengiriman belum dapat dijadwalkan ulang.'),
                    t,
                ),
            );
        } finally {
            setRetrying(false);
        }
    }

    return (
        <>
            <ListPageLayout
                header={
                    <RecordActionBar
                        title={t('Pengiriman Encounter')}
                        search={{
                            label: t('Cari nomor registrasi'),
                            placeholder: t('Cari NoReg…'),
                            value: q ?? '',
                            onValueChange: (value) =>
                                void navigate({
                                    search: (previous) => ({
                                        ...previous,
                                        q: value || undefined,
                                    }),
                                    replace: true,
                                }),
                        }}
                        filter={{
                            open: filtersOpen,
                            onOpenChange: setFiltersOpen,
                            active: Boolean(status),
                            controls: filterPanelId,
                        }}
                    >
                        <Button
                            type="button"
                            variant="outline"
                            disabled={list.loading}
                            onClick={list.reload}
                        >
                            <RefreshCw aria-hidden="true" />
                            {t('Muat ulang')}
                        </Button>
                    </RecordActionBar>
                }
                filters={
                    retryError && (
                        <p
                            role="alert"
                            className="px-3 text-sm text-destructive"
                        >
                            {retryError}
                        </p>
                    )
                }
                filterPanel={
                    filtersOpen && (
                        <FilterPane
                            id={filterPanelId}
                            title={t('Filter')}
                            onClose={() => setFiltersOpen(false)}
                        >
                            <div className="p-4">
                                <FormGrid columns={1}>
                                    <FormControl>
                                        <Select
                                            label={t('Status pengiriman')}
                                            items={[
                                                {
                                                    value: 'all',
                                                    label: t('Semua status'),
                                                },
                                                ...deliveryStatusSchema.options.map(
                                                    (value) => ({
                                                        value,
                                                        label: deliveryStatusLabel(
                                                            value,
                                                            t,
                                                        ),
                                                    }),
                                                ),
                                            ]}
                                            value={status ?? 'all'}
                                            onValueChange={(value) =>
                                                void navigate({
                                                    search: (previous) => ({
                                                        ...previous,
                                                        status: deliveryStatusSchema.safeParse(
                                                            value,
                                                        ).data,
                                                    }),
                                                    replace: true,
                                                })
                                            }
                                        />
                                    </FormControl>
                                </FormGrid>
                            </div>
                        </FilterPane>
                    )
                }
                footer={
                    <p
                        className="p-3 text-sm text-muted-foreground"
                        aria-live="polite"
                    >
                        {t('{count} pengiriman dimuat di Sandbox', {
                            count: list.items.length.toLocaleString(
                                formatRegion,
                            ),
                        })}
                    </p>
                }
            >
                <DataTable
                    data={list.items}
                    incremental={list}
                    getRowKey={(row) => row.visit_id}
                    getRowLabel={(row) => row.registration_number}
                    showRowNumbers
                    actionsPlacement="inline"
                    getRowActions={(row) => [
                        { id: 'detail', label: t('Lihat rincian') },
                        ...(canManage && !retrying && retryable.has(row.state)
                            ? [{ id: 'retry', label: t('Coba lagi') }]
                            : []),
                    ]}
                    onRowClick={(row) => setDetailId(row.visit_id)}
                    onRowAction={(action, row) => {
                        if (action === 'detail') setDetailId(row.visit_id);
                        else if (canManage) void retry(row);
                    }}
                    emptyMessage={
                        q?.trim()
                            ? t(
                                  'Tidak ada pengiriman yang cocok dengan NoReg ini.',
                              )
                            : status
                              ? t('Tidak ada pengiriman dengan status ini.')
                              : t('Belum ada pengiriman Encounter.')
                    }
                    columns={[
                        {
                            id: 'registration',
                            header: t('NoReg'),
                            width: 210,
                            cell: (row: Encounter) => (
                                <DataTableText>
                                    {row.registration_number}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'state',
                            header: t('Status'),
                            width: 210,
                            cell: (row: Encounter) => (
                                <Badge
                                    variant={
                                        row.state === 'sent'
                                            ? 'default'
                                            : 'outline'
                                    }
                                >
                                    {jobStatus(row, t)}
                                </Badge>
                            ),
                        },
                        {
                            id: 'timestamp',
                            header: t('Pembaruan terakhir'),
                            width: 180,
                            cell: (row: Encounter) => {
                                const time = Date.parse(row.updated_at);
                                return (
                                    <DataTableText>
                                        {Number.isNaN(time)
                                            ? '—'
                                            : formatDateTime(
                                                  time,
                                                  formatRegion,
                                              )}
                                    </DataTableText>
                                );
                            },
                        },
                        {
                            id: 'attempts',
                            header: t('Percobaan'),
                            width: 90,
                            cell: (row: Encounter) => (
                                <DataTableText>{row.attempts}</DataTableText>
                            ),
                        },
                        {
                            id: 'issue',
                            header: t('Keterangan', undefined, 'note'),
                            width: 280,
                            cell: (row: Encounter) => (
                                <DataTableText>
                                    {row.issue_code
                                        ? t(
                                              issueLabel[row.issue_code] ??
                                                  'Periksa pengiriman ini',
                                          )
                                        : (row.issue_field ?? '—')}
                                    {row.issue_rule
                                        ? ` (${t('aturan {rule}', { rule: row.issue_rule })})`
                                        : ''}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'remote',
                            header: t('ID Encounter'),
                            width: 300,
                            cell: (row: Encounter) => (
                                <DataTableText>
                                    {row.remote_id ?? '—'}
                                </DataTableText>
                            ),
                        },
                    ]}
                />
            </ListPageLayout>
            {detailId && (
                <PageDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) setDetailId(null);
                    }}
                >
                    <PageDialogContent
                        title={t('Rincian pengiriman SATUSEHAT')}
                    >
                        <PageDialogBody>
                            <EncounterDetail id={detailId} />
                        </PageDialogBody>
                    </PageDialogContent>
                </PageDialog>
            )}
        </>
    );
}

export const page = definePage({
    path: '/satusehat/encounters',
    title: 'Pengiriman Encounter',
    layout: 'app',
    validateSearch: z.object({
        q: z.string().max(200).optional().catch(undefined),
        status: deliveryStatusSchema.optional().catch(undefined),
    }),
    component: SatusehatEncountersPage,
});
