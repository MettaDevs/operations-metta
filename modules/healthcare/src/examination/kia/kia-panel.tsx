import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Button } from '@operations-metta/ui/button';
import { useT } from '@operations-metta/ui/i18n';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, XCircle } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    orpc,
} from '@core/platform/shell/index.ts';
import { AncTabContent } from './kia-anc-tab.tsx';
import {
    buildCloseDraft,
    buildEpisodeDraft,
    buildEpisodePayload,
    type CloseEpisodeDraft,
} from './kia-drafts.ts';
import {
    applySyncedLabToAncDraft,
    buildAncDraft,
    buildAncPayload,
    buildPncDraft,
    buildPncPayload,
} from './kia-visit-drafts.ts';
import { EpisodeTabContent } from './kia-episode-tab.tsx';
import {
    d10,
    pNum,
    pStr,
    useDraftPair,
    type KiaShowData,
    type KiaTab,
} from './kia-helpers.ts';
import {
    EpisodeCloseBar,
    EpisodeNewBar,
    KiaBanner,
} from './kia-panel-bars.tsx';
import { HistoryTabContent, PncTabContent } from './kia-pnc-history-tabs.tsx';
import {
    computeGestationalAge,
    computeHplNaegele,
    computeKspr,
} from './kia.kspr.ts';
import type { KiaEpisode } from './kia.schema.ts';

export { counselingTopics } from './kia-helpers.ts';

export function useVisitKiaSummary(destinationId: string): {
    activeEpisode: KiaEpisode | null;
    ancCount: number;
    pncCount: number;
} {
    const { data } = useQuery({
        ...orpc.healthcareKiaShow.queryOptions({
            input: { params: { id: destinationId } },
            select: (r) => r.body.data,
        }),
        enabled: Boolean(destinationId),
    });
    return {
        activeEpisode: data?.active_episode ?? null,
        ancCount: data?.anc_history.length ?? 0,
        pncCount: data?.pnc_history.length ?? 0,
    };
}

export function KiaPanel({
    destinationId,
    defaultPractitionerId,
    editable,
    open,
    onOpenChange,
}: {
    destinationId: string;
    defaultPractitionerId: string | null;
    editable: boolean;
    open: boolean;
    onOpenChange: (next: boolean) => void;
}): ReactNode {
    const t = useT();
    const { data, isLoading, error } = useQuery({
        ...orpc.healthcareKiaShow.queryOptions({
            input: { params: { id: destinationId } },
            select: (r) => r.body.data,
        }),
        enabled: open && Boolean(destinationId),
    });
    const dataKey = data
        ? `${destinationId}:${data.active_episode?.id ?? 'none'}:${data.active_episode?.version ?? 'x'}:${data.current_anc?.version ?? 'x'}:${data.current_pnc?.version ?? 'x'}:${data.episodes.length}`
        : 'empty';

    return (
        <PageDialog open={open} onOpenChange={onOpenChange}>
            <PageDialogContent title={t('KIA · Buku Pink & EpisodeOfCare')}>
                {isLoading && (
                    <PageDialogBody className="py-6">
                        <p className="text-center text-sm text-muted-foreground">
                            {t('Memuat data Buku Pink KIA…')}
                        </p>
                    </PageDialogBody>
                )}
                {error && (
                    <PageDialogBody className="py-4">
                        <p className="text-sm text-destructive">
                            {errorText(
                                error,
                                t('Data Buku Pink KIA belum dapat dimuat.'),
                                t,
                            )}
                        </p>
                    </PageDialogBody>
                )}
                {data && (
                    <KiaEditor
                        key={dataKey}
                        data={data}
                        destinationId={destinationId}
                        defaultPractitionerId={defaultPractitionerId}
                        editable={editable}
                    />
                )}
            </PageDialogContent>
        </PageDialog>
    );
}

