import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    CartesianGrid,
    ChartContainer,
    ChartTooltip,
    ComposedChart,
    Line,
    XAxis,
    YAxis,
    type ChartConfig,
} from '@operations-metta/ui/chart';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiBody } from '@core/platform/shell/index.ts';

type GrowthData = ApiBody<'healthcareImmunizationShow'>['data']['growth'];
type GrowthPoint = GrowthData['points'][number];
type CurvePoint = NonNullable<GrowthData['curves']>['bb_u'][number];

type IndicatorKey = 'bb_u' | 'pb_tb_u' | 'bb_pb_tb' | 'imt_u';
type AgeSpan = '24' | '60';

type MergedChartRow = {
    x: number;
    sd_neg_3?: number;
    sd_neg_2?: number;
    sd_neg_1?: number;
    median?: number;
    sd_pos_1?: number;
    sd_pos_2?: number;
    sd_pos_3?: number;
    patientValue?: number;
    point?: GrowthPoint;
};

function interpolateCurveValue(
    curves: CurvePoint[],
    x: number,
    key: keyof Omit<CurvePoint, 'x'>,
): number | undefined {
    const first = curves[0];
    const last = curves[curves.length - 1];
    if (!first || !last) return undefined;
    if (x <= first.x) return first[key];
    if (x >= last.x) return last[key];
    for (let i = 0; i < curves.length - 1; i++) {
        const a = curves[i];
        const b = curves[i + 1];
        if (a && b && x >= a.x && x <= b.x) {
            const span = b.x - a.x;
            const ratio = span === 0 ? 0 : (x - a.x) / span;
            return Number((a[key] + (b[key] - a[key]) * ratio).toFixed(2));
        }
    }
    return undefined;
}

function kmsStatusBadgeVariant(
    status: GrowthPoint['kms_status'],
): 'default' | 'secondary' | 'destructive' | 'outline' {
    switch (status) {
        case 'N':
            return 'default';
        case 'T':
            return 'destructive';
        case 'B':
        case 'O':
            return 'secondary';
        case null:
            return 'outline';
    }
}

function kmsStatusLabel(
    status: GrowthPoint['kms_status'],
    t: TranslateFn,
): string {
    switch (status) {
        case 'N':
            return t('N (Naik sesuai KBM)');
        case 'T':
            return t('T (Tidak naik / < KBM)');
        case 'B':
            return t('B (Baru pertama ditimbang)');
        case 'O':
            return t('O (Tidak menimbang bulan lalu)');
        case null:
            return '-';
    }
}

function isMergedChartRow(value: unknown): value is MergedChartRow {
    return (
        typeof value === 'object' &&
        value !== null &&
        'x' in value &&
        typeof value.x === 'number'
    );
}

function extractMergedRow(
    payload: ReadonlyArray<unknown> | undefined,
): MergedChartRow | null {
    const first = payload?.[0];
    if (!first || typeof first !== 'object' || !('payload' in first))
        return null;
    return isMergedChartRow(first.payload) ? first.payload : null;
}

