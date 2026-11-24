import type { ReactNode } from 'react';
import { AreaDashboard, definePage } from '../../../platform/shell/index.ts';

function InventoryDashboardPage(): ReactNode {
    return <AreaDashboard />;
}

export const page = definePage({
    path: '/inventory/dashboard',
    layout: 'app',
    title: 'Dashboard',
    component: InventoryDashboardPage,
});
