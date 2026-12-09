import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { displayDate } from '@operations-metta/ui/date-picker';
import { useT } from '@operations-metta/ui/i18n';
import { CheckCircle2 } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import {
    InlineOptionLookup,
    type InlineOption,
} from '../../clinical/vaccine/inline-option-lookup.tsx';
import type { CloseEpisodeDraft } from './kia-drafts.ts';
import { kiaF, KiaFieldGrid } from './kia-form-fields.tsx';
import {
    closeReasonLabel,
    computePatientAgeYears,
    d10,
    ksprBadgeInfo,
    type KiaShowData,
} from './kia-helpers.ts';
import type { computeGestationalAge } from './kia.kspr.ts';
import {
    kiaEpisodeCloseReasons,
    type KiaEpisode,
    type KiaEpisodeCloseReason,
} from './kia.schema.ts';

export function KiaBanner({
    data,
    activeHpht,
    liveHpl,
    liveGestation,
    ksprScore,
}: {
    data: KiaShowData;
    activeHpht: string;
    liveHpl: string | null;
    liveGestation: ReturnType<typeof computeGestationalAge>;
    ksprScore: number | null;
}): ReactNode {
    const t = useT();
    const age = computePatientAgeYears(
        data.patient.birth_date,
        d10(data.visit.date),
    );
    const g = data.patient.gender;
    const genderLabel =
        g === 'F' || g === 'P'
            ? t('Perempuan')
            : g === 'M' || g === 'L'
              ? t('Laki-laki')
              : t('Jenis kelamin belum diisi');
    const blood =
        data.active_episode?.golongan_darah ?? data.patient.blood_type ?? null;
    const ksprInfo = ksprScore !== null ? ksprBadgeInfo(ksprScore, t) : null;

    return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">
                    {data.patient.name}
                </span>
                <Badge variant="outline">{genderLabel}</Badge>
                {age !== null && (
                    <Badge variant="outline">
                        {t('{years} thn', { years: age })}
                    </Badge>
                )}
                {blood && (
                    <Badge variant="outline">
                        {t('Gol. Darah: {blood}', { blood })}
                    </Badge>
                )}
                <Badge variant={data.active_episode ? 'default' : 'secondary'}>
                    {data.active_episode
                        ? t('Kehamilan ke-{ke} · Aktif', {
                              ke: data.active_episode.kehamilan_ke,
                          })
                        : t('Belum ada episode kehamilan aktif')}
                </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                <span>
                    {t('HPHT: {value}', {
                        value: activeHpht ? displayDate(activeHpht) : '—',
                    })}
                </span>
                <span>
                    {t('HPL: {value}', {
                        value: liveHpl ? displayDate(liveHpl) : '—',
                    })}
                </span>
                <span>
                    {t('UK: {value}', {
                        value: liveGestation
                            ? t('{weeks} mg {days} hr', {
                                  weeks: liveGestation.weeks,
                                  days: liveGestation.days,
                              })
                            : '—',
                    })}
                </span>
                {ksprInfo && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 font-medium text-foreground">
                        <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ksprInfo.color }}
                        />
                        {ksprInfo.label}
                    </span>
                )}
            </div>
        </div>
    );
}

export function EpisodeNewBar({
    kehamilanKe,
    hpht,
    busy,
    onConfirm,
    onCancel,
}: {
    kehamilanKe: string;
    hpht: string;
    busy: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}): ReactNode {
    const t = useT();
    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-2.5 text-xs">
            <div className="space-y-0.5">
                <p className="font-semibold text-foreground">
                    {t(
                        'Konfirmasi Mulai Siklus Kehamilan Baru (Kehamilan ke-{ke})',
                        { ke: kehamilanKe || '1' },
                    )}
                </p>
                <p className="text-muted-foreground">
                    {hpht
                        ? t(
                              'Isian Data Dasar & KSPR di bawah akan disimpan sebagai EpisodeOfCare kehamilan aktif baru (HPHT {hpht}).',
                              { hpht: displayDate(hpht) },
                          )
                        : t(
                              'Lengkapi isian Data Dasar & KSPR di bawah lalu klik konfirmasi untuk memulai EpisodeOfCare aktif baru.',
                          )}
                </p>
            </div>
            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={onConfirm}
                >
                    <CheckCircle2 aria-hidden="true" />
                    {busy ? t('Memproses…') : t('Konfirmasi Mulai Kehamilan')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={onCancel}
                >
                    {t('Batal')}
                </Button>
            </div>
        </div>
    );
}

export function EpisodeCloseBar({
    episode,
    draft,
    setDraft,
    busy,
    portalContainer,
    onConfirm,
    onCancel,
}: {
    episode: KiaEpisode;
    draft: CloseEpisodeDraft;
    setDraft: (updater: (prev: CloseEpisodeDraft) => CloseEpisodeDraft) => void;
    busy: boolean;
    portalContainer: RefObject<HTMLDivElement | null>;
    onConfirm: () => void;
    onCancel: () => void;
}): ReactNode {
    const t = useT();
    const f = kiaF<CloseEpisodeDraft>();
    const reasonOpts: InlineOption<KiaEpisodeCloseReason>[] =
        kiaEpisodeCloseReasons.map((r) => ({
            value: r,
            label: closeReasonLabel(r, t),
        }));
    const closeFields = [
        f.custom('alasan_tutup', () => (
            <InlineOptionLookup
                label={t('Alasan penutupan')}
                required
                items={reasonOpts}
                value={draft.alasan_tutup}
                onChange={(next) =>
                    setDraft((p) => ({ ...p, alasan_tutup: next }))
                }
                portalContainer={portalContainer}
            />
        )),
        f.date('tanggal_selesai', t('Tanggal selesai')),
        f.date('tanggal_bersalin', t('Tanggal bersalin')),
        f.text('catatan', t('Catatan penutupan')),
    ];

    return (
        <div className="space-y-3 rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p className="text-sm font-semibold text-foreground">
                        {t('Tutup Episode Kehamilan ke-{ke}', {
                            ke: episode.kehamilan_ke,
                        })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {t(
                            'Pilih alasan penutupan EpisodeOfCare. Siklus yang ditutup tidak lagi menerima ANC aktif.',
                        )}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={onConfirm}
                    >
                        {busy ? t('Menutup…') : t('Konfirmasi Tutup Episode')}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={onCancel}
                    >
                        {t('Batal')}
                    </Button>
                </div>
            </div>
            <KiaFieldGrid
                fields={closeFields}
                ctx={{
                    draft,
                    setDraft,
                    editable: true,
                    errors: {},
                    portalContainer,
                }}
            />
        </div>
    );
}
