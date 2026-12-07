import { Button } from '@operations-metta/ui/button';
import { useT } from '@operations-metta/ui/i18n';
import { Toaster } from '@operations-metta/ui/sonner';
import { Spinner } from '@operations-metta/ui/spinner';
import { TooltipProvider } from '@operations-metta/ui/tooltip';
import {
    QueryCache,
    QueryClient,
    QueryClientProvider,
    useQueryErrorResetBoundary,
} from '@tanstack/react-query';
import {
    createRootRouteWithContext,
    createRoute,
    Link,
    Outlet,
    redirect,
    RouterProvider,
    useRouter,
} from '@tanstack/react-router';
import type { AnyRouter, ErrorComponentProps } from '@tanstack/react-router';
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { api, ApiError, errorText, shellQuery } from './api.ts';
import { AppLayout } from './app-layout.tsx';
import { AuthLayout } from './auth-layout.tsx';
import type { RecordPages } from './page.ts';
import { RecordPagesProvider } from './record-dialogs.tsx';
import { initializeTheme } from './use-appearance.ts';

let activeRouter: AnyRouter | null = null;

// Sesi yang habis saat sebuah daftar atau halaman memuat data membawa pengguna ke layar login, lalu kembali ke tempat
// semula setelah masuk. Kegagalan simpan tidak berpindah layar: form menampilkan pesannya dan isiannya tetap.
const queryClient = new QueryClient({
    queryCache: new QueryCache({
        onError: (error) => {
            const location = activeRouter?.state.location;
            if (
                error instanceof ApiError &&
                error.status === 401 &&
                location &&
                location.pathname !== '/login'
            )
                void activeRouter?.navigate({
                    href: `/login?redirect=${encodeURIComponent(location.href)}`,
                });
        },
    }),
    defaultOptions: {
        queries: {
            retry: (failures, error) =>
                !(error instanceof ApiError && error.status < 500) &&
                failures < 2,
        },
    },
});

export type RouterContext = { queryClient: QueryClient };

function NotFound(): ReactNode {
    const t = useT();
    return (
        <div className="flex flex-col items-start gap-3 p-6">
            <h1 className="text-sm font-semibold">
                {t('Halaman tidak ditemukan')}
            </h1>
            <p className="text-sm text-muted-foreground">
                {t('Alamat ini tidak menunjuk halaman mana pun.')}
            </p>
            <Button asChild variant="outline" size="sm">
                <Link to="/">{t('Ke beranda')}</Link>
            </Button>
        </div>
    );
}

// Data Shell gagal dimuat: gangguan server, atau akun yang wajib mengganti kata sandi lebih dulu (layar keamanan
// CoreERP belum dipindah). Pesannya tetap terlihat sampai pengguna mencoba lagi atau keluar.
function ShellError({ error }: ErrorComponentProps): ReactNode {
    const t = useT();
    const router = useRouter();
    return (
        <main className="flex min-h-svh items-center justify-center bg-background p-6">
            <div className="flex max-w-md flex-col gap-4 rounded-xl border bg-card p-6">
                <h1 className="text-sm font-semibold">
                    {t('Ruang kerja belum dapat dibuka')}
                </h1>
                <p className="text-sm" role="alert">
                    {errorText(error, t('Ruang kerja belum dapat dimuat.'), t)}
                </p>
                <div className="flex gap-2">
                    <Button
                        size="sm"
                        onClick={() => {
                            void queryClient.resetQueries(shellQuery);
                            void router.invalidate();
                        }}
                    >
                        {t('Coba lagi')}
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                            void api
                                .logout({ body: {} })
                                .catch(() => {
                                    // Logout yang gagal tetap membawa pengguna ke halaman login.
                                })
                                .then(() => {
                                    window.location.assign('/login');
                                });
                        }}
                    >
                        {t('Keluar')}
                    </Button>
                </div>
            </div>
        </main>
    );
}

export const rootRoute = createRootRouteWithContext<RouterContext>()({
    component: Outlet,
    notFoundComponent: NotFound,
});

// Halaman di dalam Shell. Data Shell dimuat sebelum halaman mana pun dirender; tanpa sesi, pengguna dibawa ke login.
export const appLayoutRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: '_app',
    beforeLoad: async ({ context, location }): Promise<void> => {
        try {
            await context.queryClient.query({
                ...shellQuery,
                staleTime: 'static',
            });
        } catch (error) {
            if (error instanceof ApiError && error.status === 401)
                // TanStack Router membaca redirect dari nilai yang dilempar, bukan dari Error.
                // eslint-disable-next-line @typescript-eslint/only-throw-error
                throw redirect({
                    href: `/login?redirect=${encodeURIComponent(location.href)}`,
                });
            throw error;
        }
    },
    component: AppLayout,
    errorComponent: ShellError,
});

// Halaman sebelum login.
export const authLayoutRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: '_auth',
    component: AuthLayout,
});

// URL lama sebuah halaman (`previousPaths` di definePage). Search params ikut, jadi tautan yang membuka record tertentu
// tetap membuka record itu di alamat barunya. Route ini dirakit scripts/generate-client.ts.
export function previousPathRoute<const TFrom extends `/${string}`>(
    from: TFrom,
    to: `/${string}`,
) {
    return createRoute({
        getParentRoute: () => rootRoute,
        path: from,
        beforeLoad: ({ location }): never => {
            // TanStack Router membaca redirect dari nilai yang dilempar, bukan dari Error.
            // eslint-disable-next-line @typescript-eslint/only-throw-error
            throw redirect({
                href: `${to}${location.searchStr}`,
                replace: true,
            });
        },
    });
}

// Data halaman gagal dimuat: pesannya tetap terlihat di tempat halaman, dengan jalan untuk mencoba lagi. Bingkai Shell
// tetap ada, jadi pengguna masih bisa berpindah ke halaman lain.
function PageError({ error, reset }: ErrorComponentProps): ReactNode {
    const t = useT();
    const router = useRouter();
    const queries = useQueryErrorResetBoundary();
    return (
        <div className="flex flex-col items-start gap-3 p-6">
            <p role="alert" className="text-sm">
                {errorText(error, t('Halaman ini belum dapat dimuat.'), t)}
            </p>
            <Button
                size="sm"
                variant="outline"
                onClick={() => {
                    queries.reset();
                    reset();
                    void router.invalidate();
                }}
            >
                {t('Coba lagi')}
            </Button>
        </div>
    );
}

function PagePending(): ReactNode {
    const t = useT();
    return (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Spinner /> {t('Memuat…')}
        </div>
    );
}

export const routerOptions = {
    context: { queryClient } satisfies RouterContext,
    defaultPreload: 'intent' as const,
    defaultErrorComponent: PageError,
    defaultPendingComponent: PagePending,
};

export function startClient(router: AnyRouter, recordPages: RecordPages): void {
    activeRouter = router;
    initializeTheme();
    const element = document.getElementById('app');
    if (!element) throw new Error('Dokumen layar tidak memuat #app.');
    createRoot(element).render(
        <StrictMode>
            <TooltipProvider delayDuration={1000}>
                <QueryClientProvider client={queryClient}>
                    <RecordPagesProvider pages={recordPages}>
                        <RouterProvider router={router} />
                    </RecordPagesProvider>
                </QueryClientProvider>
                <Toaster />
            </TooltipProvider>
        </StrictMode>,
    );
}
