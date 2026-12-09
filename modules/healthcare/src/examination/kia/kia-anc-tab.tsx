import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { useI18n, useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { useMemo } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
    AncLabSection,
    AncManagementSection,
    AncPeSection,
} from './kia-anc-sections.tsx';
import type { AncDraft } from './kia-visit-drafts.ts';
import {
    dtCol,
    kiaF,
    KiaFieldGrid,
    KiaSections,
    KiaSwitchRow,
    txtCol,
    type KiaGridCtx,
} from './kia-form-fields.tsx';
import {
    fmtShortDate,
    getKiaSharedOptions,
    opt,
    pInt,
    pNum,
    type KiaShowData,
} from './kia-helpers.ts';
import {
    computeGestationalAge,
    computePreeclampsiaScreening,
} from './kia.kspr.ts';
import { kunjunganKChoices, type KiaAnc } from './kia.schema.ts';

const peConclusionLabel = (
    c: ReturnType<typeof computePreeclampsiaScreening>,
    t: TranslateFn,
): string =>
    ({
        Normal: t('Normal'),
        'Risiko Sedang': t('Risiko Sedang'),
        'Risiko Tinggi': t('Risiko Tinggi'),
    })[c];

export function AncTabContent({
    data,
    editable,
    draft,
    setDraft,
    activeHpht,
    prePregnancyWeightKg,
    errors,
    portalContainer,
    onSyncLab,
}: {
    data: KiaShowData;
    editable: boolean;
    draft: AncDraft;
    setDraft: (updater: (prev: AncDraft) => AncDraft) => void;
    activeHpht: string;
    prePregnancyWeightKg: number | null;
    errors: Record<string, string[]>;
    portalContainer: RefObject<HTMLDivElement | null>;
    onSyncLab: () => void;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const shared = getKiaSharedOptions(t);
    const f = kiaF<AncDraft>();
    const ctx: KiaGridCtx<AncDraft> = {
        draft,
        setDraft,
        editable,
        errors,
        portalContainer,
        practitioners: data.practitioners,
    };

    const ancDateIso =
        draft.tanggal_anc.slice(0, 10) || data.visit.date.slice(0, 10);
    const gestAge = useMemo(
        () =>
            activeHpht ? computeGestationalAge(activeHpht, ancDateIso) : null,
        [activeHpht, ancDateIso],
    );
    const wKg = pNum(draft.berat_badan);
    const hCm = pNum(draft.tinggi_badan);
    const currentBmi = useMemo(
        () =>
            wKg && hCm && wKg > 0 && hCm > 0
                ? Math.round((wKg / (hCm / 100) ** 2) * 100) / 100
                : null,
        [wKg, hCm],
    );
    const weightGain = useMemo(
        () =>
            wKg !== null && prePregnancyWeightKg !== null
                ? Math.round((wKg - prePregnancyWeightKg) * 100) / 100
                : null,
        [wKg, prePregnancyWeightKg],
    );
    const lilaVal = pNum(draft.lila);
    const isKek = lilaVal !== null && lilaVal < 23.5;
    const sistole = pInt(draft.sistole);
    const diastole = pInt(draft.diastole);
    const mapValue =
        sistole !== null && diastole !== null
            ? Math.round(((sistole + 2 * diastole) / 3) * 100) / 100
            : null;
    const hbVal = pNum(draft.lab_hb);
    const isAnemia = hbVal !== null && hbVal < 11.0;
    const peConclusion = useMemo(
        () =>
            computePreeclampsiaScreening(
                draft.pe_risiko_sedang,
                draft.pe_risiko_tinggi,
            ),
        [draft.pe_risiko_sedang, draft.pe_risiko_tinggi],
    );

    const patellaOpts = [
        shared.empty,
        opt('Normal (+)', t('Normal (+)')),
        opt('Menurun', t('Menurun')),
        opt('Meningkat', t('Meningkat')),
        opt('Negatif (-)', t('Negatif (-)')),
    ];
    const presOpts = [
        shared.empty,
        opt('Kepala', t('Kepala')),
        opt('Sungsang', t('Sungsang')),
        opt('Lintang', t('Lintang')),
        opt('Belum Teraba', t('Belum teraba')),
    ];

    const headerFields = [
        f.dt('tanggal_anc', t('Tanggal & waktu ANC')),
        f.nakes('pemeriksa_nakes_id', t('Pemeriksa (Nakes)')),
        f.text('status_obstetri_ringkas', t('Status obstetri ringkas')),
        f.text('keluhan_utama', t('Keluhan utama')),
    ];
    const physicalFields = [
        f.num('berat_badan', t('Berat badan (kg)'), { step: '0.1' }),
        f.num('tinggi_badan', t('Tinggi badan (cm)'), { step: '0.1' }),
        f.num('lila', t('LILA (cm)'), { step: '0.1' }),
        f.num('sistole', t('Sistole (mmHg)')),
        f.num('diastole', t('Diastole (mmHg)')),
        f.num('nadi', t('Nadi (x/mnt)')),
        f.num('nafas', t('Pernafasan (x/mnt)')),
        f.num('suhu', t('Suhu (°C)'), { step: '0.1' }),
        f.num('tfu_cm', t('TFU (cm)'), { step: '0.1' }),
        f.opt('refleks_patella', t('Refleks patella'), patellaOpts),
        f.num('jumlah_janin', t('Jumlah janin'), { min: 1 }),
        f.num('djj', t('DJJ (dpm)')),
        f.opt('presentasi_janin', t('Presentasi janin'), presOpts),
        f.text('letak_janin', t('Letak janin')),
        f.num('tbj_gram', t('Taksiran berat janin (gram)')),
    ];
    const usgFields = [
        f.date('usg_tanggal', t('Tanggal USG')),
        f.date('usg_hpl', t('HPL berdasarkan USG')),
        f.num('usg_gs_mm', t('GS (mm)'), { step: '0.1' }),
        f.num('usg_crl_mm', t('CRL (mm)'), { step: '0.1' }),
        f.num('usg_bpd_mm', t('BPD (mm)'), { step: '0.1' }),
        f.num('usg_hc_mm', t('HC (mm)'), { step: '0.1' }),
        f.num('usg_ac_mm', t('AC (mm)'), { step: '0.1' }),
        f.num('usg_fl_mm', t('FL (mm)'), { step: '0.1' }),
        f.num('usg_sdp_mm', t('SDP / AFI (mm)'), { step: '0.1' }),
        f.num('usg_tbj_gram', t('TBJ USG (gram)')),
        f.num('usg_usia_gestasi_minggu', t('Usia gestasi USG (minggu)')),
        f.text('usg_plasenta', t('Letak plasenta')),
        f.area('usg_kesimpulan', t('Kesimpulan USG')),
    ];

    const ancHistoryColumns: DataTableColumn<KiaAnc>[] = [
        txtCol('date', t('Tanggal'), 115, (r) =>
            fmtShortDate(r.tanggal_anc, formatRegion),
        ),
        dtCol('k', t('K'), 55, (r) => (
            <Badge variant="outline">{r.kunjungan_k}</Badge>
        )),
        txtCol('uk', t('UK'), 85, (r) =>
            r.usia_kehamilan_minggu !== null
                ? `${r.usia_kehamilan_minggu}m ${r.usia_kehamilan_hari ?? 0}h`
                : null,
        ),
        txtCol('bb', t('BB'), 70, (r) => r.berat_badan),
        txtCol('td', t('TD'), 90, (r) =>
            r.sistole !== null && r.diastole !== null
                ? `${r.sistole}/${r.diastole}`
                : null,
        ),
        txtCol('lila', t('LILA'), 70, (r) => r.lila),
        txtCol('tfu', t('TFU'), 70, (r) => r.tfu_cm),
        txtCol('djj', t('DJJ'), 70, (r) => r.djj),
        txtCol('hb', t('Hb'), 70, (r) => r.lab_hb),
        txtCol('pe', t('Risiko PE'), 110, (r) => r.pe_kesimpulan),
        txtCol('pulang', t('Pulang'), 120, (r) => r.keadaan_pulang),
    ];

    const fisikBody = (
        <div className="space-y-3">
            <KiaFieldGrid fields={physicalFields} ctx={ctx} />
            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                <span>
                    {t('IMT saat ini:')}{' '}
                    <strong>
                        {currentBmi !== null ? `${currentBmi} kg/m²` : '—'}
                    </strong>
                </span>
                <span>
                    {t('Delta BB vs Pra-Hamil:')}{' '}
                    <strong>
                        {weightGain !== null
                            ? `${weightGain > 0 ? '+' : ''}${weightGain} kg`
                            : '—'}
                    </strong>
                </span>
                <span>
                    {t('MAP:')}{' '}
                    <strong>
                        {mapValue !== null ? `${mapValue} mmHg` : '—'}
                    </strong>
                </span>
                {lilaVal !== null && (
                    <Badge variant={isKek ? 'destructive' : 'secondary'}>
                        {isKek
                            ? t('KEK (LILA < 23.5 cm)')
                            : t('Status Gizi Normal')}
                    </Badge>
                )}
            </div>
            <KiaSwitchRow
                switches={[
                    {
                        id: 'anc-konjungtiva',
                        name: 'konjungtiva_anemis',
                        label: t('Konjungtiva anemis'),
                    },
                    {
                        id: 'anc-edema',
                        name: 'edema_tungkai',
                        label: t('Edema tungkai'),
                    },
                ]}
                ctx={ctx}
            />
        </div>
    );

    return (
        <div className="space-y-4">
            {!data.active_episode && (
                <Alert variant="destructive">
                    <AlertDescription>
                        {t(
                            'Belum ada episode kehamilan aktif. Simpan Data Dasar & KSPR terlebih dahulu sebelum menyimpan kunjungan ANC.',
                        )}
                    </AlertDescription>
                </Alert>
            )}
            <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label={t('Kunjungan K')}
                    >
                        {kunjunganKChoices.map((k) => (
                            <Button
                                key={k}
                                type="button"
                                size="xs"
                                variant={
                                    draft.kunjungan_k === k
                                        ? 'default'
                                        : 'outline'
                                }
                                disabled={!editable}
                                onClick={() =>
                                    setDraft((p) => ({ ...p, kunjungan_k: k }))
                                }
                            >
                                {k}
                            </Button>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="secondary">
                            {gestAge
                                ? t('UK {weeks} mg {days} hr', {
                                      weeks: gestAge.weeks,
                                      days: gestAge.days,
                                  })
                                : t('UK belum dihitung')}
                        </Badge>
                        {gestAge && (
                            <Badge variant="outline">
                                {t('Trimester {tri}', {
                                    tri: gestAge.trimester,
                                })}
                            </Badge>
                        )}
                    </div>
                </div>
                <KiaFieldGrid fields={headerFields} ctx={ctx} />
            </div>
            <KiaSections
                defaultOpen={[
                    'anc-fisik',
                    'anc-lab',
                    'anc-pe',
                    'anc-tatalaksana',
                    'anc-history',
                ]}
                items={[
                    {
                        id: 'anc-fisik',
                        title: t('10T Fisik, LILA & Janin'),
                        summary:
                            sistole && diastole
                                ? `${sistole}/${diastole} mmHg`
                                : undefined,
                        body: fisikBody,
                    },
                    {
                        id: 'anc-lab',
                        title: t('Laboratorium ANC (Auto-Sync Layanan Lab)'),
                        summary:
                            data.synced_lab.lab_items.length > 0
                                ? t('{count} hasil lab', {
                                      count: data.synced_lab.lab_items.length,
                                  })
                                : undefined,
                        body: (
                            <AncLabSection
                                data={data}
                                draft={draft}
                                hbVal={hbVal}
                                isAnemia={isAnemia}
                                ctx={ctx}
                                onSyncLab={onSyncLab}
                            />
                        ),
                    },
                    {
                        id: 'anc-usg',
                        title: t('USG Kebidanan (K1 / K5)'),
                        summary: draft.usg_dilakukan
                            ? t('Dilakukan')
                            : t('Tidak'),
                        body: (
                            <div className="space-y-3">
                                <KiaSwitchRow
                                    switches={[
                                        {
                                            id: 'anc-usg-done',
                                            name: 'usg_dilakukan',
                                            label: t(
                                                'Pemeriksaan USG dilakukan',
                                            ),
                                        },
                                    ]}
                                    ctx={ctx}
                                />
                                {draft.usg_dilakukan && (
                                    <KiaFieldGrid
                                        fields={usgFields}
                                        ctx={ctx}
                                    />
                                )}
                            </div>
                        ),
                    },
                    {
                        id: 'anc-pe',
                        title: t('Skrining Pre-Eklampsia (Buku Pink)'),
                        summary: peConclusionLabel(peConclusion, t),
                        body: (
                            <AncPeSection
                                draft={draft}
                                peConclusion={peConclusion}
                                ctx={ctx}
                            />
                        ),
                    },
                    {
                        id: 'anc-tatalaksana',
                        title: t(
                            'Tatalaksana 10T, Konseling, Rujukan & Informed Consent',
                        ),
                        body: <AncManagementSection draft={draft} ctx={ctx} />,
                    },
                    {
                        id: 'anc-history',
                        title: t(
                            'Riwayat Kunjungan ANC Episode Ini ({count})',
                            { count: data.anc_history.length },
                        ),
                        body: (
                            <DataTable
                                data={data.anc_history}
                                columns={ancHistoryColumns}
                                getRowKey={(r) => r.id}
                                getRowLabel={(r) =>
                                    `${r.kunjungan_k} · ${r.tanggal_anc.slice(0, 10)}`
                                }
                                scrollMode="inline"
                                emptyMessage={t(
                                    'Belum ada riwayat kunjungan ANC pada episode ini.',
                                )}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
}
