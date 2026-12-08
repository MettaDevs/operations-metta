import { Avatar, AvatarFallback } from '@operations-metta/ui/avatar';
import { Button } from '@operations-metta/ui/button';
import {
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from '@operations-metta/ui/dropdown-menu';
import {
    supportedLanguages,
    useI18n,
    useT,
    type Language,
} from '@operations-metta/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Globe, LogOut, Settings, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorText, shellQuery } from './api.ts';
import type { ShellData } from './api.ts';

type User = ShellData['auth']['user'];

export function initials(fullName: string): string {
    const names = fullName.trim().split(/\s+/u).filter(Boolean);
    const first = names[0];
    const last = names.at(-1);
    if (!first || !last) return '';
    const initial = (name: string) => Array.from(name)[0] ?? '';
    return (
        names.length === 1 ? initial(first) : initial(first) + initial(last)
    ).toUpperCase();
}

export function UserInfo({ user }: { user: User }) {
    return (
        <>
            <Avatar className="h-8 w-8 overflow-hidden rounded-full">
                <AvatarFallback className="rounded-lg bg-neutral-200 text-black dark:bg-neutral-700 dark:text-white">
                    {initials(user.name)}
                </AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                    {user.email}
                </span>
            </div>
        </>
    );
}

// Isi menu profil di header: halaman profil (data akun dan tautan akun SSO), setelan pribadi, dan keluar.
export function UserMenuContent({ user }: { user: User }) {
    const t = useT();
    const { language } = useI18n();
    const queryClient = useQueryClient();
    const navigate = useNavigate();

    const changeLanguage = async (next: Language) => {
        if (next === language) return;
        try {
            await api.preferenceUpdate({
                params: { key: 'language' },
                body: { value: next },
            });
            await queryClient.invalidateQueries({
                queryKey: shellQuery.queryKey,
            });
        } catch (caught) {
            toast.error(errorText(caught, t('Setelan belum disimpan.'), t));
        }
    };

    const logout = async () => {
        try {
            await api.logout({ body: {} });
        } catch (caught) {
            toast.error(errorText(caught, t('Belum berhasil keluar.'), t));
            return;
        }
        queryClient.clear();
        // Muat ulang penuh supaya tidak ada data sesi sebelumnya yang tertinggal di layar.
        window.location.assign('/login');
    };

    return (
        <>
            <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                    <UserInfo user={user} />
                </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => void navigate({ to: '/profile' })}
                data-test="profile-link"
            >
                <UserRound className="mr-2" />
                {t('Profil')}
            </DropdownMenuItem>
            <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => void navigate({ to: '/preferences' })}
                data-test="preferences-link"
            >
                <Settings className="mr-2" />
                {t('Setelan')}
            </DropdownMenuItem>
            <div
                className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm"
                data-test="language-switcher"
            >
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <Globe className="size-4" aria-hidden="true" />
                    {t('Bahasa')}
                </span>
                <div className="flex items-center gap-1">
                    {supportedLanguages.map((code) => (
                        <Button
                            key={code}
                            type="button"
                            size="xs"
                            variant={language === code ? 'secondary' : 'ghost'}
                            aria-pressed={language === code}
                            data-test={`user-lang-${code}`}
                            onClick={() => void changeLanguage(code)}
                        >
                            {code.toUpperCase()}
                        </Button>
                    ))}
                </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => void logout()}
                data-test="logout-button"
            >
                <LogOut className="mr-2" />
                {t('Keluar')}
            </DropdownMenuItem>
        </>
    );
}
