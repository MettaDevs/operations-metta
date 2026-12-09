import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    DataTableText,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { displayDate } from '@operations-metta/ui/date-picker';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import { useMemo } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { PncDraft } from './kia-visit-drafts.ts';
import {
    ChipToggleGroup,
    dtCol,
    kiaF,
    KiaFieldGrid,
    KiaSections,
    KiaSwitchRow,
    txtCol,
    type KiaGridCtx,
} from './kia-form-fields.tsx';
import {
    closeReasonLabel,
    d10,
    daysBetweenIsoDates,
    EMPTY_OPTION,
    episodeStatusLabel,
    fmtShortDate,
    opt,
    pInt,
    toggleArrayValue,
    type KiaShowData,
} from './kia-helpers.ts';
import { suggestKunjunganKf } from './kia.kspr.ts';
import {
    kunjunganKfChoices,
    type KiaEpisode,
    type KiaPnc,
} from './kia.schema.ts';

export function PncTabContent({
    data,
    editable,
    draft,
    setDraft,
    errors,
    portalContainer,
    onRequestCloseEpisode,
}: {
    data: KiaShowData;
    editable: boolean;
    draft: PncDraft;
    setDraft: (updater: (prev: PncDraft) => PncDraft) => void;
    errors: Record<string, string[]>;
    portalContainer: RefObject<HTMLDivElement | null>;
    onRequestCloseEpisode: () => void;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const f = kiaF<PncDraft>();
    const ctx: KiaGridCtx<PncDraft> = {
        draft,
        setDraft,
        editable,
        errors,
        portalContainer,
        practitioners: data.practitioners,
    };
    const pncDateIso =
        draft.tanggal_pnc.slice(0, 10) || data.visit.date.slice(0, 10);
    const computedDays = useMemo(() => {
        if (!draft.tanggal_bersalin) return null;
        const diff = daysBetweenIsoDates(draft.tanggal_bersalin, pncDateIso);
        return diff !== null && diff >= 0 ? diff : null;
    }, [draft.tanggal_bersalin, pncDateIso]);

    const kbMethodOptions = [
        opt(EMPTY_OPTION, t('Tidak diisi')),
        opt('IUD / AKDR', t('IUD / AKDR')),
        opt('Implan', t('Implan')),
        opt('Suntik 3 bulan', t('Suntik 3 bulan')),
        opt('Pil progestin (MAL)', t('Pil progestin (MAL)')),
        opt('Kondom', t('Kondom')),
        opt('MOW / Tubektomi', t('MOW / Tubektomi')),
    ];

    const headerFields = [
        f.dt('tanggal_pnc', t('Tanggal & waktu PNC'), (prev, next) => {
            const days = prev.tanggal_bersalin
                ? daysBetweenIsoDates(prev.tanggal_bersalin, next.slice(0, 10))
                : null;
            return {
                ...prev,
                tanggal_pnc: next,
                hari_ke:
                    days !== null && days >= 0 ? String(days) : prev.hari_ke,
                kunjungan_kf:
                    days !== null && days >= 0
                        ? suggestKunjunganKf(days)
                        : prev.kunjungan_kf,
            };
        }),
        f.date('tanggal_bersalin', t('Tanggal bersalin'), {
            onValueChange: (prev, next) => {
                const days = next
                    ? daysBetweenIsoDates(next, pncDateIso)
                    : null;
                return {
                    ...prev,
                    tanggal_bersalin: next,
                    hari_ke:
                        days !== null && days >= 0
                            ? String(days)
                            : prev.hari_ke,
                    kunjungan_kf:
                        days !== null && days >= 0
                            ? suggestKunjunganKf(days)
                            : prev.kunjungan_kf,
                };
            },
        }),
        f.num('hari_ke', t('Hari nifas ke-'), {
            min: 0,
            onValueChange: (prev, next) => {
                const val = pInt(next);
                return {
                    ...prev,
                    hari_ke: next,
                    kunjungan_kf:
                        val !== null && val >= 0
                            ? suggestKunjunganKf(val)
                            : prev.kunjungan_kf,
                };
            },
        }),
        f.nakes('pemeriksa_nakes_id', t('Pemeriksa (Nakes)')),
    ];
    const vitalFields = [
        f.num('berat_badan', t('Berat badan (kg)'), { step: '0.1' }),
        f.num('tinggi_badan', t('Tinggi badan (cm)'), { step: '0.1' }),
        f.num('lila', t('LILA (cm)'), { step: '0.1' }),
        f.num('sistole', t('Sistole (mmHg)')),
        f.num('diastole', t('Diastole (mmHg)')),
        f.num('nadi', t('Nadi (x/mnt)')),
        f.num('nafas', t('Pernafasan (x/mnt)')),
        f.num('suhu', t('Suhu (°C)'), { step: '0.1' }),
    ];
    const examFields = [
        f.text('keadaan_umum', t('Keadaan umum')),
        f.text('pendarahan_pervaginam', t('Perdarahan pervaginam')),
        f.text('tfu_nifas', t('TFU / Involusi uteri')),
        f.text('kontraksi_uteri', t('Kontraksi uteri')),
        f.text('warna_lokia', t('Warna lokia')),
        f.text('bau_lokia', t('Bau lokia')),
        f.text('kondisi_perineum', t('Kondisi perineum')),
        f.text('luka_operasi', t('Luka operasi (SC)')),
        f.text('payudara_asi', t('Pemeriksaan payudara')),
        f.text('produksi_asi', t('Produksi ASI')),
        f.text('bab', t('BAB')),
        f.text('bak', t('BAK')),
    ];
    const mgmtFields = [
        ...(draft.vitamin_a_diberikan
            ? [f.num('vitamin_a_dosis', t('Dosis Vitamin A (IU)'))]
            : []),
        ...(draft.tablet_fe_diberikan
            ? [f.num('tablet_fe_jumlah', t('Jumlah tablet Fe'))]
            : []),
        ...(draft.kb_pasca_salin
            ? [f.opt('metode_kb', t('Metode KB pasca salin'), kbMethodOptions)]
            : []),
        f.text('keadaan_pulang', t('Keadaan saat pulang')),
        f.date('tanggal_kontrol_berikutnya', t('Tanggal kontrol berikutnya')),
    ];

    const pncColumns: DataTableColumn<KiaPnc>[] = [
        txtCol('date', t('Tanggal'), 115, (r) =>
            fmtShortDate(r.tanggal_pnc, formatRegion),
        ),
        dtCol('kf', t('KF'), 60, (r) => (
            <Badge variant="outline">{r.kunjungan_kf}</Badge>
        )),
        txtCol('day', t('Hari ke-'), 80, (r) => r.hari_ke),
        txtCol('td', t('TD'), 90, (r) =>
            r.sistole !== null && r.diastole !== null
                ? `${r.sistole}/${r.diastole}`
                : null,
        ),
        txtCol('lokia', t('Lokia'), 110, (r) => r.warna_lokia),
        txtCol('asi', t('ASI'), 110, (r) => r.produksi_asi),
        txtCol('kb', t('KB Pasca Salin'), 120, (r) =>
            r.kb_pasca_salin ? (r.metode_kb ?? t('Ya')) : t('Tidak'),
        ),
        txtCol('pulang', t('Pulang'), 120, (r) => r.keadaan_pulang),
    ];

    const examBody = (
        <div className="space-y-4">
            <KiaFieldGrid fields={examFields} ctx={ctx} />
            <KiaSwitchRow
                switches={[
                    {
                        id: 'pnc-tanda-infeksi',
                        name: 'tanda_infeksi',
                        label: t('Ditemukan tanda infeksi nifas'),
                    },
                ]}
                ctx={ctx}
            />
            <ChipToggleGroup
                label={t('Komplikasi nifas')}
                options={[
                    opt('Perdarahan pasca salin', t('Perdarahan pasca salin')),
                    opt('Infeksi nifas / sepsis', t('Infeksi nifas / sepsis')),
                    opt(
                        'Hipertensi / pre-eklamsia nifas',
                        t('Hipertensi / pre-eklamsia nifas'),
                    ),
                    opt(
                        'Mastitis / bendungan ASI',
                        t('Mastitis / bendungan ASI'),
                    ),
                    opt('Depresi pasca salin', t('Depresi pasca salin')),
                ]}
                selected={draft.komplikasi_nifas}
                editable={editable}
                onToggle={(val) =>
                    setDraft((p) => ({
                        ...p,
                        komplikasi_nifas: toggleArrayValue(
                            p.komplikasi_nifas,
                            val,
                        ),
                    }))
                }
            />
        </div>
    );

    const mgmtBody = (
        <div className="space-y-4">
            <KiaSwitchRow
                switches={[
                    {
                        id: 'pnc-vit-a',
                        name: 'vitamin_a_diberikan',
                        label: t('Vitamin A nifas diberikan'),
                    },
                    {
                        id: 'pnc-fe',
                        name: 'tablet_fe_diberikan',
                        label: t('Tablet Fe diberikan'),
                    },
                    {
                        id: 'pnc-kb',
                        name: 'kb_pasca_salin',
                        label: t('KB pasca salin'),
                    },
                ]}
                ctx={ctx}
            />
            <KiaFieldGrid fields={mgmtFields} ctx={ctx} />
            <ChipToggleGroup
                label={t('Konseling nifas')}
                options={[
                    opt('Tanda bahaya ibu nifas', t('Tanda bahaya ibu nifas')),
                    opt(
                        'Tanda bahaya bayi baru lahir',
                        t('Tanda bahaya bayi baru lahir'),
                    ),
                    opt(
                        'ASI eksklusif & teknik menyusui',
                        t('ASI eksklusif & teknik menyusui'),
                    ),
                    opt(
                        'Gizi ibu nifas & Vitamin A',
                        t('Gizi ibu nifas & Vitamin A'),
                    ),
                    opt(
                        'Perawatan luka perineum / operasi',
                        t('Perawatan luka perineum / operasi'),
                    ),
                    opt('KB pasca persalinan', t('KB pasca persalinan')),
                ]}
                selected={draft.konseling}
                editable={editable}
                onToggle={(val) =>
                    setDraft((p) => ({
                        ...p,
                        konseling: toggleArrayValue(p.konseling, val),
                    }))
                }
            />
            <KiaFieldGrid
                fields={[
                    f.area('tatalaksana', t('Tatalaksana nifas')),
                    f.area('catatan', t('Catatan PNC')),
                ]}
                ctx={ctx}
            />
            <KiaSwitchRow
                switches={[
                    {
                        id: 'pnc-dirujuk',
                        name: 'dirujuk',
                        label: t('Ibu nifas dirujuk'),
                    },
                ]}
                ctx={ctx}
            />
            {draft.dirujuk && (
                <KiaFieldGrid
                    columns={1}
                    fields={[f.text('tujuan_rujukan', t('Tujuan rujukan'))]}
                    ctx={ctx}
                />
            )}
        </div>
    );

    return (
        <div className="space-y-4">
            {editable && data.active_episode && (
                <Alert>
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            {t(
                                'Episode kehamilan ke-{ke} masih berstatus Aktif. Tutup episode bila ibu sudah melahirkan / memasuki masa nifas.',
                                { ke: data.active_episode.kehamilan_ke },
                            )}
                        </span>
                        <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={onRequestCloseEpisode}
                        >
                            {t('Tutup Episode Kehamilan')}
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
            <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label={t('Kunjungan KF')}
                    >
                        {kunjunganKfChoices.map((kf) => (
                            <Button
                                key={kf}
                                type="button"
                                size="xs"
                                variant={
                                    draft.kunjungan_kf === kf
                                        ? 'default'
                                        : 'outline'
                                }
                                disabled={!editable}
                                onClick={() =>
                                    setDraft((p) => ({
                                        ...p,
                                        kunjungan_kf: kf,
                                    }))
                                }
                            >
                                {kf}
                            </Button>
                        ))}
                    </div>
                    {computedDays !== null && (
                        <Badge variant="secondary">
                            {t('Hari ke-{days} · Saran {kf}', {
                                days: computedDays,
                                kf: suggestKunjunganKf(computedDays),
                            })}
                        </Badge>
                    )}
                </div>
                <KiaFieldGrid fields={headerFields} ctx={ctx} />
            </div>
            <KiaSections
                defaultOpen={[
                    'pnc-vitals',
                    'pnc-exam',
                    'pnc-tatalaksana',
                    'pnc-history',
                ]}
                items={[
                    {
                        id: 'pnc-vitals',
                        title: t('Tanda Vital & Antropometri Nifas'),
                        body: <KiaFieldGrid fields={vitalFields} ctx={ctx} />,
                    },
                    {
                        id: 'pnc-exam',
                        title: t('Pemeriksaan Nifas, Lokia & Laktasi'),
                        body: examBody,
                    },
                    {
                        id: 'pnc-tatalaksana',
                        title: t('Vitamin A, KB Pasca Salin & Konseling Nifas'),
                        body: mgmtBody,
                    },
                    {
                        id: 'pnc-history',
                        title: t('Riwayat Kunjungan PNC ({count})', {
                            count: data.pnc_history.length,
                        }),
                        body: (
                            <DataTable
                                data={data.pnc_history}
                                columns={pncColumns}
                                getRowKey={(r) => r.id}
                                getRowLabel={(r) =>
                                    `${r.kunjungan_kf} · ${r.tanggal_pnc.slice(0, 10)}`
                                }
                                scrollMode="inline"
                                emptyMessage={t(
                                    'Belum ada riwayat kunjungan nifas / PNC.',
                                )}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
}

export function HistoryTabContent({
    episodes,
}: {
    episodes: readonly KiaEpisode[];
}): ReactNode {
    const t = useT();
    const columns: DataTableColumn<KiaEpisode>[] = [
        txtCol('ke', t('Kehamilan ke-'), 110, (r) =>
            t('Kehamilan ke-{ke}', { ke: r.kehamilan_ke }),
        ),
        dtCol('status', t('Status'), 90, (r) => (
            <Badge variant={r.status === 'aktif' ? 'default' : 'secondary'}>
                {episodeStatusLabel(r.status, t)}
            </Badge>
        )),
        txtCol('hpht', t('HPHT'), 110, (r) =>
            r.hpht ? displayDate(d10(r.hpht)) : null,
        ),
        txtCol('hpl', t('HPL'), 110, (r) =>
            r.hpl ? displayDate(d10(r.hpl)) : null,
        ),
        txtCol('start', t('Tgl Mulai'), 110, (r) =>
            displayDate(d10(r.tanggal_mulai)),
        ),
        txtCol('end', t('Tgl Selesai'), 110, (r) =>
            r.tanggal_selesai ? displayDate(d10(r.tanggal_selesai)) : null,
        ),
        txtCol('reason', t('Alasan Tutup'), 150, (r) =>
            r.alasan_tutup ? closeReasonLabel(r.alasan_tutup, t) : null,
        ),
        dtCol('kspr', t('KSPR'), 170, (r) => (
            <span className="inline-flex items-center gap-1.5 text-xs">
                <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: r.kspr_warna }}
                />
                <DataTableText>{`${r.kspr_skor} · ${r.kspr_kategori}`}</DataTableText>
            </span>
        )),
        txtCol('gpa', t('GPA'), 110, (r) =>
            r.gravida !== null || r.partus !== null || r.abortus !== null
                ? `G${r.gravida ?? 0} P${r.partus ?? 0} A${r.abortus ?? 0}`
                : null,
        ),
    ];

    return (
        <DataTable
            data={[...episodes]}
            columns={columns}
            getRowKey={(r) => r.id}
            getRowLabel={(r) => t('Kehamilan ke-{ke}', { ke: r.kehamilan_ke })}
            scrollMode="inline"
            emptyMessage={t(
                'Belum ada riwayat siklus kehamilan (EpisodeOfCare).',
            )}
        />
    );
}