function GrowthChartTooltip({
    active,
    payload,
    unitLabel,
    xUnitLabel,
    indicator,
    t,
}: {
    active?: boolean;
    payload?: ReadonlyArray<unknown>;
    unitLabel: string;
    xUnitLabel: string;
    indicator: IndicatorKey;
    t: TranslateFn;
}): ReactNode {
    if (!active || !payload?.length) return null;
    const row = extractMergedRow(payload);
    if (!row) return null;

    const point = row.point;
    const indicatorResult = point
        ? indicator === 'bb_u'
            ? point.bb_u
            : indicator === 'pb_tb_u'
              ? point.pb_tb_u
              : indicator === 'bb_pb_tb'
                ? point.bb_pb_tb
                : point.imt_u
        : null;

    return (
        <div className="min-w-52 space-y-1.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-lg">
            <div className="flex items-center justify-between gap-3 border-b pb-1 font-medium">
                <span>{`${row.x} ${xUnitLabel}`}</span>
                {point && (
                    <span className="text-muted-foreground">{point.date}</span>
                )}
            </div>
            {point && row.patientValue !== undefined && (
                <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 font-semibold text-primary">
                        <span>{t('Pasien')}</span>
                        <span>{`${row.patientValue} ${unitLabel}`}</span>
                    </div>
                    {indicatorResult?.z_score !== null &&
                        indicatorResult?.z_score !== undefined && (
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground">
                                    {t('Z-score')}
                                </span>
                                <span>
                                    {`${indicatorResult.z_score > 0 ? '+' : ''}${indicatorResult.z_score} SD (${indicatorResult.status ?? '-'})`}
                                </span>
                            </div>
                        )}
                    {indicator === 'bb_u' && point.kms_status && (
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">
                                {t('KMS')}
                            </span>
                            <span>{kmsStatusLabel(point.kms_status, t)}</span>
                        </div>
                    )}
                </div>
            )}
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 text-[11px] text-muted-foreground">
                {row.sd_pos_2 !== undefined && (
                    <span>{`+2 SD: ${row.sd_pos_2} ${unitLabel}`}</span>
                )}
                {row.sd_neg_2 !== undefined && (
                    <span>{`-2 SD: ${row.sd_neg_2} ${unitLabel}`}</span>
                )}
                {row.median !== undefined && (
                    <span className="col-span-2 font-medium text-emerald-700 dark:text-emerald-400">
                        {`${t('Median WHO')}: ${row.median} ${unitLabel}`}
                    </span>
                )}
            </div>
        </div>
    );
}

