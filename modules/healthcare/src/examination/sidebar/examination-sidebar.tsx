import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { Card, CardContent } from '@operations-metta/ui/card';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import type { DataTableColumn } from '@operations-metta/ui/data-table';
import { displayDate, parseDate } from '@operations-metta/ui/date-picker';
import {
    Dialog,
    DialogAction,
    DialogBody,
    DialogCancel,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@operations-metta/ui/dialog';
import { FormControl } from '@operations-metta/ui/form-control';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import type { FormatRegion, TranslateFn } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { Select } from '@operations-metta/ui/select';
import { Textarea } from '@operations-metta/ui/textarea';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Eye,
    Plus,
} from 'lucide-react';
import { useState } from 'react';
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import { PatientDocumentsCard } from '../../patient/document/patient-documents-card.tsx';
import { CpptPanel, CpptPopupDialog } from '../cppt/cppt-panel.tsx';
import {
    DischargePanel,
    type ReferralRequest,
} from '../discharge/discharge-panel.tsx';
import type {
    MedicalRecordDraft,
    MedicalRecordMetadata,
    MedicalRecordShown,
} from '../medical-record/medical-record-panels.tsx';
import { DestinationStatusText } from '../queue/queue-display.tsx';
import type {
    IlpSummary,
    PatientHistoryAllergy,
    PatientProfile,
    PregnancyRisk,
    ScreeningHistoryRow,
    SidebarObservation,
    SpecialDiseaseRow,
    VisualScreeningSummary,
} from './sidebar.schema.ts';

type Entry = ApiBody<'healthcareExaminationShow'>['data'];

type HistoryTableRow = {
    id: string;
    kind: string;
    description: string;
    date: string;
};

type PregnancyRiskRow = {
    id: string;
    color: string | null;
    score: number | null;
    status: string | null;
    active: boolean;
};

