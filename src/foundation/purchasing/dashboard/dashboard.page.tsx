import type { ReactNode } from 'react';
import { AreaDashboard, definePage } from '../../../platform/shell/index.ts';

function PurchasingDashboardPage(): ReactNode {
    return <AreaDashboard />;
}

export const page = definePage({
    path: '/purchasing/dashboard',
    layout: 'app',
    title: 'Dashboard',
    component: PurchasingDashboardPage,
});
