import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Button } from '@operations-metta/ui/button';
import {
    Card,
    CardAction,
    CardContent,
    CardHeader,
    CardTitle,
} from '@operations-metta/ui/card';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import type { DataTableRowAction } from '@operations-metta/ui/data-table';
import { displayDate } from '@operations-metta/ui/date-picker';
import { DateRangePicker } from '@operations-metta/ui/date-range-picker';
import { FilterPane } from '@operations-metta/ui/filter-pane';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { ListPageLayout } from '@operations-metta/ui/list-page-layout';
import { MultiSelect } from '@operations-metta/ui/multi-select';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@operations-metta/ui/tooltip';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { cn } from '@operations-metta/ui/utils';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { SkipForward, Stethoscope, UserX, Volume2 } from 'lucide-react';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
    api,
    definePage,
    errorText,
    orpc,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import {
    ageText,
    DestinationStatusDot,
    DestinationStatusText,
    destinationStatusLabels,
    timeText,
} from './queue-display.tsx';
import {
    defaultPractitioner,
    defaultSection,
    placeRoom,
    readPlace,
    rememberPlace,
    resolveSectionSelection,
    type Place,
} from './queue-place.ts';
import {
    destinationStatuses,
    isDestinationStatus,
    nextStatus,
    type DestinationStatus,
} from './queue.statuses.ts';
import { CoverageLogoMark } from '../../coverage/coverage-logo-field.tsx';

// Antrean poli: pilih poli dan ruangan tempat memanggil, lalu Panggil berikutnya. Ruangan yang lebih dulu memanggil
// mendapat pasien berikutnya ke ruangannya. Ruangan diingat per perangkat, karena komputer poli berada di satu ruangan.

const route = getRouteApi('/_app/healthcare/examination/queue');
const ALL = 'all';
type Row = ApiBody<'healthcareExaminationQueue'>['data'][number];
type Counts = ApiBody<'healthcareExaminationQueue'>['counts'];
type Search = z.infer<typeof searchSchema>;
const searchSchema = z.object({
    q: z.string().max(200).optional(),
    section: z.string().max(1000).optional(),
    date: z.string().max(10).optional(),
    from: z.string().max(10).optional(),
    to: z.string().max(10).optional(),
    cluster: z.string().max(100).optional(),
    practitioner: z.string().max(100).optional(),
    status: z.enum(destinationStatuses).optional(),
});

// Batal ikut dihitung dan ditampilkan seperti daftar poli sistem lama, tetapi tidak masuk Total
// (poly/views/outpatient/datatable.php:86-93).
const countOf: Record<DestinationStatus, keyof Counts> = {
    menunggu: 'waiting',
    dipanggil: 'called',
    diperiksa: 'in_examination',
    selesai: 'done',
    tidak_datang: 'no_show',
    batal: 'cancelled',
};

const realtimeDebounceMs = 200;

// Label sistem lama: Periksa sebelum pemeriksaan dimulai, Lihat sesudahnya.
function openLabel(row: Row): string {
    return isDestinationStatus(row.status) &&
        nextStatus('mulai_periksa', row.status)
        ? 'Periksa'
        : 'Lihat';
}

function Counters({
    counts,
    active,
    onPick,
}: {
    counts: Counts | null;
    active: DestinationStatus | undefined;
    onPick: (status: DestinationStatus | undefined) => void;
}): ReactNode {
    const number = (value: number | undefined) =>
        value === undefined ? '…' : value.toLocaleString('id-ID');
    return (
        <div
            role="group"
            aria-label="Saring menurut status"
            className="flex flex-wrap items-center gap-1 text-xs"
        >
            {destinationStatuses.map((status) => (
                <Button
                    key={status}
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-pressed={active === status}
                    onClick={() =>
                        onPick(active === status ? undefined : status)
                    }
                    className={cn(
                        'gap-1.5 rounded-full font-normal',
                        active === status && 'bg-accent font-semibold',
                    )}
                >
                    <DestinationStatusDot status={status} />
                    {destinationStatusLabels[status]}
                    <span className="font-semibold tabular-nums">
                        {number(counts?.[countOf[status]])}
                    </span>
                </Button>
            ))}
            <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={active === undefined}
                onClick={() => onPick(undefined)}
                className={cn(
                    'rounded-full font-normal text-muted-foreground',
                    active === undefined && 'bg-accent',
                )}
            >
                Total
                <span className="font-semibold text-foreground tabular-nums">
                    {number(counts?.total)}
                </span>
            </Button>
        </div>
    );
}

