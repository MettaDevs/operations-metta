import { Button } from '@operations-metta/ui/button';
import { Card, CardContent, CardHeader } from '@operations-metta/ui/card';
import {
    I18nProvider,
    normalizeLanguage,
    supportedLanguages,
    type Language,
} from '@operations-metta/ui/i18n';
import { Outlet } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { allLocaleCatalogs } from '../i18n/index.ts';
import { useDocumentTitle } from './use-document-title.ts';

function readGuestLanguage(): Language {
    if (typeof document !== 'undefined') {
        const match = /(?:^|;\s*)metta_lang=(id|en)(?:;|$)/.exec(
            document.cookie,
        );
        if (match?.[1]) return normalizeLanguage(match[1]);
    }
    if (typeof window !== 'undefined') {
        try {
            return normalizeLanguage(window.localStorage.getItem('metta.lang'));
        } catch {
            // Abaikan penyimpanan yang diblokir.
        }
    }
    return 'id';
}

function writeGuestLanguage(language: Language): void {
    if (typeof document !== 'undefined') {
        document.documentElement.lang = language;
        document.cookie = `metta_lang=${language}; path=/; SameSite=Lax`;
    }
    if (typeof window !== 'undefined') {
        try {
            window.localStorage.setItem('metta.lang', language);
        } catch {
            // Abaikan penyimpanan yang diblokir.
        }
    }
}

function AuthTitle(): null {
    useDocumentTitle(null);
    return null;
}

// Bingkai halaman sebelum login, dipindah dari auth-simple-layout CoreERP, tanpa logo merek di atas kartu.
export function AuthLayout(): ReactNode {
    const [language, setLanguage] = useState<Language>(readGuestLanguage);

    useEffect(() => {
        writeGuestLanguage(language);
    }, [language]);

    return (
        <I18nProvider
            language={language}
            formatRegion={language === 'en' ? 'en-US' : 'id-ID'}
            catalogs={allLocaleCatalogs()}
        >
            <AuthTitle />
            <main className="flex min-h-svh items-center justify-center bg-background px-4 py-8 sm:px-6">
                <div className="flex w-full max-w-md flex-col gap-4">
                    <div className="flex justify-end gap-1">
                        {supportedLanguages.map((code) => (
                            <Button
                                key={code}
                                type="button"
                                size="xs"
                                variant={
                                    language === code ? 'secondary' : 'ghost'
                                }
                                aria-pressed={language === code}
                                data-test={`auth-lang-${code}`}
                                onClick={() => setLanguage(code)}
                            >
                                {code.toUpperCase()}
                            </Button>
                        ))}
                    </div>
                    <Outlet />
                </div>
            </main>
        </I18nProvider>
    );
}

// Kartu halaman sebelum login: judul dan keterangan di atas isinya.
export function AuthCard({
    title,
    description,
    children,
}: {
    title: string;
    description?: string;
    children: ReactNode;
}) {
    return (
        <Card>
            <CardHeader>
                <div className="flex w-full flex-col gap-2 text-center">
                    <h1 className="text-xl font-semibold">{title}</h1>
                    {description && (
                        <p className="text-sm text-balance text-muted-foreground">
                            {description}
                        </p>
                    )}
                </div>
            </CardHeader>
            <CardContent>{children}</CardContent>
        </Card>
    );
}