export function ImmunizationChart({
    growth,
    ageMonths,
    patientSex,
}: {
    growth: GrowthData;
    ageMonths: number;
    patientSex: 'M' | 'F' | null;
}): ReactNode {
    const t = useT();
    const [indicator, setIndicator] = useState<IndicatorKey>('bb_u');
    const [ageSpan, setAgeSpan] = useState<AgeSpan>(
        ageMonths <= 24 ? '24' : '60',
    );

    const curves = growth.curves;
    const isHeightAxis = indicator === 'bb_pb_tb';

    const { rows, unitLabel, xUnitLabel, xLabel, yLabel, xDomain } =
        useMemo((): {
            rows: MergedChartRow[];
            unitLabel: string;
            xUnitLabel: string;
            xLabel: string;
            yLabel: string;
            xDomain: [number, number];
        } => {
            if (!curves) {
                return {
                    rows: [],
                    unitLabel: 'kg',
                    xUnitLabel: t('bln'),
                    xLabel: t('Umur (bulan)'),
                    yLabel: t('Berat badan (kg)'),
                    xDomain: [0, 60],
                };
            }

            const maxMonths = ageSpan === '24' ? 24 : 60;
            const useLyingTable = ageMonths < 24;
            const baseCurves: CurvePoint[] =
                indicator === 'bb_u'
                    ? curves.bb_u.filter((c) => c.x <= maxMonths)
                    : indicator === 'pb_tb_u'
                      ? curves.pb_tb_u.filter((c) => c.x <= maxMonths)
                      : indicator === 'imt_u'
                        ? curves.imt_u.filter((c) => c.x <= maxMonths)
                        : useLyingTable
                          ? curves.bb_pb
                          : curves.bb_tb;

            const mergedMap = new Map<number, MergedChartRow>();
            for (const c of baseCurves) {
                const xKey = Number(c.x.toFixed(1));
                mergedMap.set(xKey, {
                    x: xKey,
                    sd_neg_3: c.sd_neg_3,
                    sd_neg_2: c.sd_neg_2,
                    sd_neg_1: c.sd_neg_1,
                    median: c.median,
                    sd_pos_1: c.sd_pos_1,
                    sd_pos_2: c.sd_pos_2,
                    sd_pos_3: c.sd_pos_3,
                });
            }

            for (const pt of growth.points) {
                let rawX: number | null = null;
                let rawY: number | null = null;
                switch (indicator) {
                    case 'bb_u':
                        rawX = pt.total_decimal_months;
                        rawY = pt.weight_kg;
                        break;
                    case 'pb_tb_u':
                        rawX = pt.total_decimal_months;
                        rawY = pt.adjusted_height_cm ?? pt.height_cm;
                        break;
                    case 'imt_u':
                        rawX = pt.total_decimal_months;
                        rawY = pt.bmi;
                        break;
                    case 'bb_pb_tb':
                        rawX = pt.adjusted_height_cm ?? pt.height_cm;
                        rawY = pt.weight_kg;
                        break;
                }
                if (rawX === null || rawY === null) continue;
                const minCurveX = baseCurves[0]?.x ?? 0;
                const maxCurveX = baseCurves[baseCurves.length - 1]?.x ?? 60;
                if (rawX < minCurveX || rawX > maxCurveX) continue;

                const roundedX = Number(rawX.toFixed(1));
                const existing = mergedMap.get(roundedX);
                mergedMap.set(roundedX, {
                    x: roundedX,
                    sd_neg_3:
                        existing?.sd_neg_3 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_neg_3'),
                    sd_neg_2:
                        existing?.sd_neg_2 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_neg_2'),
                    sd_neg_1:
                        existing?.sd_neg_1 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_neg_1'),
                    median:
                        existing?.median ??
                        interpolateCurveValue(baseCurves, roundedX, 'median'),
                    sd_pos_1:
                        existing?.sd_pos_1 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_pos_1'),
                    sd_pos_2:
                        existing?.sd_pos_2 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_pos_2'),
                    sd_pos_3:
                        existing?.sd_pos_3 ??
                        interpolateCurveValue(baseCurves, roundedX, 'sd_pos_3'),
                    patientValue: rawY,
                    point: pt,
                });
            }

            const sorted = [...mergedMap.values()].sort((a, b) => a.x - b.x);
            const domainStart = baseCurves[0]?.x ?? 0;
            const domainEnd = baseCurves[baseCurves.length - 1]?.x ?? maxMonths;

            switch (indicator) {
                case 'bb_u':
                    return {
                        rows: sorted,
                        unitLabel: 'kg',
                        xUnitLabel: t('bln'),
                        xLabel: t('Umur (bulan)'),
                        yLabel: t('Berat badan (kg)'),
                        xDomain: [domainStart, domainEnd],
                    };
                case 'pb_tb_u':
                    return {
                        rows: sorted,
                        unitLabel: 'cm',
                        xUnitLabel: t('bln'),
                        xLabel: t('Umur (bulan)'),
                        yLabel: t('Panjang / Tinggi (cm)'),
                        xDomain: [domainStart, domainEnd],
                    };
                case 'imt_u':
                    return {
                        rows: sorted,
                        unitLabel: 'kg/m2',
                        xUnitLabel: t('bln'),
                        xLabel: t('Umur (bulan)'),
                        yLabel: t('IMT (kg/m2)'),
                        xDomain: [domainStart, domainEnd],
                    };
                case 'bb_pb_tb':
                    return {
                        rows: sorted,
                        unitLabel: 'kg',
                        xUnitLabel: 'cm',
                        xLabel:
                            ageMonths < 24
                                ? t('Panjang badan (cm)')
                                : t('Tinggi badan (cm)'),
                        yLabel: t('Berat badan (kg)'),
                        xDomain: [domainStart, domainEnd],
                    };
            }
        }, [curves, indicator, ageSpan, growth.points, ageMonths, t]);

    const chartConfig: ChartConfig = {
        sd_neg_3: { label: '-3 SD', color: '#dc2626' },
        sd_neg_2: { label: '-2 SD', color: '#d97706' },
        sd_neg_1: { label: '-1 SD', color: '#65a30d' },
        median: { label: t('Median WHO'), color: '#16a34a' },
        sd_pos_1: { label: '+1 SD', color: '#65a30d' },
        sd_pos_2: { label: '+2 SD', color: '#d97706' },
        sd_pos_3: { label: '+3 SD', color: '#dc2626' },
        patientValue: { label: t('Pengukuran pasien'), color: '#2563eb' },
    };

    if (!curves || patientSex === null) {
        return (
            <div className="rounded-lg border border-dashed bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                {patientSex === null
                    ? t(
                          'Jenis kelamin pasien belum lengkap sehingga kurva referensi WHO belum dapat ditentukan.',
                      )
                    : t(
                          'Pasien berusia di atas 60 bulan. Grafik pertumbuhan KMS digunakan untuk balita 0–60 bulan.',
                      )}
            </div>
        );
    }

    const latest = growth.current;

    return (
        <div className="space-y-3 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    {(
                        [
                            ['bb_u', t('BB / Umur')],
                            ['pb_tb_u', t('PB-TB / Umur')],
                            ['bb_pb_tb', t('BB / PB-TB')],
                            ['imt_u', t('IMT / Umur')],
                        ] as const
                    ).map(([key, label]) => (
                        <Button
                            key={key}
                            type="button"
                            size="xs"
                            variant={indicator === key ? 'default' : 'outline'}
                            onClick={() => setIndicator(key)}
                        >
                            {label}
                        </Button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                        {patientSex === 'M'
                            ? t('Laki-laki · Standar WHO / Permenkes 2/2020')
                            : t('Perempuan · Standar WHO / Permenkes 2/2020')}
                    </Badge>
                    {!isHeightAxis && (
                        <div className="flex items-center gap-1">
                            <Button
                                type="button"
                                size="xs"
                                variant={
                                    ageSpan === '24' ? 'secondary' : 'ghost'
                                }
                                onClick={() => setAgeSpan('24')}
                            >
                                {t('0–24 bln')}
                            </Button>
                            <Button
                                type="button"
                                size="xs"
                                variant={
                                    ageSpan === '60' ? 'secondary' : 'ghost'
                                }
                                onClick={() => setAgeSpan('60')}
                            >
                                {t('0–60 bln')}
                            </Button>
                        </div>
                    )}
                </div>
            </div>

            <ChartContainer config={chartConfig} className="h-[320px] w-full">
                <ComposedChart
                    data={rows}
                    margin={{ top: 12, right: 18, left: 6, bottom: 20 }}
                >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                        type="number"
                        dataKey="x"
                        domain={xDomain}
                        tickLine={false}
                        axisLine={false}
                        label={{
                            value: xLabel,
                            position: 'insideBottom',
                            offset: -10,
                            fontSize: 11,
                        }}
                    />
                    <YAxis
                        domain={['auto', 'auto']}
                        tickLine={false}
                        axisLine={false}
                        width={42}
                        label={{
                            value: yLabel,
                            angle: -90,
                            position: 'insideLeft',
                            fontSize: 11,
                        }}
                    />
                    <ChartTooltip
                        content={({ active, payload }) => (
                            <GrowthChartTooltip
                                active={active}
                                payload={payload}
                                unitLabel={unitLabel}
                                xUnitLabel={xUnitLabel}
                                indicator={indicator}
                                t={t}
                            />
                        )}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_neg_3"
                        stroke="#dc2626"
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_neg_2"
                        stroke="#d97706"
                        strokeWidth={1.4}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_neg_1"
                        stroke="#65a30d"
                        strokeWidth={1.1}
                        strokeDasharray="2 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="median"
                        stroke="#16a34a"
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_pos_1"
                        stroke="#65a30d"
                        strokeWidth={1.1}
                        strokeDasharray="2 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_pos_2"
                        stroke="#d97706"
                        strokeWidth={1.4}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="monotone"
                        dataKey="sd_pos_3"
                        stroke="#dc2626"
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                    />
                    <Line
                        type="linear"
                        dataKey="patientValue"
                        stroke="#2563eb"
                        strokeWidth={2.5}
                        dot={{
                            r: 4,
                            fill: '#2563eb',
                            stroke: '#ffffff',
                            strokeWidth: 1.5,
                        }}
                        activeDot={{ r: 6, fill: '#1d4ed8' }}
                        connectNulls
                        isAnimationActive={false}
                    />
                </ComposedChart>
            </ChartContainer>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                        {`— ${t('Garis biru: Pengukuran pasien')}`}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                        {`— ${t('Hijau: Median WHO (0 SD)')}`}
                    </span>
                    <span className="text-amber-600 dark:text-amber-400">
                        {`— ${t('Kuning: -2 / +2 SD')}`}
                    </span>
                    <span className="text-red-600 dark:text-red-400">
                        {`- - ${t('Merah: -3 / +3 SD')}`}
                    </span>
                </div>
                {latest?.kms_status && (
                    <Badge variant={kmsStatusBadgeVariant(latest.kms_status)}>
                        {kmsStatusLabel(latest.kms_status, t)}
                    </Badge>
                )}
            </div>
        </div>
    );
}