function formatDateValue(
    value: string | null | undefined,
    formatRegion: FormatRegion,
): string {
    if (!value) return '—';
    const localDate = parseDate(value.slice(0, 10));
    if (localDate && value.length <= 10) {
        return localDate.toLocaleDateString(formatRegion, {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
        });
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return displayDate(value);
    }
    return parsed.toLocaleDateString(formatRegion, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}

function formatDateTimeValue(
    value: string | null | undefined,
    formatRegion: FormatRegion,
): string {
    if (!value) return '—';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return displayDate(value);
    }
    return parsed.toLocaleString(formatRegion, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function formatTimeValue(
    value: string | null | undefined,
    formatRegion: FormatRegion,
): string {
    if (!value) return '';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleTimeString(formatRegion, {
        hour: '2-digit',
        minute: '2-digit',
    });
}

function formatAgeText(
    years: number | null,
    months: number | null,
    days: number | null,
    t: TranslateFn,
): string | null {
    if (years === null && months === null && days === null) return null;
    if ((years ?? 0) > 0) {
        return t('{years} thn {months} bln', {
            years: years ?? 0,
            months: months ?? 0,
        });
    }
    return t('{months} bln {days} hr', {
        months: months ?? 0,
        days: days ?? 0,
    });
}

function allergyCategoryLabel(category: string, t: TranslateFn): string {
    switch (category.toLowerCase()) {
        case 'obat':
            return t('Obat');
        case 'makanan':
            return t('Makanan');
        case 'udara':
            return t('Udara');
        case 'lainnya':
            return t('Lainnya');
        default:
            return category;
    }
}

function SidebarCardSection({
    id,
    title,
    summary,
    defaultOpen = false,
    children,
}: {
    id: string;
    title: string;
    summary?: ReactNode;
    defaultOpen?: boolean;
    children: ReactNode;
}): ReactNode {
    return (
        <Card>
            <CardContent className="pt-2">
                <CollapsibleSectionGroup defaultValue={defaultOpen ? [id] : []}>
                    <CollapsibleSection
                        value={id}
                        title={title}
                        summary={summary}
                    >
                        {children}
                    </CollapsibleSection>
                </CollapsibleSectionGroup>
            </CardContent>
        </Card>
    );
}

function PaginationBar({
    page,
    totalPages,
    disabled,
    onPageChange,
}: {
    page: number;
    totalPages: number;
    disabled: boolean;
    onPageChange: (nextPage: number) => void;
}): ReactNode {
    const t = useT();
    if (totalPages <= 1) return null;
    return (
        <div className="flex items-center justify-between gap-2 pt-2">
            <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={t('Halaman sebelumnya')}
                disabled={page <= 1 || disabled}
                onClick={() => onPageChange(Math.max(1, page - 1))}
            >
                <ChevronLeft aria-hidden="true" />
                {t('Sebelumnya')}
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
                {t('{page} / {totalPages}', { page, totalPages })}
            </span>
            <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={t('Halaman berikutnya')}
                disabled={page >= totalPages || disabled}
                onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            >
                {t('Berikutnya')}
                <ChevronRight aria-hidden="true" />
            </Button>
        </div>
    );
}

function ProfileFact({
    label,
    value,
    spanFull = false,
}: {
    label: string;
    value: ReactNode;
    spanFull?: boolean;
}): ReactNode {
    return (
        <div className={spanFull ? 'col-span-2 min-w-0' : 'min-w-0'}>
            <dt className="text-[11px] font-medium text-muted-foreground">
                {label}
            </dt>
            <dd className="text-xs break-words text-foreground">
                {value || '—'}
            </dd>
        </div>
    );
}

function PatientProfileSection({
    entry,
    profile,
}: {
    entry: Entry;
    profile: PatientProfile | null;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();

    const patientName = profile?.patient_name ?? entry.patient_name;
    const nrm = profile?.nrm ?? entry.patient_nrm;
    const ageLabel = formatAgeText(
        profile?.age_years ?? entry.age_years,
        profile?.age_months ?? entry.age_months,
        profile?.age_days ?? entry.age_days,
        t,
    );
    const roomLabel = profile
        ? profile.room_name
            ? `${profile.section_name} · ${profile.room_name}`
            : profile.section_name
        : entry.room_name
          ? `${entry.section_name} · ${entry.room_name}`
          : entry.section_name;
    const patientTypeLabel = profile
        ? entry.guarantor_name
            ? `${profile.patient_type_name} · ${entry.guarantor_name}`
            : profile.patient_type_name
        : entry.guarantor_name
          ? `${entry.patient_type_name} · ${entry.guarantor_name}`
          : entry.patient_type_name;

    const birthDateText = formatDateValue(
        profile?.birth_date ?? entry.birth_date,
        formatRegion,
    );
    const birthPlaceAndDate = [
        profile?.birth_place,
        birthDateText === '—' ? null : birthDateText,
    ]
        .filter(Boolean)
        .join(', ');

    const visitTime = formatTimeValue(entry.registered_at, formatRegion);
    const visitDateTime = [formatDateValue(entry.date, formatRegion), visitTime]
        .filter(Boolean)
        .join(' ');

    return (
        <SidebarCardSection
            id="patient-profile"
            title={t('Data Pasien')}
            summary={`${entry.queue_code} · ${patientName}`}
            defaultOpen
        >
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 border-b pb-2">
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-bold text-foreground tabular-nums">
                        {entry.queue_code}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                        {patientName}
                    </span>
                    <span className="text-xs">
                        <DestinationStatusText status={entry.status} />
                    </span>
                </div>

                <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                    <ProfileFact
                        label={t('Tipe Pasien')}
                        value={patientTypeLabel}
                    />
                    <ProfileFact label={t('Ruangan')} value={roomLabel} />
                    <ProfileFact label={t('Nama Pasien')} value={patientName} />
                    <ProfileFact label={t('NRM')} value={nrm} />
                    <ProfileFact
                        label={t('NRM LAMA')}
                        value={profile?.old_number}
                    />
                    <ProfileFact
                        label={t('No. Dokumen RM')}
                        value={profile?.document_number}
                    />
                    <ProfileFact
                        label={t('Golongan Darah')}
                        value={profile?.blood_type}
                    />
                    <ProfileFact label={t('E-mail')} value={profile?.email} />
                    <ProfileFact
                        label={t('No. Identitas')}
                        value={profile?.nik}
                    />
                    <ProfileFact
                        label={t('No. KK')}
                        value={profile?.family_card_number}
                    />
                    <ProfileFact
                        label={t('Nama Ayah / Suami')}
                        value={profile?.father_name}
                    />
                    <ProfileFact
                        label={t('Nama Ibu')}
                        value={profile?.mother_name}
                    />
                    <ProfileFact
                        label={t('Tempat / Tanggal Lahir')}
                        value={birthPlaceAndDate || '—'}
                    />
                    <ProfileFact label={t('Umur')} value={ageLabel} />
                    <ProfileFact
                        label={t('Status Perkawinan')}
                        value={profile?.marital_status}
                    />
                    <ProfileFact label={t('Agama')} value={profile?.religion} />
                    <ProfileFact
                        label={t('Pendidikan')}
                        value={profile?.education}
                    />
                    <ProfileFact
                        label={t('Pekerjaan')}
                        value={profile?.occupation_name}
                    />
                    <ProfileFact label={t('No. HP')} value={profile?.phone} />
                    <ProfileFact
                        label={t('Jenis Kelamin')}
                        value={profile?.gender ?? entry.gender}
                    />
                    <ProfileFact
                        label={t('Status di Kartu Keluarga')}
                        value={profile?.family_status}
                    />
                    <ProfileFact
                        label={t('Warganegara')}
                        value={profile?.nationality_name}
                    />
                    <ProfileFact
                        label={t('Alamat')}
                        value={profile?.address}
                        spanFull
                    />
                    <ProfileFact
                        label={t('Provinsi')}
                        value={profile?.province_name}
                    />
                    <ProfileFact
                        label={t('Kabupaten/Kota')}
                        value={profile?.regency_name}
                    />
                    <ProfileFact
                        label={t('Kecamatan')}
                        value={profile?.district_name}
                    />
                    <ProfileFact
                        label={t('Kelurahan/Desa')}
                        value={profile?.village_name}
                    />
                </dl>

                <details className="group border-t pt-2">
                    <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground">
                        <span>{t('Detail kunjungan')}</span>
                        <ChevronDown
                            aria-hidden="true"
                            className="size-3.5 transition-transform group-open:rotate-180"
                        />
                    </summary>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                        <ProfileFact
                            label={t('NoReg')}
                            value={entry.registration_number}
                        />
                        <ProfileFact
                            label={t('NoBukti')}
                            value={entry.examination_number}
                        />
                        <ProfileFact
                            label={t('Tanggal kunjungan')}
                            value={visitDateTime}
                        />
                        <ProfileFact
                            label={t('Kunjungan')}
                            value={
                                entry.visit_kind === 'lama'
                                    ? t('Lama')
                                    : t('Baru')
                            }
                        />
                        {entry.referrer_section_name && (
                            <ProfileFact
                                label={t('Rujukan dari')}
                                value={entry.referrer_section_name}
                                spanFull
                            />
                        )}
                    </dl>
                </details>
            </div>
        </SidebarCardSection>
    );
}

function PatientHistorySection({
    destinationId,
}: {
    destinationId: string;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const [page, setPage] = useState(1);

    const historyQuery = useQuery(
        orpc.healthcareExaminationSidebarPatientHistory.queryOptions({
            input: {
                params: { id: destinationId },
                query: { page, per_page: 4 },
            },
            select: (response) => response.body,
        }),
    );

    const visits = historyQuery.data?.visits;
    const allergies = historyQuery.data?.allergies ?? [];

    const visitRows: HistoryTableRow[] = (visits?.data ?? []).flatMap(
        (visit) => {
            const entries: HistoryTableRow[] = [];
            if (visit.patient_history) {
                entries.push({
                    id: `${visit.visit_id}-patient`,
                    kind: t('Pasien'),
                    description: visit.patient_history,
                    date: visit.date,
                });
            }
            if (visit.past_history) {
                entries.push({
                    id: `${visit.visit_id}-past`,
                    kind: t('Dahulu'),
                    description: visit.past_history,
                    date: visit.date,
                });
            }
            if (visit.family_history) {
                entries.push({
                    id: `${visit.visit_id}-family`,
                    kind: t('Keluarga'),
                    description: visit.family_history,
                    date: visit.date,
                });
            }
            return entries;
        },
    );

    const historyColumns: DataTableColumn<HistoryTableRow>[] = [
        {
            id: 'kind',
            header: t('Jenis Riwayat'),
            width: 96,
            cell: (row) => <DataTableText>{row.kind}</DataTableText>,
        },
        {
            id: 'description',
            header: t('Nama Riwayat'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <DataTableText multiline>{row.description}</DataTableText>
                </div>
            ),
        },
        {
            id: 'date',
            header: t('Tanggal'),
            width: 100,
            cell: (row) => (
                <DataTableText>
                    {formatDateValue(row.date, formatRegion)}
                </DataTableText>
            ),
        },
    ];

    const allergyColumns: DataTableColumn<PatientHistoryAllergy>[] = [
        {
            id: 'category',
            header: t('Jenis Alergi'),
            width: 96,
            cell: (row) => (
                <DataTableText>
                    {allergyCategoryLabel(row.category, t)}
                </DataTableText>
            ),
        },
        {
            id: 'name',
            header: t('Nama Alergi'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <DataTableText multiline>
                        {row.reaction
                            ? `${row.name} (${row.reaction})`
                            : row.name}
                    </DataTableText>
                </div>
            ),
        },
        {
            id: 'date',
            header: t('Tanggal'),
            width: 100,
            cell: (row) => (
                <DataTableText>
                    {formatDateValue(row.date, formatRegion)}
                </DataTableText>
            ),
        },
    ];

    return (
        <SidebarCardSection
            id="patient-history-allergy"
            title={t('Riwayat Pasien & Alergi')}
            summary={
                allergies.length > 0
                    ? t('{count} alergi', { count: allergies.length })
                    : undefined
            }
        >
            {historyQuery.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                    {t('Memuat riwayat pasien…')}
                </p>
            ) : historyQuery.isError ? (
                <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                        {errorText(
                            historyQuery.error,
                            t('Riwayat pasien belum dapat dimuat.'),
                            t,
                        )}
                    </p>
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void historyQuery.refetch()}
                    >
                        {t('Coba lagi')}
                    </Button>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-foreground">
                            {t('Riwayat Pasien')}
                        </h4>
                        <DataTable
                            columns={historyColumns}
                            data={visitRows}
                            getRowKey={(row) => row.id}
                            scrollMode="inline"
                            showRowNumbers={false}
                            showColumnMenu={false}
                            emptyMessage={t('Belum ada riwayat penyakit.')}
                        />
                        <PaginationBar
                            page={visits?.page ?? page}
                            totalPages={visits?.total_pages ?? 1}
                            disabled={historyQuery.isFetching}
                            onPageChange={setPage}
                        />
                    </div>
                    <div className="space-y-2 border-t pt-3">
                        <h4 className="text-xs font-semibold text-foreground">
                            {t('Alergi Pasien')}
                        </h4>
                        <DataTable
                            columns={allergyColumns}
                            data={allergies}
                            getRowKey={(row) => row.id}
                            scrollMode="inline"
                            showRowNumbers={false}
                            showColumnMenu={false}
                            emptyMessage={t('Tidak Ada')}
                        />
                    </div>
                </div>
            )}
        </SidebarCardSection>
    );
}

function ScreeningHistorySection({
    destinationId,
}: {
    destinationId: string;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const [page, setPage] = useState(1);

    const screeningsQuery = useQuery(
        orpc.healthcareExaminationSidebarScreenings.queryOptions({
            input: {
                params: { id: destinationId },
                query: { page, per_page: 5 },
            },
            select: (response) => response.body,
        }),
    );

    const rows = screeningsQuery.data?.data ?? [];
    const perPage = screeningsQuery.data?.per_page ?? 5;
    const totalPages = Math.max(1, screeningsQuery.data?.total_pages ?? 1);

    const indexedRows = rows.map((row, index) => ({
        ...row,
        rowNumber: (page - 1) * perPage + index + 1,
    }));

    type IndexedScreening = ScreeningHistoryRow & { rowNumber: number };

    const columns: DataTableColumn<IndexedScreening>[] = [
        {
            id: 'no',
            header: t('No'),
            width: 48,
            align: 'center',
            cell: (row) => <DataTableText>{row.rowNumber}</DataTableText>,
        },
        {
            id: 'screening',
            header: t('Skrining'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="space-y-0.5 text-xs break-words whitespace-normal">
                    <div>{row.category_name ?? '-'}</div>
                    {row.signs.length > 0 && (
                        <div className="text-muted-foreground">
                            {row.signs.map((sign) => sign.name).join(', ')}
                        </div>
                    )}
                </div>
            ),
        },
        {
            id: 'date',
            header: t('Tanggal'),
            width: 100,
            cell: (row) => (
                <DataTableText>
                    {formatDateValue(row.date, formatRegion)}
                </DataTableText>
            ),
        },
    ];

    return (
        <SidebarCardSection
            id="screening-history"
            title={t('Riwayat Skrining Pasien')}
        >
            {screeningsQuery.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                    {t('Memuat riwayat skrining…')}
                </p>
            ) : screeningsQuery.isError ? (
                <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                        {errorText(
                            screeningsQuery.error,
                            t('Riwayat skrining belum dapat dimuat.'),
                            t,
                        )}
                    </p>
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void screeningsQuery.refetch()}
                    >
                        {t('Coba lagi')}
                    </Button>
                </div>
            ) : (
                <>
                    <DataTable
                        columns={columns}
                        data={indexedRows}
                        getRowKey={(row) => row.visit_id}
                        scrollMode="inline"
                        showRowNumbers={false}
                        showColumnMenu={false}
                        emptyMessage={t('Tidak ada data riwayat skrining')}
                    />
                    <PaginationBar
                        page={page}
                        totalPages={totalPages}
                        disabled={screeningsQuery.isFetching}
                        onPageChange={setPage}
                    />
                </>
            )}
        </SidebarCardSection>
    );
}

function SpecialDiseasesSection({
    destinationId,
}: {
    destinationId: string;
}): ReactNode {
    const t = useT();
    const [page, setPage] = useState(1);

    const specialQuery = useQuery(
        orpc.healthcareExaminationSidebarSpecialDiseases.queryOptions({
            input: {
                params: { id: destinationId },
                query: { page, per_page: 5 },
            },
            select: (response) => response.body,
        }),
    );

    const rows = specialQuery.data?.data ?? [];
    const total = specialQuery.data?.total ?? 0;
    const totalPages = Math.max(1, specialQuery.data?.total_pages ?? 1);

    const columns: DataTableColumn<SpecialDiseaseRow>[] = [
        {
            id: 'color',
            header: t('Warna'),
            width: 64,
            align: 'center',
            content: 'control',
            cell: (row) => (
                <span
                    aria-label={row.severity}
                    title={row.severity}
                    className="inline-block size-4 rounded-sm border border-border"
                    style={{ backgroundColor: row.color }}
                />
            ),
        },
        {
            id: 'icdx',
            header: t('ICDX'),
            width: 84,
            cell: (row) => <DataTableText>{row.code ?? '-'}</DataTableText>,
        },
        {
            id: 'disease',
            header: t('Penyakit'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-muted-foreground">{row.group}</div>
                </div>
            ),
        },
    ];

    return (
        <SidebarCardSection
            id="special-diseases"
            title={t('Riwayat Penyakit Khusus')}
            summary={
                total > 0 ? t('{count} temuan', { count: total }) : undefined
            }
        >
            {specialQuery.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                    {t('Memuat riwayat penyakit khusus…')}
                </p>
            ) : specialQuery.isError ? (
                <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                        {errorText(
                            specialQuery.error,
                            t('Riwayat penyakit khusus belum dapat dimuat.'),
                            t,
                        )}
                    </p>
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void specialQuery.refetch()}
                    >
                        {t('Coba lagi')}
                    </Button>
                </div>
            ) : (
                <>
                    <DataTable
                        columns={columns}
                        data={rows}
                        getRowKey={(row) =>
                            `${row.source}-${row.code ?? row.name}-${row.examination_id}`
                        }
                        scrollMode="inline"
                        showRowNumbers={false}
                        showColumnMenu={false}
                        emptyMessage={t('Tidak ada riwayat penyakit khusus.')}
                    />
                    <PaginationBar
                        page={page}
                        totalPages={totalPages}
                        disabled={specialQuery.isFetching}
                        onPageChange={setPage}
                    />
                </>
            )}
        </SidebarCardSection>
    );
}

