import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@operations-metta/ui/command';
import { useT } from '@operations-metta/ui/i18n';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { ShellData } from './api.ts';
import { productIcon } from './navigation-icons.ts';
import type { PageUsageCategory } from './page.ts';
import { useOpenPageOverlay } from './page-overlays.tsx';

export const usageCategoryLabels: Record<PageUsageCategory, string> = {
    list: 'Daftar',
    task: 'Tugas',
    report: 'Laporan',
    administration: 'Administrasi',
    dashboard: 'Dashboard',
};

export function resolveUsageCategory(
    explicit: PageUsageCategory | undefined,
    areaId: string,
    groupId: string,
): PageUsageCategory {
    if (explicit) return explicit;
    if (groupId === 'dashboard') return 'dashboard';
    if (groupId === 'setup' || areaId === 'sysadmin') return 'administration';
    return 'list';
}

export function AppCommandPalette({
    navigation,
    open,
    onOpenChange,
}: {
    navigation: ShellData['navigation'];
    open: boolean;
    onOpenChange: (open: boolean) => void;
}): ReactNode {
    const t = useT();
    const router = useRouter();
    const navigate = useNavigate();
    const openPageOverlay = useOpenPageOverlay();

    const categoryByPath = new Map<string, PageUsageCategory>();
    for (const route of Object.values(router.routesById)) {
        const category = route.options.staticData?.usageCategory;
        if (category && typeof route.fullPath === 'string') {
            categoryByPath.set(route.fullPath, category);
        }
    }

    const seen = new Set<string>();
    const items = navigation
        .flatMap((area) =>
            area.groups.flatMap((group) =>
                group.items.map((item) => {
                    const path = item.href.split('?')[0] ?? item.href;
                    const category = resolveUsageCategory(
                        categoryByPath.get(path),
                        area.id,
                        group.id,
                    );
                    return {
                        ...item,
                        section: `${area.label} · ${group.label}`,
                        category,
                        categoryLabel: t(usageCategoryLabels[category]),
                        icon: productIcon(area.icon),
                    };
                }),
            ),
        )
        .filter((item) => {
            if (seen.has(item.href)) return false;
            seen.add(item.href);
            return true;
        });

    const pagesAndTasks = items.filter((item) => item.category !== 'report');
    const reports = items.filter((item) => item.category === 'report');

    const renderItem = (item: (typeof items)[number]) => (
        <CommandItem
            key={item.href}
            value={item.href}
            keywords={[
                item.label,
                item.section,
                item.categoryLabel,
                ...(item.keywords ?? []),
            ]}
            onSelect={() => {
                onOpenChange(false);
                if (openPageOverlay) {
                    openPageOverlay({
                        href: item.href,
                        title: item.label,
                    });
                } else {
                    void navigate({ href: item.href });
                }
            }}
        >
            <item.icon />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <span className="hidden max-w-44 truncate text-xs text-muted-foreground sm:inline">
                {item.section}
            </span>
            <span className="w-24 shrink-0 text-right text-xs font-medium text-muted-foreground">
                {item.categoryLabel}
            </span>
        </CommandItem>
    );

    return (
        <CommandDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t('Cari halaman')}
            description={t('Temukan halaman yang dapat Anda buka.')}
            className="sm:max-w-2xl"
            showCloseButton={false}
        >
            <CommandInput
                aria-label={t('Cari halaman')}
                placeholder={t('Cari halaman…')}
            />
            <CommandList>
                <CommandEmpty>
                    {t('Tidak ada halaman yang cocok.')}
                </CommandEmpty>
                {pagesAndTasks.length > 0 && (
                    <CommandGroup heading={t('Halaman & tugas')}>
                        {pagesAndTasks.map(renderItem)}
                    </CommandGroup>
                )}
                {reports.length > 0 && (
                    <CommandGroup heading={t('Laporan & analisis')}>
                        {reports.map(renderItem)}
                    </CommandGroup>
                )}
            </CommandList>
        </CommandDialog>
    );
}
