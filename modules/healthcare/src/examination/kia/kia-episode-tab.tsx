import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { displayDate } from '@operations-metta/ui/date-picker';
import { FormControl } from '@operations-metta/ui/form-control';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { useMemo } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
    InlineOptionLookup,
    type InlineOption,
} from '../../clinical/vaccine/inline-option-lookup.tsx';
import type { EpisodeDraft } from './kia-drafts.ts';
import {
    ChipToggleGroup,
    FactorChecklist,
    kiaF,
    KiaFieldGrid,
    KiaSections,
    KiaSwitchRow,
    type KiaGridCtx,
} from './kia-form-fields.tsx';
import {
    closeReasonLabel,
    d10,
    episodeStatusLabel,
    getKiaSharedOptions,
    ksprBadgeInfo,
    ksprCategoryLabel,
    opt,
    pNum,
    toggleArrayValue,
    type KiaShowData,
} from './kia-helpers.ts';
import {
    computeHplNaegele,
    computePrePregnancyBmi,
    ksprFactors,
    ksprInitialScore,
    type computeGestationalAge,
    type computeKspr,
} from './kia.kspr.ts';
import type { KiaEpisode } from './kia.schema.ts';

const bmiCategoryLabel = (
    c: NonNullable<ReturnType<typeof computePrePregnancyBmi>>['category'],
    t: TranslateFn,
): string =>
    ({
        Kurus: t('Kurus'),
        Normal: t('Normal'),
        Gemuk: t('Gemuk'),
        Obesitas: t('Obesitas'),
    })[c];