function PregnancyRiskSection({
    risk,
}: {
    risk: PregnancyRisk | null;
}): ReactNode {
    const t = useT();

    const rows: PregnancyRiskRow[] =
        risk && risk.active
            ? [
                  {
                      id: 'kspr',
                      color: risk.color,
                      score: risk.score,
                      status: risk.status,
                      active: risk.active,
                  },
              ]
            : [];

    const columns: DataTableColumn<PregnancyRiskRow>[] = [
        {
            id: 'color',
            header: t('Warna'),
            width: 64,
            align: 'center',
            content: 'control',
            cell: (row) => (
                <span
                    aria-label={row.status ?? t('Risiko Kehamilan')}
                    className="inline-block size-4 rounded-sm border border-border"
                    style={{
                        backgroundColor: row.color ?? 'var(--muted)',
                    }}
                />
            ),
        },
        {
            id: 'score',
            header: t('Skor Ibu (KSPR)'),
            width: 120,
            content: 'control',
            cell: (row) => (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold tabular-nums">
                        {row.score ?? '-'}
                    </span>
                    {row.active && (
                        <Badge variant="secondary">{t('Aktif')}</Badge>
                    )}
                </div>
            ),
        },
        {
            id: 'status',
            header: t('Status'),
            width: 130,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <DataTableText multiline>{row.status ?? '-'}</DataTableText>
                </div>
            ),
        },
    ];

    return (
        <SidebarCardSection
            id="pregnancy-risk"
            title={t('Risiko Kehamilan')}
            summary={risk?.active ? (risk.status ?? undefined) : undefined}
        >
            {rows.length > 0 ? (
                <DataTable
                    columns={columns}
                    data={rows}
                    getRowKey={(row) => row.id}
                    scrollMode="inline"
                    showRowNumbers={false}
                    showColumnMenu={false}
                />
            ) : (
                <p className="text-xs text-muted-foreground">
                    {t('Belum ada data risiko kehamilan (KIA).')}
                </p>
            )}
        </SidebarCardSection>
    );
}

