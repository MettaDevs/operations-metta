import { Button } from '@operations-metta/ui/button';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@operations-metta/ui/card';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Link } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { ClipboardList, RefreshCw, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { definePage, errorText, orpc } from '../../platform/shell/index.ts';
import {
    deliveryStatusLabel,
    deliveryStatusSchema,
} from './satusehat-monitoring.ts';

function SatusehatDashboard(): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const { data: navigation } = useSuspenseQuery(
        orpc.shell.queryOptions({
            select: (response) => response.body.navigation,
        }),
    );
    const canManage = navigation
        .find((area) => area.id === 'satusehat')
        ?.groups.some((group) => group.id === 'settings');
    const summary = useQuery(
        orpc.satusehatEncounterSummary.queryOptions({
            select: (response) => response.body.data,
        }),
    );
    const counts = summary.data;
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <RecordActionBar title={t('Dashboard SATUSEHAT')}>
                <Button asChild variant="ghost" size="command">
                    <Link to="/satusehat/encounters">
                        <ClipboardList aria-hidden="true" />
                        {t('Pengiriman Encounter')}
                    </Link>
                </Button>
                {canManage && (
                    <Button asChild variant="ghost" size="command">
                        <Link to="/satusehat/settings">
                            <Settings aria-hidden="true" />
                            {t('Pengaturan koneksi')}
                        </Link>
                    </Button>
                )}
                <Button
                    type="button"
                    variant="ghost"
                    size="command"
                    disabled={summary.isFetching}
                    onClick={() => void summary.refetch()}
                >
                    <RefreshCw aria-hidden="true" />
                    {t('Muat ulang')}
                </Button>
            </RecordActionBar>
            <div className="space-y-3 p-4">
                {summary.isPending && (
                    <p role="status" className="text-sm text-muted-foreground">
                        {t('Memuat ringkasan pengiriman…')}
                    </p>
                )}
                {summary.isError && (
                    <p role="alert" className="text-sm text-destructive">
                        {errorText(
                            summary.error,
                            t('Ringkasan pengiriman gagal dimuat.'),
                            t,
                        )}
                    </p>
                )}
                {counts && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {deliveryStatusSchema.options.map((status) => (
                            <Card key={status}>
                                <CardHeader>
                                    <CardTitle>
                                        {deliveryStatusLabel(status, t)}
                                    </CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <Link
                                        to="/satusehat/encounters"
                                        search={{ status }}
                                        className="text-2xl font-semibold text-primary underline-offset-4 hover:underline"
                                        aria-label={t('{status} ({count})', {
                                            status: deliveryStatusLabel(
                                                status,
                                                t,
                                            ),
                                            count: counts[
                                                status
                                            ].toLocaleString(formatRegion),
                                        })}
                                    >
                                        {counts[status].toLocaleString(
                                            formatRegion,
                                        )}
                                    </Link>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

export const page = definePage({
    path: '/satusehat/dashboard',
    title: 'Dashboard SATUSEHAT',
    layout: 'app',
    component: SatusehatDashboard,
});