function KiaEditor({
    data: initialData,
    destinationId,
    defaultPractitionerId,
    editable,
}: {
    data: KiaShowData;
    destinationId: string;
    defaultPractitionerId: string | null;
    editable: boolean;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();
    const portalContainer = useRef<HTMLDivElement>(null);
    const [data, setData] = useState<KiaShowData>(initialData);
    const [activeTab, setActiveTab] = useState<KiaTab>('episode');
    const [selectedEpId, setSelectedEpId] = useState<string | null>(
        () =>
            initialData.active_episode?.id ??
            initialData.episodes[0]?.id ??
            null,
    );
    const [creatingNew, setCreatingNew] = useState(false);

    const viewedEp = useMemo(
        () =>
            creatingNew
                ? null
                : ((selectedEpId
                      ? data.episodes.find((e) => e.id === selectedEpId)
                      : data.active_episode) ??
                  data.active_episode ??
                  data.episodes[0] ??
                  null),
        [creatingNew, data.active_episode, data.episodes, selectedEpId],
    );
    const editingEp =
        creatingNew ||
        data.episodes.length === 0 ||
        (viewedEp !== null && viewedEp.status === 'aktif');
    const initEp =
        initialData.active_episode ?? initialData.episodes[0] ?? null;

    const ep = useDraftPair(() =>
        buildEpisodeDraft(initialData, initEp, defaultPractitionerId),
    );
    const anc = useDraftPair(() =>
        buildAncDraft(initialData, defaultPractitionerId),
    );
    const pnc = useDraftPair(() =>
        buildPncDraft(initialData, defaultPractitionerId),
    );
    const [newCycleOpen, setNewCycleOpen] = useState(false);
    const [closeOpen, setCloseOpen] = useState(false);
    const [closeDraft, setCloseDraft] = useState<CloseEpisodeDraft>(() =>
        buildCloseDraft(initialData, initialData.active_episode),
    );
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);

    const dirty =
        editable && ((editingEp && ep.dirty) || anc.dirty || pnc.dirty);
    const ksprResult = useMemo(
        () => computeKspr(ep.draft.kspr_faktor),
        [ep.draft.kspr_faktor],
    );
    const activeKsprScore =
        data.active_episode && !editingEp
            ? data.active_episode.kspr_skor
            : data.active_episode ||
                ep.draft.kspr_faktor.length > 0 ||
                creatingNew ||
                data.episodes.length === 0
              ? ksprResult.score
              : null;

    const visitDateIso = d10(data.visit.date);
    const activeHpht =
        (editingEp ? ep.draft.hpht : d10(data.active_episode?.hpht)) ?? '';
    const liveHpl = useMemo(
        () =>
            (editingEp && ep.draft.hpl) ||
            (activeHpht ? computeHplNaegele(activeHpht) : null),
        [activeHpht, editingEp, ep.draft.hpl],
    );
    const liveGest = useMemo(
        () =>
            activeHpht ? computeGestationalAge(activeHpht, visitDateIso) : null,
        [activeHpht, visitDateIso],
    );

    const navTabs: { id: KiaTab; label: string }[] = [
        { id: 'episode', label: t('Data Dasar & KSPR') },
        { id: 'anc', label: t('Kunjungan ANC (K1–K6)') },
        { id: 'pnc', label: t('Kunjungan Nifas / PNC (KF1–KF4)') },
        { id: 'history', label: t('Riwayat Siklus & EpisodeOfCare') },
    ];
    usePageDialogRecord({
        recordTitle: `${data.patient.name} · ${data.patient.nrm}`,
        editing: editable,
        dirty,
        mainNavigation: (
            <>
                {navTabs.map((tab) => (
                    <Button
                        key={tab.id}
                        type="button"
                        variant="ghost"
                        size="command"
                        aria-current={activeTab === tab.id ? 'page' : undefined}
                        className={
                            activeTab === tab.id
                                ? 'rounded-none border-b-2 border-primary text-primary'
                                : 'rounded-none text-muted-foreground'
                        }
                        onClick={() => setActiveTab(tab.id)}
                    >
                        {tab.label}
                    </Button>
                ))}
            </>
        ),
    });

    const resetEpView = (nextData: KiaShowData, picked: KiaEpisode | null) => {
        setCreatingNew(false);
        setSelectedEpId(picked?.id ?? null);
        ep.reset(buildEpisodeDraft(nextData, picked, defaultPractitionerId));
    };

    const runSave = async (
        req: () => Promise<{ body: { data: KiaShowData } }>,
        sync: { ep?: boolean; anc?: boolean; pnc?: boolean },
        okMsg: string,
        errMsg: string,
        onDone?: () => void,
    ) => {
        if (!editable || busy) return;
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            const res = await req();
            await Promise.all([
                queryClient.invalidateQueries({
                    queryKey: orpc.healthcareKiaShow.queryKey({
                        input: { params: { id: destinationId } },
                    }),
                }),
                queryClient.invalidateQueries({
                    queryKey: orpc.healthcareExaminationSidebar.key(),
                }),
            ]);
            const next = res.body.data;
            setData(next);
            if (sync.ep)
                resetEpView(
                    next,
                    next.active_episode ?? next.episodes[0] ?? null,
                );
            if (sync.anc) anc.reset(buildAncDraft(next, defaultPractitionerId));
            if (sync.pnc) pnc.reset(buildPncDraft(next, defaultPractitionerId));
            setCloseDraft(buildCloseDraft(next, next.active_episode));
            onDone?.();
            toast.success(okMsg);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, errMsg, t));
        } finally {
            setBusy(false);
        }
    };

    const prepareNewCycle = () => {
        const maxKe = data.episodes.reduce(
            (m, e) => Math.max(m, e.kehamilan_ke),
            0,
        );
        setCreatingNew(true);
        ep.reset(
            buildEpisodeDraft(data, null, defaultPractitionerId, maxKe + 1),
        );
        setActiveTab('episode');
        setNewCycleOpen(true);
    };

    const saveEpisode = (asNew = false) => {
        const body = buildEpisodePayload(ep.draft);
        const fn = asNew
            ? api.healthcareKiaEpisodeNew
            : api.healthcareKiaEpisodeSave;
        return runSave(
            () => fn({ params: { id: destinationId }, body }),
            { ep: true, anc: !anc.dirty, pnc: !pnc.dirty },
            asNew
                ? t('Siklus kehamilan baru dimulai dan disimpan.')
                : t('Data dasar kehamilan & KSPR disimpan.'),
            t('Data dasar kehamilan belum tersimpan.'),
            () => setNewCycleOpen(false),
        );
    };

    const closeActiveEpisode = () => {
        const active = data.active_episode;
        if (!active) return Promise.resolve();
        const body = {
            alasan_tutup: closeDraft.alasan_tutup,
            tanggal_selesai: pStr(closeDraft.tanggal_selesai),
            tanggal_bersalin: pStr(closeDraft.tanggal_bersalin),
            catatan: pStr(closeDraft.catatan),
            version: active.version,
        };
        return runSave(
            () =>
                api.healthcareKiaEpisodeClose({
                    params: { id: destinationId },
                    body,
                }),
            { ep: true, anc: !anc.dirty, pnc: !pnc.dirty },
            t('Siklus kehamilan (EpisodeOfCare) ditutup.'),
            t('Siklus kehamilan belum dapat ditutup.'),
            () => setCloseOpen(false),
        );
    };

    const saveAnc = () =>
        runSave(
            () =>
                api.healthcareKiaAncSave({
                    params: { id: destinationId },
                    body: buildAncPayload(
                        anc.draft,
                        data,
                        activeHpht,
                        visitDateIso,
                    ),
                }),
            { anc: true },
            t('Kunjungan ANC disimpan.'),
            t('Kunjungan ANC belum tersimpan.'),
        );

    const savePnc = () =>
        runSave(
            () =>
                api.healthcareKiaPncSave({
                    params: { id: destinationId },
                    body: buildPncPayload(pnc.draft, visitDateIso),
                }),
            { pnc: true },
            t('Kunjungan nifas / PNC disimpan.'),
            t('Kunjungan nifas / PNC belum tersimpan.'),
        );

    const syncLabIntoAnc = () => {
        const count = data.synced_lab.lab_items.length;
        anc.setDraft((prev) => applySyncedLabToAncDraft(prev, data.synced_lab));
        if (count > 0)
            toast.success(
                t('{count} hasil parameter lab ditarik ke formulir ANC.', {
                    count,
                }),
            );
        else
            toast.info(
                t('Belum ada hasil lab pada kunjungan atau siklus ini.'),
            );
    };

    const handleFormSubmit = () => {
        if (activeTab === 'episode' && editingEp) void saveEpisode(creatingNew);
        else if (activeTab === 'anc') void saveAnc();
        else if (activeTab === 'pnc') void savePnc();
    };

    const primarySaveLabel =
        activeTab === 'episode'
            ? t('Simpan Data Dasar')
            : activeTab === 'anc'
              ? t('Simpan ANC')
              : t('Simpan PNC');
    const canPrimarySave =
        editable &&
        activeTab !== 'history' &&
        (activeTab !== 'episode' || editingEp);
    const sharedProps = { data, errors, portalContainer };

    return (
        <div ref={portalContainer} className="flex min-h-0 flex-1 flex-col">
            <form
                noValidate
                className="flex min-h-0 flex-1 flex-col"
                onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleFormSubmit();
                }}
            >
                <PageDialogToolbar>
                    {canPrimarySave && (
                        <Button
                            type="submit"
                            size="sm"
                            data-action="save"
                            disabled={busy}
                        >
                            <Save aria-hidden="true" />
                            {busy ? t('Menyimpan…') : primarySaveLabel}
                        </Button>
                    )}
                    {editable && !data.active_episode && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                                setCloseOpen(false);
                                if (newCycleOpen) setNewCycleOpen(false);
                                else prepareNewCycle();
                            }}
                        >
                            <Plus aria-hidden="true" />
                            {t('Mulai Kehamilan Baru')}
                        </Button>
                    )}
                    {editable && data.active_episode && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                                setNewCycleOpen(false);
                                setCloseOpen((v) => !v);
                            }}
                        >
                            <XCircle aria-hidden="true" />
                            {t('Tutup Episode')}
                        </Button>
                    )}
                </PageDialogToolbar>
                <FormErrorHeader
                    errors={errors}
                    message={message}
                    operation={t('Data KIA belum tersimpan')}
                />
                <PageDialogBody className="space-y-4 py-3">
                    {!editable && (
                        <Alert>
                            <AlertDescription>
                                {t(
                                    'Kunjungan belum dalam status Diperiksa. Klik Mulai periksa pada bar atas untuk mengisi atau mengubah data Buku Pink KIA.',
                                )}
                            </AlertDescription>
                        </Alert>
                    )}
                    <KiaBanner
                        data={data}
                        activeHpht={activeHpht}
                        liveHpl={liveHpl}
                        liveGestation={liveGest}
                        ksprScore={activeKsprScore}
                    />
                    {editable && newCycleOpen && !data.active_episode && (
                        <EpisodeNewBar
                            kehamilanKe={ep.draft.kehamilan_ke}
                            hpht={ep.draft.hpht}
                            busy={busy}
                            onConfirm={() => void saveEpisode(true)}
                            onCancel={() => {
                                setNewCycleOpen(false);
                                resetEpView(data, data.episodes[0] ?? null);
                            }}
                        />
                    )}
                    {editable && closeOpen && data.active_episode && (
                        <EpisodeCloseBar
                            episode={data.active_episode}
                            draft={closeDraft}
                            setDraft={setCloseDraft}
                            busy={busy}
                            portalContainer={portalContainer}
                            onConfirm={() => void closeActiveEpisode()}
                            onCancel={() => setCloseOpen(false)}
                        />
                    )}
                    {activeTab === 'episode' && (
                        <EpisodeTabContent
                            {...sharedProps}
                            viewedEpisode={viewedEp}
                            editingEpisode={editingEp}
                            creatingNewCycle={creatingNew}
                            editable={editable && editingEp}
                            draft={ep.draft}
                            setDraft={ep.setDraft}
                            ksprResult={ksprResult}
                            liveHpl={liveHpl}
                            liveGestation={liveGest}
                            onSelectEpisode={(id) => {
                                const picked = data.episodes.find(
                                    (item) => item.id === id,
                                );
                                if (picked) resetEpView(data, picked);
                            }}
                            onOpenClose={() => setCloseOpen(true)}
                            onOpenNew={prepareNewCycle}
                        />
                    )}
                    {activeTab === 'anc' && (
                        <AncTabContent
                            {...sharedProps}
                            editable={editable}
                            draft={anc.draft}
                            setDraft={anc.setDraft}
                            activeHpht={activeHpht}
                            prePregnancyWeightKg={pNum(
                                ep.draft.berat_sebelum_hamil,
                            )}
                            onSyncLab={syncLabIntoAnc}
                        />
                    )}
                    {activeTab === 'pnc' && (
                        <PncTabContent
                            {...sharedProps}
                            editable={editable}
                            draft={pnc.draft}
                            setDraft={pnc.setDraft}
                            onRequestCloseEpisode={() => setCloseOpen(true)}
                        />
                    )}
                    {activeTab === 'history' && (
                        <HistoryTabContent episodes={data.episodes} />
                    )}
                </PageDialogBody>
            </form>
        </div>
    );
}