function IlpSection({
    destinationId,
    ilp,
    visualScreening,
    editable,
    onSaved,
}: {
    destinationId: string;
    ilp: IlpSummary | null;
    visualScreening: VisualScreeningSummary | null;
    editable: boolean;
    onSaved: () => Promise<void>;
}): ReactNode {
    const t = useT();
    const [detailOpen, setDetailOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});

    const [override, setOverride] = useState<{
        baseClusterId: string | null;
        baseLifeCycleId: string | null;
        clusterId: string | null;
        lifeCycleId: string | null;
    } | null>(null);

    const baseClusterId = ilp?.cluster_id ?? null;
    const baseLifeCycleId = ilp?.life_cycle_id ?? null;

    const activeOverride =
        override &&
        override.baseClusterId === baseClusterId &&
        override.baseLifeCycleId === baseLifeCycleId
            ? override
            : null;

    const selectedClusterId = activeOverride
        ? activeOverride.clusterId
        : baseClusterId;
    const selectedLifeCycleId = activeOverride
        ? activeOverride.lifeCycleId
        : baseLifeCycleId;

    const clusters = ilp?.clusters ?? [];
    const lifeCycles = ilp?.life_cycles ?? [];
    const filteredLifeCycles = selectedClusterId
        ? lifeCycles.filter((item) => item.cluster_id === selectedClusterId)
        : lifeCycles;

    const handleClusterChange = (nextClusterId: string | null) => {
        setErrors({});
        const matching = nextClusterId
            ? lifeCycles.filter((item) => item.cluster_id === nextClusterId)
            : lifeCycles;
        const keepLifeCycle = matching.some(
            (item) => item.id === selectedLifeCycleId,
        )
            ? selectedLifeCycleId
            : (matching[0]?.id ?? null);
        setOverride({
            baseClusterId,
            baseLifeCycleId,
            clusterId: nextClusterId,
            lifeCycleId: keepLifeCycle,
        });
    };

    const handleLifeCycleChange = (nextLifeCycleId: string | null) => {
        setErrors({});
        setOverride({
            baseClusterId,
            baseLifeCycleId,
            clusterId: selectedClusterId,
            lifeCycleId: nextLifeCycleId,
        });
    };

    const handleApply = async () => {
        if (!editable || !selectedClusterId || !selectedLifeCycleId) return;
        setSaving(true);
        setErrors({});
        try {
            await api.healthcareExaminationSidebarUpdateIlp({
                params: { id: destinationId },
                body: {
                    cluster_id: selectedClusterId,
                    life_cycle_id: selectedLifeCycleId,
                },
            });
            setOverride(null);
            toast.success(t('Klaster dan siklus hidup berhasil diperbarui.'));
            await onSaved();
        } catch (caught) {
            if (
                caught instanceof ApiError &&
                Object.keys(caught.errors).length > 0
            ) {
                setErrors(caught.errors);
            } else {
                toast.error(
                    errorText(
                        caught,
                        t('Klaster dan siklus hidup belum dapat diperbarui.'),
                        t,
                    ),
                );
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <SidebarCardSection
            id="ilp-cluster"
            title={t('Klaster & Siklus Hidup')}
            summary={
                ilp?.cluster_name
                    ? `${ilp.cluster_name}${ilp.life_cycle_name ? ` · ${ilp.life_cycle_name}` : ''}`
                    : undefined
            }
        >
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
                    <span className="text-xs font-medium text-foreground">
                        {t('{done} Dari {total} Skrining Sudah Dilakukan', {
                            done: ilp?.screening_done_count ?? 0,
                            total: ilp?.screening_total_count ?? 0,
                        })}
                    </span>
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setDetailOpen(true)}
                    >
                        <Eye aria-hidden="true" />
                        {t('Lihat')}
                    </Button>
                </div>

                <FormControl error={errors.cluster_id?.join(' ')}>
                    <Select
                        label={t('Klaster')}
                        items={clusters.map((cluster) => ({
                            value: cluster.id,
                            label: `${cluster.code} - ${cluster.name}`,
                        }))}
                        value={selectedClusterId}
                        onValueChange={handleClusterChange}
                        searchPlaceholder={t('Cari klaster…')}
                        emptyMessage={t('Klaster tidak ditemukan.')}
                    />
                </FormControl>

                <FormControl error={errors.life_cycle_id?.join(' ')}>
                    <Select
                        label={t('Siklus Hidup')}
                        items={filteredLifeCycles.map((lifeCycle) => ({
                            value: lifeCycle.id,
                            label: `${lifeCycle.code} - ${lifeCycle.name}`,
                        }))}
                        value={selectedLifeCycleId}
                        onValueChange={handleLifeCycleChange}
                        searchPlaceholder={t('Cari siklus hidup…')}
                        emptyMessage={t('Siklus hidup tidak ditemukan.')}
                    />
                </FormControl>

                <Button
                    type="button"
                    size="sm"
                    className="w-full"
                    disabled={
                        !editable ||
                        saving ||
                        !selectedClusterId ||
                        !selectedLifeCycleId
                    }
                    onClick={() => void handleApply()}
                >
                    {saving ? t('Menyimpan…') : t('Terapkan')}
                </Button>
            </div>

            <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
                <DialogContent size="compact">
                    <DialogHeader>
                        <DialogTitle>
                            {t('Detail Klaster & Skrining')}
                        </DialogTitle>
                        <DialogDescription>
                            {t(
                                'Ringkasan klaster ILP, siklus hidup, dan hasil skrining visual untuk kunjungan ini.',
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody className="space-y-3 text-sm">
                        <dl className="space-y-2">
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    {t('Klaster')}
                                </dt>
                                <dd className="font-medium">
                                    {ilp?.cluster_name
                                        ? `${ilp.cluster_code ?? ''} ${ilp.cluster_name}`.trim()
                                        : '—'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    {t('Siklus Hidup')}
                                </dt>
                                <dd className="font-medium">
                                    {ilp?.life_cycle_name ?? '—'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    {t('Kategori Skrining Visual')}
                                </dt>
                                <dd className="font-medium">
                                    {visualScreening?.category_name ??
                                        t('Belum ditentukan')}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    {t('Tanda Skrining Visual')}
                                </dt>
                                <dd>
                                    {visualScreening &&
                                    visualScreening.signs.length > 0 ? (
                                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                                            {visualScreening.signs.map(
                                                (sign) => (
                                                    <li key={sign.id}>
                                                        {sign.name} (
                                                        {sign.category_name})
                                                    </li>
                                                ),
                                            )}
                                        </ul>
                                    ) : (
                                        <span className="text-xs text-muted-foreground">
                                            {t('Belum ada tanda skrining.')}
                                        </span>
                                    )}
                                </dd>
                            </div>
                        </dl>
                    </DialogBody>
                    <DialogFooter>
                        <DialogCancel>{t('Tutup')}</DialogCancel>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </SidebarCardSection>
    );
}

function VisualScreeningSection({
    visualScreening,
}: {
    visualScreening: VisualScreeningSummary | null;
}): ReactNode {
    const t = useT();
    const [detailOpen, setDetailOpen] = useState(false);

    const categoryName =
        visualScreening?.category_name ?? t('Belum ditentukan');
    const categoryColor = visualScreening?.category_color ?? null;
    const signs = visualScreening?.signs ?? [];

    return (
        <SidebarCardSection
            id="visual-screening"
            title={t('Skrining Visual')}
            summary={categoryName}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex min-w-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
                    <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full border border-border"
                        style={{
                            backgroundColor: categoryColor ?? 'var(--muted)',
                        }}
                    />
                    <span className="truncate">{categoryName}</span>
                </div>
                <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setDetailOpen(true)}
                >
                    <Eye aria-hidden="true" />
                    {t('Lihat')}
                </Button>
            </div>

            <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
                <DialogContent size="compact">
                    <DialogHeader>
                        <DialogTitle>{t('Detail Skrining Visual')}</DialogTitle>
                        <DialogDescription>
                            {t(
                                'Kategori dan tanda triase visual yang tercatat saat pendaftaran.',
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody className="space-y-3 text-sm">
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">
                                {t('Kategori:')}
                            </span>
                            <div className="inline-flex items-center gap-2 rounded-full border px-3 py-0.5 text-xs font-medium">
                                <span
                                    aria-hidden="true"
                                    className="size-2.5 shrink-0 rounded-full border border-border"
                                    style={{
                                        backgroundColor:
                                            categoryColor ?? 'var(--muted)',
                                    }}
                                />
                                <span>{categoryName}</span>
                            </div>
                        </div>
                        <div className="space-y-1">
                            <h4 className="text-xs font-semibold text-foreground">
                                {t('Tanda Skrining')}
                            </h4>
                            {signs.length > 0 ? (
                                <ul className="list-disc space-y-1 pl-4 text-xs">
                                    {signs.map((sign) => (
                                        <li key={sign.id}>
                                            {sign.name} ({sign.category_name})
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-xs text-muted-foreground">
                                    {t('Belum ada tanda skrining.')}
                                </p>
                            )}
                        </div>
                    </DialogBody>
                    <DialogFooter>
                        <DialogCancel>{t('Tutup')}</DialogCancel>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </SidebarCardSection>
    );
}

function ObservationSection({
    destinationId,
    examinationNumber,
    observations,
    editable,
    onCreated,
}: {
    destinationId: string;
    examinationNumber: string;
    observations: readonly SidebarObservation[];
    editable: boolean;
    onCreated: () => Promise<void>;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const [dialogOpen, setDialogOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [subjective, setSubjective] = useState('');
    const [objective, setObjective] = useState('');
    const [assessment, setAssessment] = useState('');
    const [plan, setPlan] = useState('');
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const resetForm = () => {
        setTitle('');
        setSubjective('');
        setObjective('');
        setAssessment('');
        setPlan('');
        setErrors({});
        setFormError(null);
    };

    const handleOpenChange = (nextOpen: boolean) => {
        if (saving) return;
        setDialogOpen(nextOpen);
        if (!nextOpen) {
            resetForm();
        }
    };

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            setErrors({ title: [t('Judul observasi wajib diisi.')] });
            setFormError(null);
            return;
        }
        if (trimmedTitle.length > 150) {
            setErrors({
                title: [t('Judul observasi maksimal 150 karakter.')],
            });
            setFormError(null);
            return;
        }

        setSaving(true);
        setErrors({});
        setFormError(null);
        try {
            await api.healthcareExaminationSidebarCreateObservation({
                params: { id: destinationId },
                body: {
                    title: trimmedTitle,
                    subjective: subjective.trim() || null,
                    objective: objective.trim() || null,
                    assessment: assessment.trim() || null,
                    plan: plan.trim() || null,
                },
            });
            toast.success(t('Catatan observasi berhasil disimpan.'));
            setDialogOpen(false);
            resetForm();
            await onCreated();
        } catch (caught) {
            if (
                caught instanceof ApiError &&
                Object.keys(caught.errors).length > 0
            ) {
                setErrors(caught.errors);
                setFormError(null);
            } else {
                setFormError(
                    errorText(
                        caught,
                        t('Catatan observasi belum dapat disimpan.'),
                        t,
                    ),
                );
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <SidebarCardSection
            id="observation-soap"
            title={t('Catatan Observasi (SOAP)')}
            summary={
                observations.length > 0
                    ? t('{count} catatan', { count: observations.length })
                    : undefined
            }
        >
            <div className="space-y-3">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={!editable}
                    title={
                        editable
                            ? t('Buat catatan observasi SOAP baru')
                            : t('Pemeriksaan tidak dapat diubah.')
                    }
                    onClick={() => setDialogOpen(true)}
                >
                    <Plus aria-hidden="true" />
                    {t('Buat SOAP Observasi Baru')}
                </Button>

                <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-foreground">
                        {t('Riwayat SOAP Kunjungan Ini:')}
                    </h4>
                    {observations.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                            {t('Belum ada catatan observasi.')}
                        </p>
                    ) : (
                        <ul className="space-y-2">
                            {observations.map((item) => (
                                <li
                                    key={`${item.kind}-${item.id}`}
                                    className="space-y-1 rounded-md border p-2.5 text-xs"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-1">
                                        <span className="font-semibold text-foreground">
                                            {item.title}
                                        </span>
                                        {item.active && (
                                            <Badge variant="secondary">
                                                {t('Aktif')}
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="text-muted-foreground">
                                        {[
                                            formatDateTimeValue(
                                                item.recorded_at,
                                                formatRegion,
                                            ),
                                            examinationNumber,
                                            item.practitioner_name,
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </div>
                                    {item.subjective && (
                                        <p className="break-words text-foreground">
                                            <span className="font-medium text-muted-foreground">
                                                {t('S: ')}
                                            </span>
                                            {item.subjective}
                                        </p>
                                    )}
                                    {item.objective && (
                                        <p className="break-words text-foreground">
                                            <span className="font-medium text-muted-foreground">
                                                {t('O: ')}
                                            </span>
                                            {item.objective}
                                        </p>
                                    )}
                                    {item.assessment && (
                                        <p className="break-words text-foreground">
                                            <span className="font-medium text-muted-foreground">
                                                {t('A: ')}
                                            </span>
                                            {item.assessment}
                                        </p>
                                    )}
                                    {item.plan && (
                                        <p className="break-words text-foreground">
                                            <span className="font-medium text-muted-foreground">
                                                {t('P: ')}
                                            </span>
                                            {item.plan}
                                        </p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>

            <Dialog open={dialogOpen} onOpenChange={handleOpenChange}>
                <DialogContent size="compact">
                    <form
                        noValidate
                        className="contents"
                        onSubmit={(event) => void handleSubmit(event)}
                    >
                        <DialogHeader>
                            <DialogTitle>
                                {t('Buat SOAP Observasi Baru')}
                            </DialogTitle>
                            <DialogDescription>
                                {t(
                                    'Tambahkan catatan perkembangan observasi untuk kunjungan pemeriksaan ini.',
                                )}
                            </DialogDescription>
                        </DialogHeader>
                        <DialogBody className="space-y-4">
                            {formError && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    {formError}
                                </p>
                            )}
                            <FormControl error={errors.title?.join(' ')}>
                                <Input
                                    label={t('Judul')}
                                    required
                                    maxLength={150}
                                    value={title}
                                    onChange={(event) =>
                                        setTitle(event.target.value)
                                    }
                                />
                            </FormControl>
                            <FormControl error={errors.subjective?.join(' ')}>
                                <Textarea
                                    label={t('Subjektif')}
                                    rows={2}
                                    value={subjective}
                                    onChange={(event) =>
                                        setSubjective(event.target.value)
                                    }
                                />
                            </FormControl>
                            <FormControl error={errors.objective?.join(' ')}>
                                <Textarea
                                    label={t('Objektif')}
                                    rows={2}
                                    value={objective}
                                    onChange={(event) =>
                                        setObjective(event.target.value)
                                    }
                                />
                            </FormControl>
                            <FormControl error={errors.assessment?.join(' ')}>
                                <Textarea
                                    label={t('Asesmen')}
                                    rows={2}
                                    value={assessment}
                                    onChange={(event) =>
                                        setAssessment(event.target.value)
                                    }
                                />
                            </FormControl>
                            <FormControl error={errors.plan?.join(' ')}>
                                <Textarea
                                    label={t('Perencanaan')}
                                    rows={2}
                                    value={plan}
                                    onChange={(event) =>
                                        setPlan(event.target.value)
                                    }
                                />
                            </FormControl>
                        </DialogBody>
                        <DialogFooter>
                            <DialogAction type="submit" disabled={saving}>
                                {saving ? t('Menyimpan…') : t('Simpan')}
                            </DialogAction>
                            <DialogCancel disabled={saving} />
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </SidebarCardSection>
    );
}

function CkgSection({
    destinationId,
    marked,
    markedAt,
    editable,
    onUpdated,
}: {
    destinationId: string;
    marked: boolean;
    markedAt: string | null;
    editable: boolean;
    onUpdated: () => Promise<void>;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const [saving, setSaving] = useState(false);

    const handleToggle = async () => {
        if (!editable) return;
        setSaving(true);
        try {
            const nextMarked = !marked;
            await api.healthcareExaminationSidebarUpdateCkg({
                params: { id: destinationId },
                body: { marked: nextMarked },
            });
            toast.success(
                nextMarked
                    ? t('Pasien ditandai sudah CKG.')
                    : t('Penanda CKG dibatalkan.'),
            );
            await onUpdated();
        } catch (caught) {
            toast.error(
                errorText(caught, t('Penanda CKG belum dapat diperbarui.'), t),
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <SidebarCardSection
            id="ckg"
            title={t('CKG (Cek Kesehatan Gratis)')}
            summary={marked ? t('Sudah ditandai') : undefined}
        >
            <div className="space-y-3">
                <Button
                    type="button"
                    size="sm"
                    variant={marked ? 'outline' : 'default'}
                    className="w-full"
                    disabled={!editable || saving}
                    onClick={() => void handleToggle()}
                >
                    {marked
                        ? t('Batalkan Penanda CKG')
                        : t('Tandai Pasien Sudah CKG')}
                </Button>
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-xs">
                    {marked ? (
                        <div className="space-y-0.5">
                            <p className="font-medium text-foreground">
                                {t('Pasien sudah ditandai CKG')}
                            </p>
                            {markedAt && (
                                <p className="text-muted-foreground">
                                    {formatDateTimeValue(
                                        markedAt,
                                        formatRegion,
                                    )}
                                </p>
                            )}
                        </div>
                    ) : (
                        <p className="text-muted-foreground">
                            {t('Belum ada data CKG untuk pasien ini.')}
                        </p>
                    )}
                </div>
            </div>
        </SidebarCardSection>
    );
}

export function ExaminationSidebar({
    destinationId,
    entry,
    shown,
    recordMetadata,
    draft,
    setDraft,
    errors,
    editable,
    busy,
    onRefer,
    cpptOpen,
    onCpptOpenChange,
}: {
    destinationId: string;
    entry: Entry;
    shown: MedicalRecordShown;
    recordMetadata: MedicalRecordMetadata;
    draft: MedicalRecordDraft;
    setDraft: Dispatch<SetStateAction<MedicalRecordDraft>>;
    errors: Record<string, string[]>;
    editable: boolean;
    busy: boolean;
    onRefer:
        | ((
              request: ReferralRequest,
          ) => Promise<Record<string, string[]> | null>)
        | null;
    cpptOpen: boolean;
    onCpptOpenChange: (open: boolean) => void;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();

    const sidebarQuery = useQuery(
        orpc.healthcareExaminationSidebar.queryOptions({
            input: { params: { id: destinationId } },
            select: (response) => response.body.data,
        }),
    );

    const sidebar = sidebarQuery.data ?? null;
    const canEditSidebar = editable && !busy;

    const refreshSidebar = async () => {
        await queryClient.invalidateQueries({
            queryKey: orpc.healthcareExaminationSidebar.key(),
        });
    };

    const refreshIlpTargets = async () => {
        await Promise.all([
            queryClient.invalidateQueries({
                queryKey: orpc.healthcareExaminationSidebar.key(),
            }),
            queryClient.invalidateQueries({
                queryKey: orpc.healthcareExaminationShow.key(),
            }),
            queryClient.invalidateQueries({
                queryKey: orpc.healthcareMedicalRecordShow.key(),
            }),
        ]);
    };

    const patientId = sidebar?.patient_profile.patient_id ?? entry.patient_id;
    const registrationId =
        sidebar?.patient_profile.registration_id ?? entry.visit_id;

    return (
        <div className="min-w-0 space-y-3 lg:w-[var(--exam-sidebar-w,336px)] lg:shrink-0">
            {sidebarQuery.isError && (
                <Alert variant="destructive">
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            {errorText(
                                sidebarQuery.error,
                                t('Ringkasan panel kiri belum dapat dimuat.'),
                                t,
                            )}
                        </span>
                        <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => void sidebarQuery.refetch()}
                        >
                            {t('Coba lagi')}
                        </Button>
                    </AlertDescription>
                </Alert>
            )}

            {shown.data.discharge && (
                <DischargePanel
                    destinationId={destinationId}
                    visitDate={entry.date}
                    startedAt={entry.started_at}
                    finishedAt={entry.finished_at}
                    discharge={draft.discharge ?? shown.data.discharge}
                    setDischarge={(discharge) =>
                        setDraft((current) => ({
                            ...current,
                            discharge,
                        }))
                    }
                    metadata={recordMetadata}
                    errors={errors}
                    disabled={!canEditSidebar}
                    onRefer={onRefer}
                />
            )}

            <PatientProfileSection
                entry={entry}
                profile={sidebar?.patient_profile ?? null}
            />

            <PatientHistorySection destinationId={destinationId} />

            <ScreeningHistorySection destinationId={destinationId} />

            <SpecialDiseasesSection destinationId={destinationId} />

            <PregnancyRiskSection risk={sidebar?.pregnancy_risk ?? null} />

            <IlpSection
                destinationId={destinationId}
                ilp={sidebar?.ilp ?? null}
                visualScreening={sidebar?.visual_screening ?? null}
                editable={canEditSidebar}
                onSaved={refreshIlpTargets}
            />

            <VisualScreeningSection
                visualScreening={sidebar?.visual_screening ?? null}
            />

            {shown.context.panels.includes('cppt') ? (
                <CpptPanel
                    destinationId={destinationId}
                    open={cpptOpen}
                    onOpenChange={onCpptOpenChange}
                />
            ) : (
                <CpptPopupDialog
                    destinationId={destinationId}
                    open={cpptOpen}
                    onOpenChange={onCpptOpenChange}
                />
            )}

            <ObservationSection
                destinationId={destinationId}
                examinationNumber={entry.examination_number}
                observations={sidebar?.observations ?? []}
                editable={canEditSidebar}
                onCreated={refreshSidebar}
            />

            <CkgSection
                destinationId={destinationId}
                marked={sidebar?.ckg.marked ?? false}
                markedAt={sidebar?.ckg.marked_at ?? null}
                editable={canEditSidebar}
                onUpdated={refreshSidebar}
            />

            <PatientDocumentsCard
                patientId={patientId}
                registrationId={registrationId}
                canManage={canEditSidebar}
            />
        </div>
    );
}
