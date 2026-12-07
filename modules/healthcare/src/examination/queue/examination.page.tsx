import { ActionButton } from '@operations-metta/ui/action-button';
import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Button } from '@operations-metta/ui/button';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@operations-metta/ui/card';
import { displayDate } from '@operations-metta/ui/date-picker';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import {
    useQuery,
    useQueryClient,
    useSuspenseQuery,
} from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import {
    CheckCircle2,
    ChevronDown,
    ListOrdered,
    Save,
    Stethoscope,
    Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    definePage,
    errorText,
    FormErrorHeader,
    orpc,
    type ErrorAction,
    useUnsavedChangesGuard,
    type ApiBody,
} from '@core/platform/shell/index.ts';
import {
    MedicalRecordPanels,
    type MedicalRecordDraft,
    type MedicalRecordMetadata,
    type MedicalRecordShown,
} from '../medical-record/medical-record-panels.tsx';
import {
    buildDirtyPanelSavePayload,
    computeDirtyPanels,
    mergeNonDirtyPanels,
} from '../medical-record/medical-record-sync.ts';
import { DiagnosisPanels } from '../medical-record/diagnosis-panels.tsx';
import { OrderPanels } from '../medical-record/order-panels.tsx';
import { CpptPanel } from '../cppt/cppt-panel.tsx';
import {
    DischargePanel,
    type ReferralRequest,
} from '../discharge/discharge-panel.tsx';
import {
    ageText,
    DestinationStatusText,
    examinationNotFound,
    Loading,
    timeText,
} from './queue-display.tsx';
import { placeRoom, readPlace, rememberPlace } from './queue-place.ts';
import {
    isDestinationStatus,
    nextStatus,
    recordLockedMessage,
} from './queue.statuses.ts';

// Pemeriksaan rekam medis satu tujuan kunjungan, memakai token URL terenkripsi (rm_...) agar tidak membocorkan
// NoReg maupun kode poli di alamat browser.

const route = getRouteApi('/_app/healthcare/examination/medical-record/$token');

const SIDEBAR_WIDTH_KEY = 'metta.exam.sidebarWidth';
const DEFAULT_SIDEBAR_WIDTH = 336;
const MIN_SIDEBAR_WIDTH = 260;
const MAX_SIDEBAR_WIDTH = 520;

function clampSidebarWidth(value: number): number {
    return Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, Math.round(value)),
    );
}

function readSidebarWidth(): number {
    if (typeof window === 'undefined') return DEFAULT_SIDEBAR_WIDTH;
    try {
        const raw = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
        return Number.isFinite(raw) && raw > 0
            ? clampSidebarWidth(raw)
            : DEFAULT_SIDEBAR_WIDTH;
    } catch {
        return DEFAULT_SIDEBAR_WIDTH;
    }
}

type Entry = ApiBody<'healthcareExaminationShow'>['data'];
type Errors = Record<string, string[]>;

function Fact({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}): ReactNode {
    return (
        <div className="min-w-0">
            <dt className="text-[11px] font-medium text-muted-foreground">
                {label}
            </dt>
            <dd className="truncate text-xs text-foreground">
                {children || '—'}
            </dd>
        </div>
    );
}

function ExaminationPage(): ReactNode {
    const { token } = route.useParams();
    const entry = useQuery(
        orpc.healthcareExaminationShow.queryOptions({
            input: { params: { id: token } },
            select: (response) => response.body.data,
        }),
    );
    if (!entry.data)
        return (
            <Loading
                query={entry}
                notFound={examinationNotFound}
                failed="Kunjungan belum dapat dimuat."
                loading="Memuat kunjungan…"
            />
        );
    return <Examination entry={entry.data} />;
}

