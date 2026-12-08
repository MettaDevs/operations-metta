import { AreaDashboard, definePage } from '@core/platform/shell/index.ts';
import type { ReactNode } from 'react';

// Dashboard area pengadaan, halaman pertama di sidebar-nya. Isinya belum diputuskan pemilik produk.
function ProcurementDashboardPage(): ReactNode {
    return <AreaDashboard />;
}

export const page = definePage({
    path: '/procurement/dashboard',
    layout: 'app',
    title: 'Dashboard',
    component: ProcurementDashboardPage,
});
