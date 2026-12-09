import type { TranslateFn } from '@operations-metta/ui/i18n';
import { useMemo, useState } from 'react';
import type { ApiBody } from '@core/platform/shell/index.ts';
import type { InlineOption } from '../../clinical/vaccine/inline-option-lookup.tsx';
import type { computeKspr } from './kia.kspr.ts';
import type { KiaEpisode, KiaEpisodeCloseReason } from './kia.schema.ts';

export type KiaShowData = ApiBody<'healthcareKiaShow'>['data'];
export type KiaTab = 'episode' | 'anc' | 'pnc' | 'history';
export const EMPTY_OPTION = '__none__';

export const counselingTopics = [
    'Tanda bahaya kehamilan',
    'Gizi seimbang & Tablet Fe',
    'Persiapan persalinan (P4K)',
    'Inisiasi Menyusu Dini (IMD) & ASI Eksklusif',
    'KB pasca persalinan',
    'Perawatan bayi baru lahir',
    'Tanda-tanda persalinan',
    'Aktivitas fisik & senam hamil',
] as const;

export const opt = (value: string, label: string): InlineOption => ({
    value,
    label,
});

export function useDraftPair<T>(init: () => T) {
    const [draft, setDraft] = useState<T>(init);
    const [snapshot, setSnapshot] = useState<string>(() =>
        JSON.stringify(draft),
    );
    const dirty = useMemo(
        () => JSON.stringify(draft) !== snapshot,
        [draft, snapshot],
    );
    const reset = (next: T) => {
        setDraft(next);
        setSnapshot(JSON.stringify(next));
    };
    return { draft, setDraft, dirty, reset };
}

export const str = (v: string | null | undefined): string => v ?? '';
export const d10 = (v: string | null | undefined): string =>
    v?.slice(0, 10) ?? '';
export const numStr = (v: number | null | undefined): string =>
    v !== null && v !== undefined ? String(v) : '';
export const optVal = (v: string | null | undefined): string =>
    v && v.trim() !== '' ? v : EMPTY_OPTION;
export const fmtShortDate = (
    iso: string,
    region: 'id-ID' | 'en-US' | 'en-GB',
) =>
    new Date(iso).toLocaleDateString(region, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });

const fmtLocalDt = (d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const nowLocalDateTime = (): string => fmtLocalDt(new Date());
export const isoToLocalDateTime = (v: string | null | undefined): string => {
    if (!v) return '';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? v.slice(0, 16) : fmtLocalDt(d);
};
export const localDateTimeToIso = (v: string): string | null => {
    const t = v.trim();
    if (!t) return null;
    const d = new Date(t.length === 16 ? `${t}:00` : t);
    return Number.isNaN(d.getTime()) ? t : d.toISOString();
};
export const pNum = (raw: string): number | null => {
    const t = raw.trim().replace(',', '.');
    const n = t ? Number(t) : NaN;
    return Number.isFinite(n) ? n : null;
};
export const pInt = (raw: string): number | null => {
    const t = raw.trim();
    const n = t ? Number(t) : NaN;
    return Number.isInteger(n) ? n : null;
};
export const pStr = (raw: string): string | null => {
    const t = raw.trim();
    return !t || t === EMPTY_OPTION ? null : t;
};

export function parseDraftToSchema<T>(
    draft: Record<string, unknown>,
    spec: {
        str: readonly string[];
        num: readonly string[];
        int: readonly string[];
    },
    overrides: Record<string, unknown>,
    schema: { parse: (raw: unknown) => T },
): T {
    const out: Record<string, unknown> = { ...draft };
    for (const k of spec.str) {
        out[k] = typeof draft[k] === 'string' ? pStr(draft[k]) : draft[k];
    }
    for (const k of spec.num) {
        out[k] = typeof draft[k] === 'string' ? pNum(draft[k]) : draft[k];
    }
    for (const k of spec.int) {
        out[k] = typeof draft[k] === 'string' ? pInt(draft[k]) : draft[k];
    }
    return schema.parse(Object.assign(out, overrides));
}

export function daysBetweenIsoDates(
    fromIso: string,
    toIso: string,
): number | null {
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(fromIso) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(toIso)
    ) {
        return null;
    }
    const f = Date.parse(`${fromIso}T00:00:00Z`);
    const t = Date.parse(`${toIso}T00:00:00Z`);
    return Number.isNaN(f) || Number.isNaN(t)
        ? null
        : Math.floor((t - f) / 86_400_000);
}