export function EpisodeTabContent({
    data,
    viewedEpisode,
    editingEpisode,
    creatingNewCycle,
    editable,
    draft,
    setDraft,
    ksprResult,
    liveHpl,
    liveGestation,
    errors,
    portalContainer,
    onSelectEpisode,
    onOpenClose,
    onOpenNew,
}: {
    data: KiaShowData;
    viewedEpisode: KiaEpisode | null;
    editingEpisode: boolean;
    creatingNewCycle: boolean;
    editable: boolean;
    draft: EpisodeDraft;
    setDraft: (updater: (prev: EpisodeDraft) => EpisodeDraft) => void;
    ksprResult: ReturnType<typeof computeKspr>;
    liveHpl: string | null;
    liveGestation: ReturnType<typeof computeGestationalAge>;
    errors: Record<string, string[]>;
    portalContainer: RefObject<HTMLDivElement | null>;
    onSelectEpisode: (episodeId: string) => void;
    onOpenClose: () => void;
    onOpenNew: () => void;
}): ReactNode {
    const t = useT();
    const shared = getKiaSharedOptions(t);
    const f = kiaF<EpisodeDraft>();
    const ctx: KiaGridCtx<EpisodeDraft> = {
        draft,
        setDraft,
        editable,
        errors,
        portalContainer,
        practitioners: data.practitioners,
    };

    const bmiW = pNum(draft.berat_sebelum_hamil);
    const bmiH = pNum(draft.tinggi_badan);
    const bmiResult = useMemo(
        () =>
            bmiW !== null && bmiH !== null
                ? computePrePregnancyBmi(bmiW, bmiH)
                : null,
        [bmiW, bmiH],
    );

    const episodeOptions: InlineOption[] = data.episodes.map((ep) => ({
        value: ep.id,
        code: `H${ep.kehamilan_ke}`,
        label: t('Kehamilan ke-{ke} ({status})', {
            ke: ep.kehamilan_ke,
            status: episodeStatusLabel(ep.status, t),
        }),
        detail: ep.hpht
            ? t('HPHT {hpht}', { hpht: displayDate(d10(ep.hpht)) })
            : displayDate(d10(ep.tanggal_mulai)),
    }));

    const identityFields = [
        f.num('kehamilan_ke', t('Kehamilan ke-'), { min: 1, max: 99 }),
        f.date('tanggal_mulai', t('Tanggal mulai episode')),
        f.date('hpht', t('HPHT'), {
            hint: t(
                'Hari Pertama Haid Terakhir; menghitung HPL (rumus Naegele) dan usia kehamilan otomatis.',
            ),
            onValueChange: (prev, next) => ({
                ...prev,
                hpht: next,
                hpl: next ? (computeHplNaegele(next) ?? '') : prev.hpl,
            }),
        }),
        f.date('hpl', t('HPL (Naegele)'), {
            valueOverride: draft.hpl || liveHpl || '',
        }),
        f.ro(
            '_uk',
            t('Usia kehamilan saat ini'),
            liveGestation
                ? t('{weeks} minggu {days} hari (Trimester {tri})', {
                      weeks: liveGestation.weeks,
                      days: liveGestation.days,
                      tri: liveGestation.trimester,
                  })
                : '—',
        ),
        f.nakes('dokter_id', t('Dokter penanggung jawab')),
        f.nakes('asisten_bidan_id', t('Bidan pendamping')),
        f.nakes('perawat_id', t('Perawat')),
        f.opt('buku_kia', t('Kepemilikan Buku KIA'), shared.bukuKia),
        f.date('tgl_terima_buku_kia', t('Tanggal terima Buku KIA')),
        f.opt('golongan_darah', t('Golongan darah'), shared.bloodGroup),
        f.opt('rhesus', t('Rhesus'), shared.rhesus),
    ];
    const gpaFields = [
        f.num('gravida', t('Gravida (G)'), { min: 0 }),
        f.num('partus', t('Partus (P)'), { min: 0 }),
        f.num('abortus', t('Abortus (A)'), { min: 0 }),
        f.num('anak_hidup', t('Anak hidup'), { min: 0 }),
        f.num('lahir_mati', t('Lahir mati'), { min: 0 }),
        f.num('lahir_kurang_bulan', t('Lahir kurang bulan'), { min: 0 }),
        f.num('jarak_kehamilan_bulan', t('Jarak kehamilan (bulan)'), {
            min: 0,
        }),
        f.date('tgl_persalinan_sebelumnya', t('Tanggal persalinan sebelumnya')),
        f.text('cara_persalinan_terakhir', t('Cara persalinan terakhir')),
        f.text('penolong_terakhir', t('Penolong persalinan terakhir')),
        f.opt(
            'status_tt_terakhir',
            t('Status imunisasi TT terakhir'),
            shared.tt,
        ),
        f.text('riwayat_kb_terakhir', t('Riwayat KB terakhir')),
    ];
    const p4kFields = [
        f.text('suami_nama', t('Nama suami')),
        f.text('suami_nik', t('NIK suami')),
        f.num('suami_umur', t('Umur suami (thn)'), { min: 10 }),
        f.text('suami_telp', t('No. telepon suami')),
        f.text('suami_pekerjaan', t('Pekerjaan suami')),
        f.text('rencana_penolong', t('Rencana penolong persalinan')),
        f.text('rencana_tempat_lahir', t('Rencana tempat persalinan')),
        f.text('rencana_pendamping', t('Rencana pendamping')),
        f.text('rencana_transportasi', t('Rencana transportasi')),
        f.text('rencana_pendonor', t('Calon pendonor darah')),
        f.opt(
            'gol_darah_pendonor',
            t('Golongan darah pendonor'),
            shared.bloodGroup,
        ),
        f.text('nama_kader', t('Nama kader pendamping')),
        f.text('posyandu', t('Posyandu')),
    ];
    const ksprGroups: { group: 'I' | 'II' | 'III'; title: string }[] = [
        {
            group: 'I',
            title: t('Kelompok I · Ada Potensi Gawat Obstetri (APGO)'),
        },
        { group: 'II', title: t('Kelompok II · Ada Gawat Obstetri (AGO)') },
        {
            group: 'III',
            title: t('Kelompok III · Ada Gawat Darurat Obstetri (AGDO)'),
        },
    ];
    const ksprInfo = ksprBadgeInfo(ksprResult.score, t);

    const bmiBody = (
        <div className="space-y-3">
            <KiaFieldGrid
                fields={[
                    f.num(
                        'berat_sebelum_hamil',
                        t('Berat sebelum hamil (kg)'),
                        { step: '0.1' },
                    ),
                    f.num('tinggi_badan', t('Tinggi badan (cm)'), {
                        step: '0.1',
                    }),
                ]}
                ctx={ctx}
            />
            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                <span>
                    {t('IMT Pra-Hamil:')}{' '}
                    <strong>
                        {bmiResult ? `${bmiResult.bmi} kg/m²` : '—'}
                    </strong>
                </span>
                <span>
                    {t('Kategori IMT:')}{' '}
                    <strong>
                        {bmiResult
                            ? bmiCategoryLabel(bmiResult.category, t)
                            : '—'}
                    </strong>
                </span>
                <span>
                    {t('Target Kenaikan BB Buku Pink:')}{' '}
                    <strong>
                        {bmiResult
                            ? t('{min}–{max} kg', {
                                  min: bmiResult.targetGainMinKg,
                                  max: bmiResult.targetGainMaxKg,
                              })
                            : '—'}
                    </strong>
                </span>
            </div>
        </div>
    );

    const p4kBody = (
        <div className="space-y-4">
            <KiaFieldGrid fields={p4kFields} ctx={ctx} />
            <KiaSwitchRow
                switches={[
                    {
                        id: 'kia-p4k-stiker',
                        name: 'p4k_stiker',
                        label: t('Stiker P4K terpasang'),
                    },
                    {
                        id: 'kia-kelas-ibu',
                        name: 'ikut_kelas_ibu',
                        label: t('Mengikuti kelas ibu hamil'),
                    },
                    {
                        id: 'kia-disabilitas',
                        name: 'disabilitas',
                        label: t('Ibu penyandang disabilitas'),
                    },
                ]}
                ctx={ctx}
            />
            {draft.disabilitas && (
                <KiaFieldGrid
                    columns={1}
                    fields={[
                        f.text(
                            'keterangan_disabilitas',
                            t('Keterangan disabilitas'),
                        ),
                    ]}
                    ctx={ctx}
                />
            )}
            <ChipToggleGroup
                label={t('Perilaku berisiko')}
                options={[
                    opt(
                        'Merokok / terpapar asap rokok',
                        t('Merokok / terpapar asap rokok'),
                    ),
                    opt('Konsumsi alkohol', t('Konsumsi alkohol')),
                    opt('NAPZA', t('NAPZA')),
                    opt(
                        'Jamu tanpa pengawasan medis',
                        t('Jamu tanpa pengawasan medis'),
                    ),
                    opt(
                        'Paparan pestisida / bahan kimia',
                        t('Paparan pestisida / bahan kimia'),
                    ),
                ]}
                selected={draft.perilaku_berisiko}
                editable={editable}
                onToggle={(val) =>
                    setDraft((p) => ({
                        ...p,
                        perilaku_berisiko: toggleArrayValue(
                            p.perilaku_berisiko,
                            val,
                        ),
                    }))
                }
            />
            <KiaFieldGrid
                fields={[
                    f.area(
                        'riwayat_komplikasi',
                        t('Riwayat komplikasi kehamilan'),
                    ),
                    f.area(
                        'riwayat_penyakit_kronis',
                        t('Riwayat penyakit kronis ibu'),
                    ),
                    f.area(
                        'riwayat_penyakit_keluarga',
                        t('Riwayat penyakit keluarga'),
                    ),
                    f.area('catatan', t('Catatan dasar KIA')),
                ]}
                ctx={ctx}
            />
        </div>
    );

    const ksprBody = (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                    <span>
                        {t('Skor dasar ibu hamil:')}{' '}
                        <strong>{ksprInitialScore}</strong>
                    </span>
                    <span>
                        {t('Total Skor KSPR:')}{' '}
                        <strong className="text-sm">{ksprResult.score}</strong>
                    </span>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 font-semibold">
                    <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: ksprInfo.color }}
                    />
                    {ksprInfo.label} ·{' '}
                    {ksprCategoryLabel(ksprResult.category, t)}
                </span>
            </div>
            <div className="space-y-4">
                {ksprGroups.map((group) => (
                    <div key={group.group} className="space-y-2">
                        <p className="border-b pb-1 text-xs font-semibold text-muted-foreground">
                            {group.title}
                        </p>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            <FactorChecklist
                                prefix="kspr"
                                factors={ksprFactors.filter(
                                    (x) => x.group === group.group,
                                )}
                                selected={draft.kspr_faktor}
                                editable={editable}
                                onToggle={(id) =>
                                    setDraft((p) => ({
                                        ...p,
                                        kspr_faktor: toggleArrayValue(
                                            p.kspr_faktor,
                                            id,
                                        ),
                                    }))
                                }
                                renderRight={(factor) => (
                                    <Badge
                                        variant={
                                            factor.score === 8
                                                ? 'destructive'
                                                : 'secondary'
                                        }
                                        className="shrink-0"
                                    >
                                        +{factor.score}
                                    </Badge>
                                )}
                            />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );

    return (
        <div className="space-y-4">
            {(data.episodes.length > 0 || creatingNewCycle) && (
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border bg-muted/20 p-3">
                    <div className="min-w-64 flex-1">
                        {data.episodes.length > 1 && !creatingNewCycle ? (
                            <FormControl>
                                <InlineOptionLookup
                                    label={t('Pilih siklus kehamilan')}
                                    items={episodeOptions}
                                    value={viewedEpisode?.id ?? null}
                                    onChange={onSelectEpisode}
                                    portalContainer={portalContainer}
                                />
                            </FormControl>
                        ) : (
                            <div className="space-y-0.5 text-xs">
                                <p className="font-semibold text-foreground">
                                    {creatingNewCycle
                                        ? t(
                                              'Draf Siklus Kehamilan Baru (ke-{ke})',
                                              { ke: draft.kehamilan_ke },
                                          )
                                        : viewedEpisode
                                          ? t(
                                                'Siklus Kehamilan ke-{ke} · {status}',
                                                {
                                                    ke: viewedEpisode.kehamilan_ke,
                                                    status: episodeStatusLabel(
                                                        viewedEpisode.status,
                                                        t,
                                                    ),
                                                },
                                            )
                                          : t('Siklus Kehamilan Baru')}
                                </p>
                                {viewedEpisode?.alasan_tutup && (
                                    <p className="text-muted-foreground">
                                        {t('Alasan tutup: {reason}', {
                                            reason: closeReasonLabel(
                                                viewedEpisode.alasan_tutup,
                                                t,
                                            ),
                                        })}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {data.active_episode ? (
                            <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={onOpenClose}
                            >
                                {t('Tutup Episode')}
                            </Button>
                        ) : (
                            !creatingNewCycle && (
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={onOpenNew}
                                >
                                    {t('Mulai Kehamilan Baru')}
                                </Button>
                            )
                        )}
                    </div>
                </div>
            )}
            {!editingEpisode && viewedEpisode && (
                <Alert>
                    <AlertDescription>
                        {t(
                            'Anda sedang melihat arsip siklus kehamilan ke-{ke} ({status}) dalam mode baca. Klik Mulai Kehamilan Baru untuk mencatat kehamilan aktif berikutnya.',
                            {
                                ke: viewedEpisode.kehamilan_ke,
                                status: episodeStatusLabel(
                                    viewedEpisode.status,
                                    t,
                                ),
                            },
                        )}
                    </AlertDescription>
                </Alert>
            )}
            <KiaSections
                defaultOpen={[
                    'identitas-kia',
                    'riwayat-gpa',
                    'antropometri-pra',
                    'p4k-suami',
                    'kspr',
                ]}
                items={[
                    {
                        id: 'identitas-kia',
                        title: t('Identitas Kehamilan, Nakes & Buku KIA'),
                        summary: draft.hpht
                            ? t('HPHT {hpht}', {
                                  hpht: displayDate(draft.hpht),
                              })
                            : undefined,
                        body: (
                            <KiaFieldGrid fields={identityFields} ctx={ctx} />
                        ),
                    },
                    {
                        id: 'riwayat-gpa',
                        title: t('Riwayat Obstetri (GPA)'),
                        summary:
                            draft.gravida || draft.partus || draft.abortus
                                ? `G${draft.gravida || '0'} P${draft.partus || '0'} A${draft.abortus || '0'}`
                                : undefined,
                        body: <KiaFieldGrid fields={gpaFields} ctx={ctx} />,
                    },
                    {
                        id: 'antropometri-pra',
                        title: t(
                            'Antropometri Pra-Hamil & Target BB Buku Pink',
                        ),
                        summary: bmiResult
                            ? t('IMT {bmi} ({cat})', {
                                  bmi: bmiResult.bmi,
                                  cat: bmiResult.category,
                              })
                            : undefined,
                        body: bmiBody,
                    },
                    {
                        id: 'p4k-suami',
                        title: t('P4K, Data Suami & Riwayat Penyakit'),
                        summary: draft.suami_nama || undefined,
                        body: p4kBody,
                    },
                    {
                        id: 'kspr',
                        title: t('Skor Poedji Rochjati (KSPR)'),
                        summary: ksprInfo.label,
                        body: ksprBody,
                    },
                ]}
            />
        </div>
    );
}
