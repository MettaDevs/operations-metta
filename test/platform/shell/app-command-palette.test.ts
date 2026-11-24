import { expect, test } from 'bun:test';
import {
    resolveUsageCategory,
    usageCategoryLabels,
} from '../../../src/platform/shell/app-command-palette.tsx';

test('resolveUsageCategory prefers explicit page category over area and group defaults', () => {
    expect(resolveUsageCategory('list', 'sysadmin', 'address-book')).toBe(
        'list',
    );
    expect(resolveUsageCategory('report', 'inventory', 'stock')).toBe('report');
    expect(resolveUsageCategory('task', 'purchasing', 'order')).toBe('task');
    expect(resolveUsageCategory('administration', 'inventory', 'item')).toBe(
        'administration',
    );
});

test('resolveUsageCategory falls back to dashboard, administration for setup/sysadmin, and list otherwise', () => {
    expect(resolveUsageCategory(undefined, 'purchasing', 'dashboard')).toBe(
        'dashboard',
    );
    expect(resolveUsageCategory(undefined, 'purchasing', 'setup')).toBe(
        'administration',
    );
    expect(resolveUsageCategory(undefined, 'sysadmin', 'organization')).toBe(
        'administration',
    );
    expect(resolveUsageCategory(undefined, 'purchasing', 'order')).toBe('list');
});

test('every usage category has an Indonesian display label', () => {
    expect(usageCategoryLabels).toEqual({
        list: 'Daftar',
        task: 'Tugas',
        report: 'Laporan',
        administration: 'Administrasi',
        dashboard: 'Dashboard',
    });
});
