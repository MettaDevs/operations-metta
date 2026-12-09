import { Button } from '@operations-metta/ui/button';
import { useT } from '@operations-metta/ui/i18n';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { ClipboardList, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { definePage, orpc } from '../../platform/shell/index.ts';

function SatusehatDashboard(): ReactNode {
    const t = useT();
    const { data: navigation } = useSuspenseQuery(
        orpc.shell.queryOptions({
            select: (response) => response.body.navigation,
        }),
    );
    const canManage = navigation
        .find((area) => area.id === 'satusehat')
        ?.groups.some((group) => group.id === 'settings');
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <RecordActionBar title={t('Dashboard SATUSEHAT')} />
            <div className="flex flex-wrap items-center gap-3 p-4">
                <Button asChild>
                    <Link to="/satusehat/encounters">
                        <ClipboardList aria-hidden="true" />
                        {t('Pengiriman Encounter')}
                    </Link>
                </Button>
                {canManage && (
                    <Button asChild variant="outline">
                        <Link to="/satusehat/settings">
                            <Settings aria-hidden="true" />
                            {t('Pengaturan koneksi')}
                        </Link>
                    </Button>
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