function Examination({ entry }: { entry: Entry }): ReactNode {
    const destinationId = entry.id;
    const { data: metadata } = useSuspenseQuery(
        orpc.healthcareExaminationMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const recordMetadata = useQuery(
        orpc.healthcareMedicalRecordMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    // Isian yang belum disimpan, dibawa melewati pemasangan ulang form sesudah Kirim ke farmasi menaikkan versi
    // pemeriksaan tanpa menyimpannya.
    const [carried, setCarried] = useState<MedicalRecordDraft | null>(null);
    const record = useQuery(
        orpc.healthcareMedicalRecordShow.queryOptions({
            input: { params: { id: destinationId } },
            select: (response) => response.body,
        }),
    );
    // Kesalahan hidup di luar form yang dipasang ulang setiap versi, supaya kegagalan sesudah Simpan berhasil (Kirim ke
    // farmasi, Selesai periksa) tetap terlihat.
    const [errors, setErrors] = useState<Errors>({});
    const [errorActions, setErrorActions] = useState<readonly ErrorAction[]>(
        [],
    );
    const [message, setMessage] = useState<string | null>(null);
    if (!record.data || !recordMetadata.data)
        return (
            <Loading
                query={record.isError ? record : recordMetadata}
                notFound={examinationNotFound}
                failed="Rekam medis belum dapat dimuat."
                loading="Memuat rekam medis…"
            />
        );
    return (
        <ExaminationRecord
            key={`${record.data.data.version ?? 'new'}-${record.data.context.status}`}
            entry={entry}
            shown={record.data}
            recordMetadata={recordMetadata.data}
            rooms={
                metadata.sections.find(
                    (section) => section.id === entry.section_id,
                )?.rooms ?? []
            }
            canManage={metadata.permissions.manage}
            errors={errors}
            setErrors={setErrors}
            errorActions={errorActions}
            setErrorActions={setErrorActions}
            message={message}
            setMessage={setMessage}
            carried={carried}
            setCarried={setCarried}
        />
    );
}

function ExaminationRecord({
    entry,
    shown,
    recordMetadata,
    rooms,
    canManage,
    errors,
    setErrors,
    errorActions,
    setErrorActions,
    message,
    setMessage,
    carried,
    setCarried,
}: {
    entry: Entry;
    shown: MedicalRecordShown;
    recordMetadata: MedicalRecordMetadata;
    rooms: readonly { id: string; name: string }[];
    canManage: boolean;
    errors: Errors;
    setErrors: (errors: Errors) => void;
    errorActions: readonly ErrorAction[];
    setErrorActions: (actions: readonly ErrorAction[]) => void;
    message: string | null;
    setMessage: (message: string | null) => void;
    carried: MedicalRecordDraft | null;
    setCarried: (draft: MedicalRecordDraft | null) => void;
}): ReactNode {
    const navigate = route.useNavigate();
    const queryClient = useQueryClient();
    const patientMetadata = useQuery(
        orpc.healthcarePatientMetadata.queryOptions({
            select: (response) => response.body,
        }),
    );
    const [draft, setDraft] = useState<MedicalRecordDraft>(
        carried ?? shown.data,
    );
    useEffect(() => {
        if (carried) setCarried(null);
    }, [carried, setCarried]);
    const [busy, setBusy] = useState(false);
    const editable = shown.context.editable;
    const dirty =
        editable && JSON.stringify(draft) !== JSON.stringify(shown.data);
    const leaveGuard = useUnsavedChangesGuard(dirty, () =>
        setDraft(shown.data),
    );
    const { token } = route.useParams();
    const entryOptions = orpc.healthcareExaminationShow.queryOptions({
        input: { params: { id: token } },
    });
    const splitContainerRef = useRef<HTMLDivElement>(null);
    const [sidebarWidth, setSidebarWidth] = useState<number>(readSidebarWidth);
    const [resizing, setResizing] = useState(false);
    const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

    useEffect(() => {
        splitContainerRef.current?.style.setProperty(
            '--exam-sidebar-w',
            `${String(sidebarWidth)}px`,
        );
        try {
            window.localStorage.setItem(
                SIDEBAR_WIDTH_KEY,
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
    const recordOptions = orpc.healthcareMedicalRecordShow.queryOptions({
        input: { params: { id: entry.id } },
    });
    const toQueue = () =>
        void navigate({
            to: '/healthcare/examination/queue',
            search: { section: entry.section_id },
        });

    const [place, setPlace] = useState(readPlace);
    const usesRoom = entry.uses_room;
    const roomId = usesRoom
        ? placeRoom(place, entry.section_id, rooms)
        : undefined;
    const status = isDestinationStatus(entry.status) ? entry.status : null;
    // Pasien yang belum terikat ruangan dipanggil atau diperiksa di ruangan pemanggil; yang lain memakai ruangannya.
    const unplaced = status !== null && nextStatus('panggil', status) !== null;
    const canCall =
        canManage &&
        status !== null &&
        (unplaced || nextStatus('panggil_ulang', status) !== null);
    const canStart =
        canManage &&
        status !== null &&
        nextStatus('mulai_periksa', status) !== null;
    const canFinish =
        editable &&
        status !== null &&
        nextStatus('selesai_periksa', status) !== null;
    const finished = shown.context.status === 'selesai';
    const [refusal, setRefusal] = useState<string | null>(null);
    const showEntry = (body: { data: Entry }) => {
        queryClient.setQueryData(entryOptions.queryKey, {
            status: 200,
            headers: {},
            body,
        });
        void queryClient.invalidateQueries({
            queryKey: orpc.healthcareExaminationQueue.key(),
        });
    };

    // Panggil dan Mulai periksa, seperti tombol di panel Status Pasien sistem lama. Penolakan tetap terlihat sampai
    // tindakan berikutnya.
    const perform = async (
        request: () => Promise<{ body: { data: Entry } }>,
        success: (row: Entry) => string,
        fallback: string,
    ): Promise<boolean> => {
        setBusy(true);
        try {
            const { body } = await request();
            setRefusal(null);
            showEntry(body);
            toast.success(success(body.data));
            return true;
        } catch (caught) {
            setRefusal(errorText(caught, fallback));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const call = () => {
        if (usesRoom && unplaced && !roomId) {
            setRefusal('Pilih ruangan tempat memanggil lebih dulu.');
            return;
        }
        void perform(
            () =>
                unplaced
                    ? api.healthcareExaminationCall({
                          params: { id: entry.id },
                          body: usesRoom && roomId ? { room_id: roomId } : {},
                      })
                    : api.healthcareExaminationRecall({
                          params: { id: entry.id },
                          body: {},
                      }),
            (row) =>
                row.room_name
                    ? `${row.queue_code} ${row.patient_name} dipanggil ke ${row.room_name}.`
                    : `${row.queue_code} ${row.patient_name} dipanggil.`,
            'Pasien belum dipanggil.',
        );
    };
    // Pesan berhasil sistem lama untuk Mulai dan Selesai (statuspasien_helper::update_statuspasien).
    const start = async () => {
        const room = roomId ?? entry.room_id;
        if (usesRoom && unplaced && !room) {
            setRefusal('Pilih ruangan pemeriksaan lebih dulu.');
            return;
        }
        if (
            await perform(
                () =>
                    api.healthcareExaminationStart({
                        params: { id: entry.id },
                        body: unplaced && usesRoom ? { room_id: room } : {},
                    }),
                () => 'Data berhasil diperbarui.',
                'Pemeriksaan belum dimulai.',
            )
        )
            await queryClient.invalidateQueries({
                queryKey: recordOptions.queryKey,
            });
    };
    const pickRoom = (value: string | null) => {
        if (!value) return;
        const next = {
            ...place,
            rooms: { ...place.rooms, [entry.section_id]: value },
        };
        setPlace(next);
        rememberPlace(next);
    };

    const fail = (caught: unknown, fallback: string) => {
        setErrorActions(caught instanceof ApiError ? caught.actions : []);
        if (caught instanceof ApiError && Object.keys(caught.errors).length) {
            setErrors(caught.errors);
            setMessage(null);
        } else {
            setErrors({});
            setMessage(errorText(caught, fallback));
        }
    };

    // Simpan seluruh tab. Berhasil memasang ulang form dari respons, sehingga Simpan berikutnya memakai versi terbaru.
    const showRecord = (body: MedicalRecordShown) =>
        queryClient.setQueryData(recordOptions.queryKey, {
            status: 200,
            headers: {},
            body,
        });
    const [conflictDetected, setConflictDetected] = useState(false);
    const reloadLatestRecord = async () => {
        setBusy(true);
        try {
            const latest = await api.healthcareMedicalRecordShow({
                params: { id: entry.id },
            });
            showRecord(latest.body);
            setDraft(latest.body.data);
            setConflictDetected(false);
            setMessage(null);
            setErrors({});
            toast.success('Data terbaru berhasil dimuat.');
        } catch (caught) {
            fail(caught, 'Data terbaru belum dapat dimuat.');
        } finally {
            setBusy(false);
        }
    };
    const idempotencyRef = useRef<{ signature: string; key: string } | null>(
        null,
    );
    const save = async (): Promise<boolean> => {
        setBusy(true);
        try {
            const payload = buildDirtyPanelSavePayload(draft, shown.data);
            const signature = JSON.stringify(payload);
            if (
                !idempotencyRef.current ||
                idempotencyRef.current.signature !== signature
            ) {
                idempotencyRef.current = {
                    signature,
                    key: `mr-${crypto.randomUUID()}`,
                };
            }
            const { body } = await api.healthcareMedicalRecordSave({
                params: { id: entry.id },
                body: payload,
                headers: {
                    'idempotency-key': idempotencyRef.current.key,
                },
            });
            idempotencyRef.current = null;
            setConflictDetected(false);
            setErrors({});
            setErrorActions([]);
            setMessage(null);
            toast.success('Data berhasil disimpan.');
            showRecord(body);
            void queryClient.invalidateQueries({
                queryKey: orpc.healthcareCppt.key(),
            });
            return true;
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) {
                setConflictDetected(true);
                // Konflik panel nyata: tarik versi terbaru untuk panel lain yang tidak sedang diedit.
                try {
                    const latest = await api.healthcareMedicalRecordShow({
                        params: { id: entry.id },
                    });
                    const dirtyPanels = computeDirtyPanels(draft, shown.data);
                    setDraft((current) =>
                        mergeNonDirtyPanels(
                            current,
                            latest.body.data,
                            dirtyPanels,
                        ),
                    );
                } catch {
                    // Abaikan jika refresh latar gagal.
                }
            }
            fail(caught, 'Terjadi kesalahan saat menyimpan data.');
            return false;
        } finally {
            setBusy(false);
        }
    };

    // Kirim ke farmasi menyimpan dan mengirim draf resep saja, seperti E-Resep sistem lama: isian lain tidak ikut
    // disimpan atau diperiksa. Isian lain tetap seperti di layar walau versi pemeriksaan naik, termasuk nilai awal
    // pemeriksaan baru yang hanya diberikan server selama rekam medis belum pernah disimpan.
    const send = async () => {
        setBusy(true);
        try {
            const { body } = await api.healthcarePrescriptionSend({
                params: { id: entry.id },
                body: {
                    version: draft.version,
                    doctor_id: draft.anamnesis?.doctor_id ?? null,
                    nurse_id: draft.anamnesis?.nurse_id ?? null,
                    prescriptions: draft.prescriptions,
                },
            });
            setErrors({});
            setErrorActions([]);
            setMessage(null);
            const before = new Set(
                shown.data.prescriptions
                    ?.filter((row) => row.status !== 'draf')
                    .map((row) => row.id),
            );
            const sent = body.data.prescriptions?.find(
                (row) => row.status !== 'draf' && !before.has(row.id),
            );
            toast.success(`Resep ${sent?.number ?? ''} dikirim ke farmasi.`);
            setCarried({
                ...draft,
                id: body.data.id,
                version: body.data.version,
                prescriptions: body.data.prescriptions,
            });
            showRecord(body);
        } catch (caught) {
            fail(caught, 'Resep belum dikirim ke farmasi.');
        } finally {
            setBusy(false);
        }
    };

    // Tambah Rujuk Internal menyimpan perubahan yang belum disimpan lebih dulu, lalu membuat tujuan baru dengan status
    // rujuk internal yang dipilih. Kesalahan isian dialog dikembalikan ke dialog.
    const refer = async (request: ReferralRequest): Promise<Errors | null> => {
        if (dirty && !(await save()))
            return {
                referral: [
                    'Rekam medis belum disimpan. Periksa isian yang perlu diperbaiki.',
                ],
            };
        try {
            const { body } = await api.healthcareInternalReferralCreate({
                params: { id: entry.id },
                body: {
                    ...request,
                    status_id: draft.discharge?.status_id ?? null,
                },
            });
            setErrors({});
            setErrorActions([]);
            setMessage(null);
            showRecord(body);
            setDraft(body.data);
            const referral = body.data.discharge?.internal_referrals.at(-1);
            if (referral)
                toast.success(
                    `Pasien dirujuk ke ${referral.section_name} dengan antrean ${referral.queue_code}.`,
                );
            void queryClient.invalidateQueries({
                queryKey: orpc.healthcareExaminationQueue.key(),
            });
            return null;
        } catch (caught) {
            if (caught instanceof ApiError && Object.keys(caught.errors).length)
                return caught.errors;
            return { referral: [errorText(caught, 'Pasien belum dirujuk.')] };
        }
    };

    // Selesai periksa menyimpan perubahan yang belum disimpan lebih dulu; server menolak pemeriksaan yang isian wajib
    // periksa fisiknya belum terisi.
    const finish = async () => {
        if (dirty && !(await save())) return;
        setBusy(true);
        try {
            const { body } = await api.healthcareExaminationFinish({
                params: { id: entry.id },
                body: {},
            });
            showEntry(body);
            await queryClient.invalidateQueries({
                queryKey: recordOptions.queryKey,
            });
            toast.success('Data berhasil diperbarui.');
        } catch (caught) {
            fail(caught, 'Pemeriksaan belum diselesaikan.');
        } finally {
            setBusy(false);
        }
    };

    const gender = entry.gender
        ? (patientMetadata.data?.reference_values.gender?.find(
              (value) => value.code === entry.gender,
          )?.name ?? entry.gender)
        : null;
    const notice =
        recordLockedMessage(shown.context.status) ??
        (canManage
            ? null
            : 'Anda dapat melihat pemeriksaan ini, tetapi belum diberi izin mengisinya.');

    return (
        <div className="flex h-full min-h-0 flex-col">
            {leaveGuard}
            <RecordActionBar title={`Pemeriksaan ${entry.queue_code}`}>
                <Button
                    type="button"
                    variant="ghost"
                    size="command"
                    onClick={toQueue}
                >
                    <ListOrdered aria-hidden="true" />
                    Antrean poli
                </Button>
                {canCall && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="command"
                        disabled={busy}
                        onClick={call}
                    >
                        <Volume2 aria-hidden="true" />
                        Panggil
                    </Button>
                )}
                {canStart && (
                    <Button
                        type="button"
                        size="command"
                        disabled={busy}
                        onClick={() => void start()}
                    >
                        <Stethoscope aria-hidden="true" />
                        Mulai periksa
                    </Button>
                )}
                {editable && finished && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="command"
                        data-action="save"
                        disabled={busy}
                        onClick={() => void save()}
                    >
                        <Save aria-hidden="true" />
                        {busy ? 'Menyimpan…' : 'Update'}
                    </Button>
                )}
                {editable && !finished && (
                    <ActionButton
                        action="save"
                        type="button"
                        pending={busy}
                        disabled={busy}
                        onClick={() => void save()}
                    />
                )}
                {canFinish && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="command"
                        disabled={busy}
                        onClick={() => void finish()}
                    >
                        <CheckCircle2 aria-hidden="true" />
                        Selesai periksa
                    </Button>
                )}
            </RecordActionBar>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="space-y-4 p-3 lg:p-4">
                    <FormErrorHeader
                        errors={errors}
                        errorActions={errorActions}
                        message={message}
                        operation="Rekam medis belum disimpan"
                    />
                    {conflictDetected && (
                        <Alert>
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                                <span>
                                    Perubahan pada panel lain sudah digabungkan
                                    otomatis. Muat data terbaru untuk melihat
                                    perubahan pada kolom yang bentrok.
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => void reloadLatestRecord()}
                                >
                                    Muat data terbaru
                                </Button>
                            </AlertDescription>
                        </Alert>
                    )}
                    {refusal && (
                        <Alert variant="destructive">
                            <AlertDescription>{refusal}</AlertDescription>
                        </Alert>
                    )}
                    {notice && (
                        <Alert>
                            <AlertDescription>{notice}</AlertDescription>
                        </Alert>
                    )}
                    {canManage && unplaced && usesRoom && (
                        <div className="w-56">
                            <Select
                                label="Ruangan saya"
                                className="w-full"
                                items={rooms.map((room) => ({
                                    value: room.id,
                                    label: room.name,
                                }))}
                                value={roomId ?? null}
                                onValueChange={pickRoom}
                                searchPlaceholder="Cari ruangan"
                                emptyMessage="Poli ini belum punya ruangan."
                            />
                        </div>
                    )}
                    <div
                        ref={splitContainerRef}
                        className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-0"
                    >
                        <div className="min-w-0 space-y-3 lg:w-[var(--exam-sidebar-w,336px)] lg:shrink-0">
                            <Card>
                                <CardHeader className="pb-3">
                                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                                        <span className="rounded-md bg-muted px-2 py-0.5 text-sm font-bold text-foreground tabular-nums">
                                            {entry.queue_code}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate font-semibold">
                                            {entry.patient_name}
                                        </span>
                                        <span className="text-xs">
                                            <DestinationStatusText
                                                status={entry.status}
                                            />
                                        </span>
                                    </CardTitle>
                                    <p className="text-xs text-muted-foreground">
                                        {[
                                            `NRM ${entry.patient_nrm}`,
                                            gender,
                                            ageText(entry),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </p>
                                </CardHeader>
                                <CardContent className="space-y-3 pt-0">
                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                        <Fact label="Tipe pasien">
                                            {entry.guarantor_name
                                                ? `${entry.patient_type_name} · ${entry.guarantor_name}`
                                                : entry.patient_type_name}
                                        </Fact>
                                        <Fact label="Poli">
                                            {entry.room_name
                                                ? `${entry.section_name} · ${entry.room_name}`
                                                : entry.section_name}
                                        </Fact>
                                        <Fact label="Nakes">
                                            {entry.practitioner_name}
                                        </Fact>
                                        <Fact label="Tanggal lahir">
                                            {entry.birth_date &&
                                                displayDate(entry.birth_date)}
                                        </Fact>
                                    </dl>
                                    <details className="group border-t pt-2">
                                        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground">
                                            <span>Detail kunjungan</span>
                                            <ChevronDown
                                                aria-hidden="true"
                                                className="size-3.5 transition-transform group-open:rotate-180"
                                            />
                                        </summary>
                                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                                            <Fact label="NoReg">
                                                {entry.registration_number}
                                            </Fact>
                                            <Fact label="NoBukti">
                                                {entry.examination_number}
                                            </Fact>
                                            <Fact label="Tanggal kunjungan">
                                                {displayDate(entry.date)}{' '}
                                                {timeText(entry.registered_at)}
                                            </Fact>
                                            <Fact label="Kunjungan">
                                                {entry.visit_kind === 'lama'
                                                    ? 'Lama'
                                                    : 'Baru'}
                                            </Fact>
                                            {entry.cluster_code && (
                                                <Fact label="Klaster / siklus hidup">
                                                    {`${entry.cluster_code} ${entry.cluster_name ?? ''} · ${entry.life_cycle_name ?? ''}`}
                                                </Fact>
                                            )}
                                            {entry.screening_category_name && (
                                                <Fact label="Skrining">
                                                    {
                                                        entry.screening_category_name
                                                    }
                                                </Fact>
                                            )}
                                            {entry.referrer_section_name && (
                                                <Fact label="Rujukan dari">
                                                    {
                                                        entry.referrer_section_name
                                                    }
                                                </Fact>
                                            )}
                                        </dl>
                                    </details>
                                </CardContent>
                            </Card>
                            {shown.data.discharge && (
                                <DischargePanel
                                    destinationId={entry.id}
                                    visitDate={entry.date}
                                    startedAt={entry.started_at}
                                    finishedAt={entry.finished_at}
                                    discharge={
                                        draft.discharge ?? shown.data.discharge
                                    }
                                    setDischarge={(discharge) =>
                                        setDraft((current) => ({
                                            ...current,
                                            discharge,
                                        }))
                                    }
                                    metadata={recordMetadata}
                                    errors={errors}
                                    disabled={!editable || busy}
                                    onRefer={editable ? refer : null}
                                />
                            )}
                            {shown.context.panels.includes('cppt') && (
                                <CpptPanel destinationId={entry.id} />
                            )}
                        </div>
                        <div
                            role="separator"
                            tabIndex={0}
                            aria-orientation="vertical"
                            aria-label="Ubah lebar panel kiri"
                            aria-valuemin={MIN_SIDEBAR_WIDTH}
                            aria-valuemax={MAX_SIDEBAR_WIDTH}
                            aria-valuenow={sidebarWidth}
                            title="Geser untuk mengubah lebar panel, klik ganda untuk reset"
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
                        <div className="min-w-0 flex-1 space-y-4">
                            <fieldset
                                disabled={!editable || busy}
                                className="min-w-0 rounded-lg border bg-card disabled:opacity-90"
                            >
                                <MedicalRecordPanels
                                    draft={draft}
                                    setDraft={setDraft}
                                    metadata={recordMetadata}
                                    context={shown.context}
                                    errors={errors}
                                    disabled={!editable || busy}
                                />
                                <DiagnosisPanels
                                    destinationId={entry.id}
                                    draft={draft}
                                    setDraft={setDraft}
                                    metadata={recordMetadata}
                                    errors={errors}
                                    disabled={!editable || busy}
                                />
                                <OrderPanels
                                    draft={draft}
                                    setDraft={setDraft}
                                    metadata={recordMetadata}
                                    destinationId={entry.id}
                                    sectionId={entry.section_id}
                                    errors={errors}
                                    disabled={!editable || busy}
                                    onSend={() => void send()}
                                />
                            </fieldset>
                            {editable && (
                                <Button
                                    type="button"
                                    size="lg"
                                    className="w-full"
                                    data-action="save"
                                    disabled={busy}
                                    onClick={() => void save()}
                                >
                                    <Save aria-hidden="true" />
                                    {busy
                                        ? 'Menyimpan…'
                                        : finished
                                          ? 'Update'
                                          : 'Simpan'}
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export const page = definePage({
    path: '/healthcare/examination/medical-record/$token',
    layout: 'app',
    title: 'Rekam Medis',
    component: ExaminationPage,
});