function Fact({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}): ReactNode {
    return (
        <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="truncate">{children || '—'}</dd>
        </div>
    );
}

function QueuePage(): ReactNode {
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareExaminationMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    // Label jenis kelamin dari data acuan pasien; tanpa izin pasien kodenya yang tampil.
    const patientMetadata = useQuery(
        orpc.healthcarePatientMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [place, setPlace] = useState(readPlace);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [counts, setCounts] = useState<Counts | null>(null);
    const [current, setCurrent] = useState<Row | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const filterPanelId = useId();

    const allSections = search.section === ALL;
    const explicitSectionIds =
        !allSections && search.section
            ? Array.from(
                  new Set(
                      search.section
                          .split(',')
                          .map((value) => value.trim())
                          .filter(Boolean),
                  ),
              )
            : [];
    const explicitSections = explicitSectionIds
        .map((id) => metadata.sections.find((item) => item.id === id))
        .filter(
            (item): item is (typeof metadata.sections)[number] =>
                item !== undefined,
        );
    const fallbackSection = defaultSection(
        metadata.sections,
        place,
        metadata.user_practitioner_ids,
    );
    const selectedSections =
        explicitSections.length > 0
            ? explicitSections
            : allSections
              ? []
              : fallbackSection
                ? [fallbackSection]
                : [];
    const selectedSectionIds = selectedSections.map((item) => item.id);
    const singleSection =
        selectedSections.length === 1 ? selectedSections[0] : undefined;
    const usesRoom = singleSection?.uses_room ?? false;
    const sectionRooms = singleSection?.rooms ?? [];
    const roomId = usesRoom
        ? placeRoom(place, singleSection?.id, sectionRooms)
        : undefined;
    const allDates = search.from === ALL;
    const from = allDates ? '' : (search.from ?? search.date ?? metadata.date);
    const to = allDates
        ? ''
        : (search.to ?? search.date ?? (search.from ? from : metadata.date));
    const includesToday =
        allDates || (from <= metadata.date && metadata.date <= to);
    const canManage = metadata.permissions.manage && includesToday;
    const { cluster, status } = search;
    const practitionerOptions = Array.from(
        new Map(
            (selectedSections.length > 0 ? selectedSections : metadata.sections)
                .flatMap((item) => item.practitioners)
                .map((item) => [item.id, item]),
        ).values(),
    );
    // Pilihan Semua nakes ditulis ke alamat sebagai ALL, supaya saringan nakes bawaan tidak kembali.
    const practitionerChoice =
        search.practitioner ??
        defaultPractitioner(singleSection, metadata.user_practitioner_ids) ??
        ALL;
    const practitioner =
        practitionerChoice === ALL ? undefined : practitionerChoice;
    const gender = (code: string | null) =>
        code === null
            ? null
            : (patientMetadata.data?.reference_values.gender?.find(
                  (value) => value.code === code,
              )?.name ?? code);

    const sectionKey = selectedSectionIds.join(',');
    const singleSectionId = singleSection?.id;
    const loader = useCallback<ListLoader<Row>>(
        async ({ query, cursor, signal }) => {
            const { body } = await api.healthcareExaminationQueue(
                {
                    query: {
                        ...(allDates ? { from: ALL } : { from, to }),
                        ...(singleSectionId
                            ? { section_id: singleSectionId }
                            : sectionKey
                              ? { section_ids: sectionKey }
                              : {}),
                        ...(roomId ? { room_id: roomId } : {}),
                        ...(cluster ? { cluster_id: cluster } : {}),
                        ...(practitioner
                            ? { practitioner_id: practitioner }
                            : {}),
                        ...(status ? { status } : {}),
                        q: query,
                        ...(cursor ? { cursor } : {}),
                    },
                },
                { signal },
            );
            if (!cursor) {
                setCounts(body.counts);
                setCurrent(body.current);
            }
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [
            allDates,
            from,
            to,
            singleSectionId,
            sectionKey,
            roomId,
            cluster,
            practitioner,
            status,
        ],
    );
    const list = useIncrementalList({
        loadItems: loader,
        query: search.q ?? '',
        getKey: (row) => row.id,
    });
    const reloadRef = useRef(list.reload);
    useEffect(() => {
        reloadRef.current = list.reload;
    });
    const streamQuery = useMemo(() => {
        const params = new URLSearchParams();
        if (allDates) {
            params.set('from', ALL);
        } else {
            params.set('from', from);
            params.set('to', to);
        }
        if (singleSectionId) {
            params.set('section_id', singleSectionId);
        } else if (sectionKey) {
            params.set('section_ids', sectionKey);
        }
        return params.toString();
    }, [allDates, from, sectionKey, singleSectionId, to]);
    useEffect(() => {
        if (typeof EventSource === 'undefined') return;
        let reloadTimer: ReturnType<typeof setTimeout> | null = null;
        let disconnected = false;
        let wasHidden = document.hidden;
        const scheduleReload = () => {
            if (reloadTimer !== null) clearTimeout(reloadTimer);
            reloadTimer = setTimeout(() => {
                reloadTimer = null;
                reloadRef.current();
            }, realtimeDebounceMs);
        };
        const source = new EventSource(
            `/api/modules/healthcare/v1/examination/queue/stream?${streamQuery}`,
        );
        source.addEventListener('queue-changed', scheduleReload);
        source.onerror = () => {
            disconnected = true;
        };
        source.onopen = () => {
            if (disconnected) {
                disconnected = false;
                scheduleReload();
            }
        };
        const onVisibility = () => {
            if (document.hidden) {
                wasHidden = true;
                return;
            }
            if (wasHidden) {
                wasHidden = false;
                scheduleReload();
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            source.close();
            if (reloadTimer !== null) clearTimeout(reloadTimer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [streamQuery]);
    const setSearch = (next: Partial<Search>) =>
        void navigate({
            search: (previous) =>
                Object.fromEntries(
                    Object.entries<string | undefined>({
                        ...previous,
                        ...next,
                    }).filter(
                        ([, value]) => value !== undefined && value !== '',
                    ),
                ),
            replace: true,
        });
    const choice = (value: string | null) =>
        value === ALL || value === null ? undefined : value;
    const pickPlace = (next: Place) => {
        setPlace(next);
        rememberPlace(next);
    };
    const openExamination = (row: Row) =>
        void navigate({
            to: '/healthcare/examination/medical-record/$token',
            params: { token: row.url_token },
        });

    // Satu tindakan antrean: pesan berhasil sebagai toast, penolakan tetap terlihat sampai tindakan berikutnya.
    const run = async (
        perform: () => Promise<{ body: { data: Row } }>,
        success: (row: Row) => string,
        fallback: string,
    ): Promise<Row | null> => {
        setBusy(true);
        try {
            const { body } = await perform();
            setMessage(null);
            toast.success(success(body.data));
            list.reload();
            return body.data;
        } catch (caught) {
            setMessage(errorText(caught, fallback));
            list.reload();
            return null;
        } finally {
            setBusy(false);
        }
    };
    const recall = (row: Row) =>
        void run(
            () =>
                api.healthcareExaminationRecall({
                    params: { id: row.id },
                    body: {},
                }),
            (saved) => `${saved.queue_code} dipanggil ulang.`,
            'Pasien belum dipanggil ulang.',
        );
    const skip = (row: Row) =>
        void run(
            () =>
                api.healthcareExaminationSkip({
                    params: { id: row.id },
                    body: {},
                }),
            (saved) =>
                `${saved.queue_code} dilewati dan kembali antre di belakang.`,
            'Pasien belum dilewati.',
        );
    const noShow = (row: Row) =>
        void run(
            () =>
                api.healthcareExaminationNoShow({
                    params: { id: row.id },
                    body: {},
                }),
            (saved) => `${saved.queue_code} ditandai tidak datang.`,
            'Pasien belum ditandai tidak datang.',
        );
    const start = async (row: Row) => {
        if (
            row.status !== 'dipanggil' &&
            row.uses_room &&
            !roomId &&
            !row.room_id
        ) {
            setMessage('Pilih ruangan pemeriksaan lebih dulu.');
            return;
        }
        const started = await run(
            () =>
                api.healthcareExaminationStart({
                    params: { id: row.id },
                    body:
                        row.status === 'dipanggil' || !row.uses_room
                            ? {}
                            : { room_id: roomId ?? row.room_id },
                }),
            (saved) => `Pemeriksaan ${saved.queue_code} dimulai.`,
            'Pemeriksaan belum dimulai.',
        );
        if (started) openExamination(started);
    };
    const finish = (row: Row) =>
        void run(
            () =>
                api.healthcareExaminationFinish({
                    params: { id: row.id },
                    body: {},
                }),
            (saved) => `Pemeriksaan ${saved.queue_code} selesai.`,
            'Pemeriksaan belum diselesaikan.',
        );

    // Periksa untuk pasien yang belum diperiksa dan Lihat untuk sisanya membuka halaman pemeriksaan, seperti daftar poli
    // sistem lama; Panggil dan Mulai periksa ada di halaman itu juga.
    const rowActions = (row: Row): DataTableRowAction[] => {
        const actions: DataTableRowAction[] = [
            { id: 'open', label: openLabel(row) },
        ];
        if (!canManage || row.date !== metadata.date) return actions;
        if (row.status === 'dipanggil')
            actions.push(
                { id: 'recall', label: 'Panggil ulang' },
                { id: 'skip', label: 'Lewati' },
                { id: 'no-show', label: 'Tidak datang' },
            );
        if (['menunggu', 'dipanggil', 'tidak_datang'].includes(row.status))
            actions.push({ id: 'start', label: 'Mulai periksa' });
        if (row.status === 'diperiksa')
            actions.push({ id: 'finish', label: 'Selesai periksa' });
        return actions;
    };
    const rowHandlers: Record<string, (row: Row) => void> = {
        open: openExamination,
        recall,
        skip,
        'no-show': noShow,
        start: (row) => void start(row),
        finish,
    };

    return (
        <ListPageLayout
            header={
                <RecordActionBar
                    title="Antrean poli"
                    search={{
                        value: search.q ?? '',
                        onValueChange: (q) => setSearch({ q }),
                        label: 'Cari pasien di antrean',
                        placeholder:
                            'Cari nomor antrean, NRM, nama, atau NoReg...',
                    }}
                    filter={{
                        open: filtersOpen,
                        onOpenChange: setFiltersOpen,
                        active: Boolean(
                            search.from ||
                            search.to ||
                            search.date ||
                            cluster ||
                            practitioner ||
                            status,
                        ),
                        controls: filterPanelId,
                    }}
                    trailing={
                        <Counters
                            counts={counts}
                            active={status}
                            onPick={(next) => setSearch({ status: next })}
                        />
                    }
                />
            }
            filterPanel={
                filtersOpen ? (
                    <FilterPane
                        id={filterPanelId}
                        title="Filter"
                        onClose={() => setFiltersOpen(false)}
                    >
                        <div className="p-3">
                            <FormGrid columns={1}>
                                <FormControl>
                                    <DateRangePicker
                                        label="Tanggal"
                                        value={{ from, to }}
                                        onValueChange={(next) => {
                                            if (!next.from && !next.to) {
                                                setSearch({
                                                    date: undefined,
                                                    from: undefined,
                                                    to: undefined,
                                                });
                                                return;
                                            }
                                            const isDefault =
                                                next.from === metadata.date &&
                                                next.to === metadata.date;
                                            setSearch({
                                                date: undefined,
                                                from: isDefault
                                                    ? undefined
                                                    : next.from || undefined,
                                                to: isDefault
                                                    ? undefined
                                                    : next.to || undefined,
                                            });
                                        }}
                                    />
                                </FormControl>
                                <FormControl>
                                    <Select
                                        label="Klaster"
                                        items={[
                                            {
                                                value: ALL,
                                                label: 'Semua klaster',
                                            },
                                            ...metadata.clusters.map(
                                                (item) => ({
                                                    value: item.id,
                                                    label: `${item.code} ${item.name}`,
                                                }),
                                            ),
                                        ]}
                                        value={cluster ?? ALL}
                                        onValueChange={(value) =>
                                            setSearch({
                                                cluster: choice(value),
                                            })
                                        }
                                        searchPlaceholder="Cari klaster"
                                        emptyMessage="Klaster tidak ditemukan."
                                    />
                                </FormControl>
                                <FormControl>
                                    <Select
                                        label="Nakes"
                                        items={[
                                            {
                                                value: ALL,
                                                label: 'Semua nakes',
                                            },
                                            ...practitionerOptions.map(
                                                (item) => ({
                                                    value: item.id,
                                                    label: item.name,
                                                }),
                                            ),
                                        ]}
                                        value={practitionerChoice}
                                        onValueChange={(value) =>
                                            setSearch({
                                                practitioner:
                                                    value ?? undefined,
                                            })
                                        }
                                        searchPlaceholder="Cari nakes"
                                        emptyMessage="Tidak ada nakes berjadwal hari ini."
                                    />
                                </FormControl>
                                <FormControl>
                                    <Select
                                        label="Status"
                                        items={[
                                            {
                                                value: ALL,
                                                label: 'Semua status',
                                            },
                                            ...destinationStatuses.map(
                                                (value) => ({
                                                    value,
                                                    label: destinationStatusLabels[
                                                        value
                                                    ],
                                                }),
                                            ),
                                        ]}
                                        value={status ?? ALL}
                                        onValueChange={(value) =>
                                            setSearch({
                                                status:
                                                    value &&
                                                    isDestinationStatus(value)
                                                        ? value
                                                        : undefined,
                                            })
                                        }
                                        searchPlaceholder="Cari status"
                                        emptyMessage="Status tidak ditemukan."
                                    />
                                </FormControl>
                            </FormGrid>
                        </div>
                    </FilterPane>
                ) : null
            }
            footer={
                <p className="p-3 text-sm text-muted-foreground">
                    {list.items.length} pasien dimuat
                </p>
            }
        >
            <div className="flex min-h-0 flex-1 flex-col gap-2">
                {message && (
                    <Alert variant="destructive" className="shrink-0">
                        <AlertDescription>{message}</AlertDescription>
                    </Alert>
                )}
                <div className="flex shrink-0 flex-wrap items-center gap-3 px-4">
                    <div className="w-72 max-w-full">
                        <MultiSelect
                            label="Poli"
                            className="w-full"
                            items={[
                                { value: ALL, label: 'Semua poli' },
                                ...metadata.sections.map((item) => ({
                                    value: item.id,
                                    label: item.name,
                                })),
                            ]}
                            value={
                                allSections || selectedSectionIds.length === 0
                                    ? [ALL]
                                    : selectedSectionIds
                            }
                            onValueChange={(values) => {
                                const hadAll =
                                    allSections ||
                                    selectedSectionIds.length === 0;
                                const nextSections = resolveSectionSelection(
                                    hadAll,
                                    values,
                                    ALL,
                                );
                                if (nextSections.length === 1)
                                    pickPlace({
                                        ...place,
                                        section: nextSections[0],
                                    });
                                setSearch({
                                    section:
                                        nextSections.length === 0
                                            ? ALL
                                            : nextSections.join(','),
                                    practitioner: undefined,
                                });
                            }}
                            searchPlaceholder="Cari poli"
                            emptyMessage="Belum ada poli di unit kerja Anda."
                        />
                    </div>
                    {usesRoom && (
                        <div className="w-48">
                            <Select
                                label="Ruangan saya"
                                className="w-full"
                                items={[
                                    { value: ALL, label: 'Semua ruangan' },
                                    ...sectionRooms.map((room) => ({
                                        value: room.id,
                                        label: room.name,
                                    })),
                                ]}
                                value={roomId ?? ALL}
                                onValueChange={(value) => {
                                    if (!singleSection) return;
                                    pickPlace({
                                        ...place,
                                        rooms: {
                                            ...place.rooms,
                                            [singleSection.id]: value || ALL,
                                        },
                                    });
                                }}
                                searchPlaceholder="Cari ruangan"
                                emptyMessage="Poli ini belum punya ruangan."
                            />
                        </div>
                    )}
                    {usesRoom && !roomId && !current && (
                        <p className="text-sm text-muted-foreground">
                            Pilih ruangan Anda untuk memanggil pasien.
                        </p>
                    )}
                </div>
                {current && (
                    <Card className="mx-4 shrink-0 gap-3 py-3">
                        <CardHeader className="px-4 pt-1">
                            <CardTitle className="flex flex-wrap items-baseline gap-3">
                                <span className="text-3xl font-bold tabular-nums">
                                    {current.queue_code}
                                </span>
                                <span className="text-base">
                                    {current.patient_name}
                                </span>
                                <span className="text-sm font-normal text-muted-foreground">
                                    Dipanggil {timeText(current.called_at)}
                                    {current.call_count > 1
                                        ? ` · ${String(current.call_count)} kali`
                                        : ''}
                                </span>
                            </CardTitle>
                            {canManage && (
                                <CardAction className="flex flex-wrap gap-1">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="command"
                                        disabled={busy}
                                        onClick={() => recall(current)}
                                    >
                                        <Volume2 aria-hidden="true" />
                                        Panggil ulang
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="command"
                                        disabled={busy}
                                        onClick={() => skip(current)}
                                    >
                                        <SkipForward aria-hidden="true" />
                                        Lewati
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="command"
                                        disabled={busy}
                                        onClick={() => noShow(current)}
                                    >
                                        <UserX aria-hidden="true" />
                                        Tidak datang
                                    </Button>
                                    <Button
                                        type="button"
                                        size="command"
                                        disabled={busy}
                                        onClick={() => void start(current)}
                                    >
                                        <Stethoscope aria-hidden="true" />
                                        Mulai periksa
                                    </Button>
                                </CardAction>
                            )}
                        </CardHeader>
                        <CardContent className="px-4">
                            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3 lg:grid-cols-6">
                                <Fact label="NRM">{current.patient_nrm}</Fact>
                                <Fact label="Umur">{ageText(current)}</Fact>
                                <Fact label="Jenis kelamin">
                                    {gender(current.gender)}
                                </Fact>
                                <Fact label="Klaster / siklus hidup">
                                    {current.cluster_code &&
                                        `${current.cluster_code} · ${current.life_cycle_name ?? ''}`}
                                </Fact>
                                <Fact label="Tipe pasien">
                                    <span className="inline-flex items-center gap-2">
                                        <CoverageLogoMark
                                            logoUrl={current.coverage_logo_url}
                                            label={
                                                current.guarantor_name ??
                                                current.patient_type_name
                                            }
                                            hasIdentity={
                                                current.guarantor_name !==
                                                    null ||
                                                current.requires_guarantor ||
                                                current.requires_card_number
                                            }
                                            size="sm"
                                        />
                                        <span>
                                            {current.guarantor_name
                                                ? `${current.patient_type_name} · ${current.guarantor_name}`
                                                : current.patient_type_name}
                                            {current.card_number
                                                ? ` · ${current.card_number_label ?? 'No. kartu'}: ${current.card_number}`
                                                : ''}
                                        </span>
                                    </span>
                                </Fact>
                                <Fact label="Nakes">
                                    {current.practitioner_name}
                                </Fact>
                            </dl>
                        </CardContent>
                    </Card>
                )}
                <DataTable
                    data={list.items}
                    getRowKey={(row) => row.id}
                    getRowLabel={(row) =>
                        `${row.queue_code} ${row.patient_name}`
                    }
                    showRowNumbers
                    actionsPlacement="inline"
                    actions={[{ id: 'open', label: 'Periksa' }]}
                    getRowActions={rowActions}
                    onRowAction={(action, row) => rowHandlers[action]?.(row)}
                    onRowClick={openExamination}
                    incremental={list}
                    emptyMessage={
                        metadata.sections.length === 0
                            ? 'Belum ada poli di unit kerja Anda.'
                            : selectedSections.length === 1
                              ? 'Belum ada pasien di antrean poli ini.'
                              : selectedSections.length > 1
                                ? 'Belum ada pasien di antrean poli yang dipilih.'
                                : 'Belum ada pasien di antrean.'
                    }
                    columns={[
                        {
                            id: 'queue',
                            header: 'Antrean',
                            width: 80,
                            cell: (row) => (
                                <DataTableText>
                                    <span className="font-semibold tabular-nums">
                                        {row.queue_code}
                                    </span>
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'registration',
                            header: 'Waktu & NoReg',
                            width: 170,
                            cell: (row) => (
                                <DataTableText multiline>
                                    <span className="block tabular-nums">
                                        {displayDate(row.date)}{' '}
                                        {timeText(row.registered_at)}
                                    </span>
                                    <span className="block text-muted-foreground tabular-nums">
                                        {row.registration_number}
                                    </span>
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'patient',
                            header: 'Data pasien',
                            width: 420,
                            cell: (row) => (
                                <DataTableText multiline>
                                    <ul className="grid list-disc grid-cols-1 gap-x-5 gap-y-0.5 pl-4 sm:grid-cols-2">
                                        <li className="font-semibold sm:col-span-2">
                                            {row.patient_name}
                                        </li>
                                        <li>No. RM: {row.patient_nrm}</li>
                                        <li>No. HP: {row.phone ?? '—'}</li>
                                        <li>NIK: {row.nik ?? '—'}</li>
                                        <li>
                                            Jenis pasien:{' '}
                                            {row.guarantor_name
                                                ? `${row.patient_type_name} · ${row.guarantor_name}`
                                                : row.patient_type_name}
                                        </li>
                                        {(row.requires_card_number ||
                                            row.card_number !== null) && (
                                            <li className="sm:col-span-2">
                                                {row.card_number_label ??
                                                    'No. kartu'}
                                                :{' '}
                                                {row.card_number ? (
                                                    <span className="font-medium text-success tabular-nums">
                                                        {row.card_number}
                                                    </span>
                                                ) : (
                                                    '—'
                                                )}
                                            </li>
                                        )}
                                        <li>
                                            J/K: {gender(row.gender) ?? '—'}
                                        </li>
                                        <li>
                                            Tgl. lahir:{' '}
                                            {row.birth_date
                                                ? displayDate(row.birth_date)
                                                : '—'}
                                        </li>
                                        <li>Umur: {ageText(row) ?? '—'}</li>
                                        <li>
                                            Klaster:{' '}
                                            {row.cluster_code
                                                ? `${row.cluster_code}${row.life_cycle_name ? ` · ${row.life_cycle_name}` : ''}`
                                                : '—'}
                                        </li>
                                        <li className="sm:col-span-2">
                                            Alamat:{' '}
                                            {row.address?.replaceAll(
                                                '\n',
                                                ', ',
                                            ) || '—'}
                                        </li>
                                    </ul>
                                </DataTableText>
                            ),
                        },
                        ...(selectedSections.length !== 1
                            ? [
                                  {
                                      id: 'section',
                                      header: 'Poli',
                                      width: 145,
                                      cell: (row: Row) => (
                                          <DataTableText>
                                              {row.section_name}
                                          </DataTableText>
                                      ),
                                  },
                              ]
                            : []),
                        {
                            id: 'payer',
                            header: 'Penjamin',
                            width: 145,
                            cell: (row) => {
                                const label =
                                    row.guarantor_name ?? row.patient_type_name;
                                const hasIdentity =
                                    row.coverage_logo_url !== null ||
                                    row.guarantor_name !== null ||
                                    row.requires_guarantor ||
                                    row.requires_card_number;
                                return (
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <div className="flex items-center gap-2">
                                                <CoverageLogoMark
                                                    logoUrl={
                                                        row.coverage_logo_url
                                                    }
                                                    label={label}
                                                    hasIdentity={hasIdentity}
                                                />
                                                <DataTableText multiline>
                                                    <span className="block font-medium">
                                                        {label}
                                                    </span>
                                                    {row.guarantor_name && (
                                                        <span className="block text-muted-foreground">
                                                            {
                                                                row.patient_type_name
                                                            }
                                                        </span>
                                                    )}
                                                </DataTableText>
                                            </div>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                            {row.guarantor_name
                                                ? `${row.patient_type_name} · ${row.guarantor_name}`
                                                : row.patient_type_name}
                                            {row.card_number
                                                ? ` (${row.card_number_label ?? 'No. kartu'}: ${row.card_number})`
                                                : ''}
                                        </TooltipContent>
                                    </Tooltip>
                                );
                            },
                        },
                        {
                            id: 'practitioner',
                            header: 'Nakes',
                            width: 170,
                            cell: (row) => (
                                <DataTableText>
                                    {row.practitioner_name ?? '—'}
                                </DataTableText>
                            ),
                        },
                        ...(usesRoom
                            ? [
                                  {
                                      id: 'room',
                                      header: 'Ruangan',
                                      width: 140,
                                      cell: (row: Row) => (
                                          <DataTableText multiline>
                                              <span className="block">
                                                  {row.room_name ?? '—'}
                                              </span>
                                              {row.called_at && (
                                                  <span className="block text-muted-foreground tabular-nums">
                                                      Dipanggil{' '}
                                                      {timeText(row.called_at)}
                                                  </span>
                                              )}
                                          </DataTableText>
                                      ),
                                  },
                              ]
                            : []),
                        {
                            id: 'status',
                            header: 'Status',
                            width: 130,
                            cell: (row) => (
                                <DataTableText>
                                    <DestinationStatusText
                                        status={row.status}
                                    />
                                </DataTableText>
                            ),
                        },
                    ]}
                />
            </div>
        </ListPageLayout>
    );
}

export const page = definePage({
    path: '/healthcare/examination/queue',
    layout: 'app',
    title: 'Antrean poli',
    usageCategory: 'task',
    validateSearch: searchSchema,
    component: QueuePage,
});
