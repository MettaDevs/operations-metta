import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AncDraft } from './kia-visit-drafts.ts';
import {
    ChipToggleGroup,
    FactorChecklist,
    kiaF,
    KiaFieldGrid,
    KiaSwitchRow,
    txtCol,
    type KiaGridCtx,
} from './kia-form-fields.tsx';
import {
    counselingTopics,
    getKiaSharedOptions,
    opt,
    toggleArrayValue,
    type KiaShowData,
} from './kia-helpers.ts';
import {
    peHighFactors,
    peModerateFactors,
    type computePreeclampsiaScreening,
} from './kia.kspr.ts';
import type { KiaAncLabItem } from './kia.schema.ts';

const labInterpLabel = (
    i: NonNullable<KiaAncLabItem['interpretation']>,
    t: TranslateFn,
): string =>
    ({
        normal: t('Normal'),
        tidak_normal: t('Tidak Normal'),
        kritis: t('Kritis'),
    })[i];

export function AncLabSection({
    data,
    draft,
    hbVal,
    isAnemia,
    ctx,
    onSyncLab,
}: {
    data: KiaShowData;
    draft: AncDraft;
    hbVal: number | null;
    isAnemia: boolean;
    ctx: KiaGridCtx<AncDraft>;
    onSyncLab: () => void;
}): ReactNode {
    const t = useT();
    const shared = getKiaSharedOptions(t);
    const f = kiaF<AncDraft>();
    const protOpts = [
        shared.empty,
        opt('Negatif', t('Negatif')),
        opt('+1', '+1'),
        opt('+2', '+2'),
        opt('+3', '+3'),
        opt('+4', '+4'),
    ];
    const qualOpts = [
        shared.empty,
        opt('Non-Reaktif', t('Non-Reaktif')),
        opt('Reaktif', t('Reaktif')),
        opt('Negatif', t('Negatif')),
        opt('Positif (+1)', t('Positif (+1)')),
        opt('Positif (+2)', t('Positif (+2)')),
        opt('Positif (+3)', t('Positif (+3)')),
    ];
    const labFields = [
        f.num('lab_hb', t('Hemoglobin / Hb (g/dL)'), { step: '0.1' }),
        f.opt('lab_proteinuria', t('Proteinuria'), protOpts, true),
        f.opt(
            'lab_golongan_darah',
            t('Golongan darah (Lab)'),
            shared.bloodGroup,
            true,
        ),
        f.opt('lab_rhesus', t('Rhesus (Lab)'), shared.rhesus, true),
        f.num('lab_glukosa_sewaktu', t('Glukosa sewaktu (mg/dL)')),
        f.num('lab_glukosa_puasa', t('Glukosa puasa (mg/dL)')),
        f.num('lab_glukosa_2jpp', t('Glukosa 2 jam PP (mg/dL)')),
        f.opt('lab_hiv', t('HIV'), qualOpts, true),
        f.opt('lab_sifilis', t('Sifilis'), qualOpts, true),
        f.opt('lab_hbsag', t('HBsAg'), qualOpts, true),
        f.opt('lab_tb', t('TB / BTA'), qualOpts, true),
        f.opt('lab_malaria', t('Malaria'), qualOpts, true),
    ];
    const labColumns: DataTableColumn<KiaAncLabItem>[] = [
        txtCol('order', t('No. Order'), 120, (r) => r.order_number),
        txtCol('name', t('Parameter'), 200, (r) => r.name),
        txtCol('value', t('Hasil'), 120, (r) =>
            [r.value, r.unit].filter(Boolean).join(' '),
        ),
        txtCol('ref', t('Rujukan'), 140, (r) => r.reference_text),
        {
            id: 'interp',
            header: t('Interpretasi'),
            width: 110,
            cell: (r) =>
                r.interpretation ? (
                    <Badge
                        variant={
                            r.interpretation === 'normal'
                                ? 'secondary'
                                : 'destructive'
                        }
                    >
                        {labInterpLabel(r.interpretation, t)}
                    </Badge>
                ) : (
                    '—'
                ),
        },
    ];

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                    <span>
                        {t(
                            'Order lab terdeteksi pada siklus ini: {orders} order ({items} parameter)',
                            {
                                orders: data.lab_orders.length,
                                items: data.synced_lab.lab_items.length,
                            },
                        )}
                    </span>
                    {hbVal !== null && (
                        <Badge variant={isAnemia ? 'destructive' : 'secondary'}>
                            {isAnemia
                                ? t('Anemia (Hb < 11 g/dL)')
                                : t('Tidak Anemia')}
                        </Badge>
                    )}
                </div>
                {ctx.editable && (
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={onSyncLab}
                    >
                        <RefreshCw aria-hidden="true" />
                        {t('Tarik Hasil Lab Otomatis')}
                    </Button>
                )}
            </div>
            <KiaFieldGrid fields={labFields} ctx={ctx} />
            <DataTable
                data={draft.lab_items}
                columns={labColumns}
                getRowKey={(r) => r.result_id}
                getRowLabel={(r) => r.name}
                scrollMode="inline"
                emptyMessage={t(
                    'Belum ada parameter lab tersinkron dari order laboratorium.',
                )}
            />
        </div>
    );
}

