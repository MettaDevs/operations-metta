import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    definePage,
    errorText,
    orpc,
    type ApiBody,
} from '../../platform/shell/index.ts';

type Encounter = ApiBody<'satusehatEncounterList'>['data'][number];
const stateLabel: Record<string, string> = {
    queued: 'Dalam antrean',
    processing: 'Sedang dikirim',
    retry: 'Menunggu percobaan ulang',
    blocked: 'Perlu diperiksa',
    uncertain: 'Perlu rekonsiliasi',
    sent: 'Terkirim',
};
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
};
const retryable = new Set(['retry', 'blocked', 'uncertain']);
const dateFormat = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'short',
    timeStyle: 'short',
});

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

function resourceLabel(key: string): string {
    if (key.startsWith('diagnosis-')) return 'Condition / Diagnosis';
    if (key.startsWith('chief-')) return 'Condition / Keluhan utama';
    if (key.startsWith('additional-')) return 'Condition / Keluhan tambahan';
    if (key === 'resume') return 'Composition / Resume medis';
    if (key.startsWith('vital-')) {
        const code = /\d+-\d+$/.exec(key)?.[0];
        return (
            'Observation / ' +
            (code && vitalLabels[code] ? vitalLabels[code] : 'Tanda vital')
        );
    }
    return key;
}

function jobStatus(row: Encounter): string {
    return row.issue_code === 'cancelled_before_send'
        ? 'Dibatalkan'
        : (stateLabel[row.state] ?? row.state);
}