export function computePatientAgeYears(
    birthDateIso: string | null,
    refIso: string,
): number | null {
    if (!birthDateIso) return null;
    const b = new Date(`${birthDateIso.slice(0, 10)}T00:00:00Z`);
    const r = new Date(`${refIso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(b.getTime()) || Number.isNaN(r.getTime())) return null;
    let y = r.getUTCFullYear() - b.getUTCFullYear();
    const m = r.getUTCMonth() - b.getUTCMonth();
    if (m < 0 || (m === 0 && r.getUTCDate() < b.getUTCDate())) y -= 1;
    return y >= 0 ? y : null;
}

export const toggleArrayValue = (
    list: readonly string[],
    item: string,
): string[] =>
    list.includes(item) ? list.filter((e) => e !== item) : [...list, item];

export function normalizeSyncedRhesus(
    v: string | null | undefined,
): string | null {
    if (!v) return null;
    const l = v.trim().toLowerCase();
    return l === 'positif' || l === '+' || l.includes('pos')
        ? 'positif'
        : l === 'negatif' || l === '-' || l.includes('neg')
          ? 'negatif'
          : v.trim();
}

export const withCurrentOption = (
    base: readonly InlineOption[],
    cur: string,
): InlineOption[] =>
    !cur || cur === EMPTY_OPTION || base.some((o) => o.value === cur)
        ? [...base]
        : [...base, opt(cur, cur)];

export function getKiaSharedOptions(t: TranslateFn) {
    const empty = opt(EMPTY_OPTION, t('Tidak diisi'));
    return {
        empty,
        bloodGroup: [
            empty,
            opt('A', 'A'),
            opt('B', 'B'),
            opt('AB', 'AB'),
            opt('O', 'O'),
        ],
        rhesus: [
            empty,
            opt('positif', t('Positif (+)')),
            opt('negatif', t('Negatif (-)')),
        ],
        tt: [
            empty,
            ...(['T0', 'T1', 'T2', 'T3', 'T4', 'T5'] as const).map((v) =>
                opt(v, v),
            ),
        ],
        bukuKia: [
            empty,
            opt('punya', t('Punya')),
            opt('tidak', t('Tidak punya')),
            opt('hilang', t('Hilang')),
        ],
    };
}

export const closeReasonLabel = (
    r: KiaEpisodeCloseReason,
    t: TranslateFn,
): string =>
    ({
        melahirkan: t('Melahirkan'),
        abortus: t('Abortus / Keguguran'),
        hilang_follow_up: t('Hilang tindak lanjut'),
        pindah: t('Pindah domisili / faskes'),
        selesai_nifas: t('Selesai masa nifas'),
        batal: t('Dibatalkan'),
    })[r];

export const episodeStatusLabel = (
    s: KiaEpisode['status'],
    t: TranslateFn,
): string =>
    ({ aktif: t('Aktif'), selesai: t('Selesai'), batal: t('Batal') })[s];

export const ksprCategoryLabel = (
    c: ReturnType<typeof computeKspr>['category'],
    t: TranslateFn,
): string =>
    ({
        'Kehamilan Risiko Rendah (KRR)': t('Kehamilan Risiko Rendah (KRR)'),
        'Kehamilan Risiko Tinggi (KRT)': t('Kehamilan Risiko Tinggi (KRT)'),
        'Kehamilan Risiko Sangat Tinggi (KRST)': t(
            'Kehamilan Risiko Sangat Tinggi (KRST)',
        ),
    })[c];

export const ksprBadgeInfo = (
    score: number,
    t: TranslateFn,
): { label: string; color: '#16a34a' | '#eab308' | '#dc2626' } =>
    score <= 2
        ? { label: t('Hijau KRR · Skor {score}', { score }), color: '#16a34a' }
        : score <= 10
          ? {
                label: t('Kuning KRT · Skor {score}', { score }),
                color: '#eab308',
            }
          : {
                label: t('Merah KRST · Skor {score}', { score }),
                color: '#dc2626',
            };