export function AncPeSection({
    draft,
    peConclusion,
    ctx,
}: {
    draft: AncDraft;
    peConclusion: ReturnType<typeof computePreeclampsiaScreening>;
    ctx: KiaGridCtx<AncDraft>;
}): ReactNode {
    const t = useT();
    const peGroups: {
        key: 'pe_risiko_sedang' | 'pe_risiko_tinggi';
        prefix: string;
        title: string;
        cls: string;
        factors: readonly { id: string; label: string }[];
    }[] = [
        {
            key: 'pe_risiko_sedang',
            prefix: 'pe-mod',
            title: t('Faktor Risiko Sedang'),
            cls: 'text-muted-foreground',
            factors: peModerateFactors,
        },
        {
            key: 'pe_risiko_tinggi',
            prefix: 'pe-high',
            title: t('Faktor Risiko Tinggi'),
            cls: 'text-destructive',
            factors: peHighFactors,
        },
    ];

    return (
        <div className="space-y-4">
            <Alert
                variant={
                    peConclusion === 'Risiko Tinggi' ? 'destructive' : 'default'
                }
            >
                <AlertDescription className="flex items-center gap-2">
                    <AlertTriangle
                        aria-hidden="true"
                        className="size-4 shrink-0"
                    />
                    <span>
                        {peConclusion === 'Risiko Tinggi'
                            ? t(
                                  'Risiko Tinggi Pre-Eklampsia: perlu rujukan / konsultasi dokter & pertimbangan aspirin dosis rendah sesuai Buku Pink.',
                              )
                            : peConclusion === 'Risiko Sedang'
                              ? t(
                                    'Risiko Sedang Pre-Eklampsia: pantau tekanan darah, MAP, dan proteinuria lebih ketat.',
                                )
                              : t(
                                    'Skrining Pre-Eklampsia Normal: belum ditemukan faktor risiko sedang/tinggi.',
                                )}
                    </span>
                </AlertDescription>
            </Alert>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {peGroups.map((grp) => (
                    <div key={grp.key} className="space-y-2">
                        <p
                            className={`border-b pb-1 text-xs font-semibold ${grp.cls}`}
                        >
                            {grp.title}
                        </p>
                        <div className="space-y-1.5">
                            <FactorChecklist
                                prefix={grp.prefix}
                                factors={grp.factors}
                                selected={draft[grp.key]}
                                editable={ctx.editable}
                                onToggle={(id) =>
                                    ctx.setDraft((p) => ({
                                        ...p,
                                        [grp.key]: toggleArrayValue(
                                            p[grp.key],
                                            id,
                                        ),
                                    }))
                                }
                            />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function AncManagementSection({
    draft,
    ctx,
}: {
    draft: AncDraft;
    ctx: KiaGridCtx<AncDraft>;
}): ReactNode {
    const t = useT();
    const shared = getKiaSharedOptions(t);
    const f = kiaF<AncDraft>();
    const mgmtFields = [
        ...(draft.tablet_fe_diberikan
            ? [f.num('tablet_fe_jumlah', t('Jumlah tablet Fe'), { min: 0 })]
            : []),
        f.opt('status_imunisasi_tt', t('Status imunisasi TT'), shared.tt),
        f.text('keadaan_tiba', t('Keadaan saat tiba')),
        f.text('keadaan_pulang', t('Keadaan saat pulang')),
        f.date('tanggal_kontrol_berikutnya', t('Tanggal kontrol berikutnya')),
    ];

    return (
        <div className="space-y-4">
            <KiaSwitchRow
                switches={[
                    {
                        id: 'anc-fe-given',
                        name: 'tablet_fe_diberikan',
                        label: t('Tablet tambah darah (Fe) diberikan'),
                    },
                    {
                        id: 'anc-tt-today',
                        name: 'tt_diberikan_hari_ini',
                        label: t('Imunisasi TT diberikan hari ini'),
                    },
                    {
                        id: 'anc-consent',
                        name: 'informed_consent',
                        label: t('Informed consent telah dijelaskan'),
                    },
                ]}
                ctx={ctx}
            />
            <KiaFieldGrid fields={mgmtFields} ctx={ctx} />
            <ChipToggleGroup
                label={t('Tema konseling KIA')}
                options={[
                    opt(counselingTopics[0], t('Tanda bahaya kehamilan')),
                    opt(counselingTopics[1], t('Gizi seimbang & Tablet Fe')),
                    opt(counselingTopics[2], t('Persiapan persalinan (P4K)')),
                    opt(
                        counselingTopics[3],
                        t('Inisiasi Menyusu Dini (IMD) & ASI Eksklusif'),
                    ),
                    opt(counselingTopics[4], t('KB pasca persalinan')),
                    opt(counselingTopics[5], t('Perawatan bayi baru lahir')),
                    opt(counselingTopics[6], t('Tanda-tanda persalinan')),
                    opt(
                        counselingTopics[7],
                        t('Aktivitas fisik & senam hamil'),
                    ),
                ]}
                selected={draft.tema_konseling}
                editable={ctx.editable}
                onToggle={(val) =>
                    ctx.setDraft((p) => ({
                        ...p,
                        tema_konseling: toggleArrayValue(p.tema_konseling, val),
                    }))
                }
            />
            <KiaFieldGrid
                fields={[
                    f.area('materi_konseling', t('Materi konseling tambahan')),
                    f.area('tatalaksana', t('Tatalaksana / Terapi')),
                ]}
                ctx={ctx}
            />
            <KiaSwitchRow
                switches={[
                    {
                        id: 'anc-dirujuk',
                        name: 'dirujuk',
                        label: t('Pasien dirujuk ke fasilitas rujukan'),
                    },
                ]}
                ctx={ctx}
            />
            {draft.dirujuk && (
                <KiaFieldGrid
                    fields={[
                        f.text('tujuan_rujukan', t('Tujuan rujukan')),
                        f.text(
                            'transportasi_rujukan',
                            t('Transportasi rujukan'),
                        ),
                        f.area('alasan_rujukan', t('Alasan rujukan')),
                    ]}
                    ctx={ctx}
                />
            )}
            {draft.informed_consent && (
                <KiaFieldGrid
                    columns={1}
                    fields={[
                        f.text(
                            'catatan_consent',
                            t('Catatan informed consent'),
                        ),
                    ]}
                    ctx={ctx}
                />
            )}
        </div>
    );
}