function EncounterDetail({ id }: { id: string }): ReactNode {
    const query = useQuery(
        orpc.satusehatEncounterStatus.queryOptions({
            input: { params: { id } },
        }),
    );
    if (query.isPending)
        return (
            <p role="status" className="text-sm text-muted-foreground">
                Memuat rincian pengiriman…
            </p>
        );
    if (query.isError)
        return (
            <div className="space-y-3">
                <p role="alert" className="text-sm">
                    {errorText(query.error, 'Rincian pengiriman gagal dimuat.')}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => void query.refetch()}
                >
                    Coba lagi
                </Button>
            </div>
        );

    const { data: job, resources } = query.data.body;
    const failedResource =
        job.issue_resource_key ?? job.issue_field?.split('.')[0];
    const error = job.issue_code
        ? (issueLabel[job.issue_code] ?? 'Periksa rincian pengiriman')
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
                <dt>NoReg</dt>
                <dd className="font-medium">{job.registration_number}</dd>
                <dt>Status pengiriman</dt>
                <dd>{jobStatus(job)}</dd>
                {error && (
                    <>
                        <dt>Keterangan terakhir</dt>
                        <dd>{error}</dd>
                    </>
                )}
                {failedResource && (
                    <>
                        <dt>Data bermasalah</dt>
                        <dd>{resourceLabel(failedResource)}</dd>
                    </>
                )}
                {job.issue_field && (
                    <>
                        <dt>Bagian data</dt>
                        <dd className="break-all">{job.issue_field}</dd>
                    </>
                )}
                {job.http_status !== null && (
                    <>
                        <dt>Respons SATUSEHAT</dt>
                        <dd>HTTP {job.http_status}</dd>
                    </>
                )}
                {job.issue_rule && (
                    <>
                        <dt>Aturan SATUSEHAT</dt>
                        <dd>{job.issue_rule}</dd>
                    </>
                )}
            </dl>
            <section aria-label="Rincian data pengiriman" className="space-y-2">
                <h3 className="text-sm font-semibold">
                    Rincian data pengiriman
                </h3>
                <ul className="divide-y divide-border text-sm">
                    {tracked.map((item) => {
                        const hasIssue = item.resource_key === failedResource;
                        const state =
                            hasIssue &&
                            job.issue_code?.startsWith('remote_validation')
                                ? 'Ditolak pada percobaan terakhir'
                                : item.create_pending
                                  ? 'Hasil belum dikonfirmasi'
                                  : hasIssue && !item.remote_id
                                    ? 'Perlu diperiksa'
                                    : item.remote_id
                                      ? 'Diterima'
                                      : 'Belum diterima';
                        return (
                            <li
                                key={item.resource_key}
                                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2"
                            >
                                <span>{resourceLabel(item.resource_key)}</span>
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
    const [search, setSearch] = useState('');
    const [retrying, setRetrying] = useState(false);
    const [detailId, setDetailId] = useState<string | null>(null);
    const query = useSuspenseQuery(
        orpc.satusehatEncounterList.queryOptions({
            select: (response) => response.body,
        }),
    );
    const keyword = search.trim().toLowerCase();
    const rows = query.data.data.filter((row) =>
        row.registration_number.toLowerCase().includes(keyword),
    );

    async function retry(row: Encounter) {
        setRetrying(true);
        try {
            await api.satusehatEncounterRetry({
                params: { id: row.visit_id },
                body: {},
            });
            toast.success('Pengiriman masuk antrean lagi.');
            await query.refetch();
        } catch (error) {
            toast.error(
                errorText(error, 'Pengiriman belum dapat dijadwalkan ulang.'),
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
                        title="Pengiriman Encounter"
                        search={{
                            label: 'Cari nomor registrasi',
                            placeholder: 'Cari NoReg…',
                            value: search,
                            onValueChange: setSearch,
                        }}
                    >
                        <Button
                            type="button"
                            variant="outline"
                            disabled={query.isFetching}
                            onClick={() => void query.refetch()}
                        >
                            <RefreshCw aria-hidden="true" />
                            Muat ulang
                        </Button>
                    </RecordActionBar>
                }
                footer={
                    <p
                        className="p-3 text-sm text-muted-foreground"
                        aria-live="polite"
                    >
                        {rows.length} dari {query.data.data.length} pengiriman ·
                        Sandbox
                    </p>
                }
            >
                <DataTable
                    data={rows}
                    getRowKey={(row) => row.visit_id}
                    getRowLabel={(row) => row.registration_number}
                    showRowNumbers
                    actionsPlacement="inline"
                    getRowActions={(row) => [
                        { id: 'detail', label: 'Lihat rincian' },
                        ...(query.data.can_manage &&
                        !retrying &&
                        retryable.has(row.state)
                            ? [{ id: 'retry', label: 'Coba lagi' }]
                            : []),
                    ]}
                    onRowClick={(row) => setDetailId(row.visit_id)}
                    onRowAction={(action, row) => {
                        if (action === 'detail') setDetailId(row.visit_id);
                        else if (query.data.can_manage) void retry(row);
                    }}
                    emptyMessage={
                        keyword
                            ? 'Tidak ada pengiriman yang cocok dengan NoReg ini.'
                            : 'Belum ada pengiriman Encounter.'
                    }
                    columns={[
                        {
                            id: 'registration',
                            header: 'NoReg',
                            width: 210,
                            cell: (row: Encounter) => (
                                <DataTableText>
                                    {row.registration_number}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'state',
                            header: 'Status',
                            width: 210,
                            cell: (row: Encounter) => (
                                <Badge
                                    variant={
                                        row.state === 'sent'
                                            ? 'default'
                                            : 'outline'
                                    }
                                >
                                    {jobStatus(row)}
                                </Badge>
                            ),
                        },
                        {
                            id: 'timestamp',
                            header: 'Pembaruan terakhir',
                            width: 180,
                            cell: (row: Encounter) => {
                                const time = Date.parse(row.updated_at);
                                return (
                                    <DataTableText>
                                        {Number.isNaN(time)
                                            ? '—'
                                            : dateFormat.format(time)}
                                    </DataTableText>
                                );
                            },
                        },
                        {
                            id: 'attempts',
                            header: 'Percobaan',
                            width: 90,
                            cell: (row: Encounter) => (
                                <DataTableText>{row.attempts}</DataTableText>
                            ),
                        },
                        {
                            id: 'issue',
                            header: 'Keterangan',
                            width: 280,
                            cell: (row: Encounter) => (
                                <DataTableText>
                                    {row.issue_code
                                        ? (issueLabel[row.issue_code] ??
                                          row.issue_field ??
                                          'Periksa pengiriman ini')
                                        : '—'}
                                    {row.issue_rule
                                        ? ` (aturan ${row.issue_rule})`
                                        : ''}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'remote',
                            header: 'ID Encounter',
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
                    <PageDialogContent title="Rincian pengiriman SATUSEHAT">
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
    component: SatusehatEncountersPage,
});
