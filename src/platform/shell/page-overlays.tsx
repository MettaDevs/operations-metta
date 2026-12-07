import {
    PageDialog,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import {
    createMemoryHistory,
    createRouter,
    RouterProvider,
    useRouter,
} from '@tanstack/react-router';
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react';
import type { ReactNode } from 'react';

export type PageOverlayTarget = {
    readonly href: string;
    readonly title: string;
};

export type PageOverlayEntry = PageOverlayTarget & {
    readonly id: string;
};

export function pushPageOverlay(
    stack: readonly PageOverlayEntry[],
    target: PageOverlayTarget,
    nextId: () => string,
): readonly PageOverlayEntry[] {
    const existing = stack.find((item) => item.href === target.href);
    if (existing)
        return [...stack.filter((item) => item.id !== existing.id), existing];
    return [...stack, { ...target, id: nextId() }];
}

export function removePageOverlay(
    stack: readonly PageOverlayEntry[],
    id: string,
): readonly PageOverlayEntry[] {
    return stack.filter((item) => item.id !== id);
}

type OverlaySync = (href: string, title: string | undefined) => void;

const OverlayPageContext = createContext<OverlaySync | null>(null);
const OpenPageOverlayContext = createContext<
    ((target: PageOverlayTarget) => void) | null
>(null);
const PageOverlayListContext = createContext<{
    readonly opened: readonly PageOverlayEntry[];
    readonly close: (id: string) => void;
} | null>(null);

export function useOverlaySync(): OverlaySync | null {
    return useContext(OverlayPageContext);
}

export function useOpenPageOverlay():
    ((target: PageOverlayTarget) => void) | null {
    return useContext(OpenPageOverlayContext);
}

export function PageOverlaysProvider({
    resetKey,
    children,
}: {
    resetKey: string;
    children: ReactNode;
}): ReactNode {
    const [opened, setOpened] = useState<readonly PageOverlayEntry[]>([]);
    const counter = useRef(0);
    const previousResetKey = useRef(resetKey);

    useEffect(() => {
        if (previousResetKey.current !== resetKey) {
            previousResetKey.current = resetKey;
            setOpened([]);
        }
    }, [resetKey]);

    const open = useCallback(
        (target: PageOverlayTarget) =>
            setOpened((current) =>
                pushPageOverlay(current, target, () => {
                    counter.current += 1;
                    return `overlay-${counter.current}`;
                }),
            ),
        [],
    );

    const close = useCallback(
        (id: string) => setOpened((current) => removePageOverlay(current, id)),
        [],
    );

    return (
        <OpenPageOverlayContext.Provider value={open}>
            <PageOverlayListContext.Provider value={{ opened, close }}>
                {children}
            </PageOverlayListContext.Provider>
        </OpenPageOverlayContext.Provider>
    );
}

export function PageOverlayDialogs(): ReactNode {
    const state = useContext(PageOverlayListContext);
    if (!state || state.opened.length === 0) return null;
    return (
        <>
            {state.opened.map((entry) => (
                <OverlayPageDialog
                    key={entry.id}
                    entry={entry}
                    onClose={() => state.close(entry.id)}
                />
            ))}
        </>
    );
}

function OverlayPageDialog({
    entry,
    onClose,
}: {
    entry: PageOverlayEntry;
    onClose: () => void;
}): ReactNode {
    const mainRouter = useRouter();
    const [header, setHeader] = useState<{ href: string; title: string }>({
        href: entry.href,
        title: entry.title,
    });
    const [overlayRouter] = useState(() =>
        createRouter({
            routeTree: mainRouter.routeTree,
            context: mainRouter.options.context,
            defaultPreload: mainRouter.options.defaultPreload,
            defaultErrorComponent: mainRouter.options.defaultErrorComponent,
            defaultPendingComponent: mainRouter.options.defaultPendingComponent,
            history: createMemoryHistory({ initialEntries: [entry.href] }),
        }),
    );

    const sync = useCallback<OverlaySync>(
        (href, title) => {
            const nextTitle = title ?? entry.title;
            setHeader((current) =>
                current.href === href && current.title === nextTitle
                    ? current
                    : { href, title: nextTitle },
            );
        },
        [entry.title],
    );

    return (
        <PageDialog
            open
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <PageDialogContent title={header.title} recordUrl={header.href}>
                <OverlayPageContext.Provider value={sync}>
                    <RouterProvider router={overlayRouter} />
                </OverlayPageContext.Provider>
            </PageDialogContent>
        </PageDialog>
    );
}
