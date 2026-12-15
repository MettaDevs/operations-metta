import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { RedisClient } from 'bun';
import { Elysia } from 'elysia';
import type { z } from 'zod';
import { assetManagementRoutes } from '../modules/asset-management/src/index.ts';
import {
    authorizeSatusehatIdentity,
    authorizeSatusehatLocation,
    cpptEntryReport,
    cpptHistoryReport,
    healthcareMcpTools,
    healthcareRoutes,
    mapSatusehatDischarge,
    readSatusehatIdentity,
    readSatusehatVisit,
    registerHealthcareEventHandlers,
    satusehatHealthcareWorkspace,
} from '../modules/healthcare/src/index.ts';
import { healthcareEnCatalog } from '../modules/healthcare/src/locale/en.ts';
import {
    drugLabelReport,
    otcSaleNoteReport,
    pharmacyRoutes,
    registerPharmacyEventHandlers,
} from '../modules/pharmacy/src/index.ts';
import { pharmacyEnCatalog } from '../modules/pharmacy/src/locale/en.ts';
import type { workspaceSelectionSchema } from './platform/access/index.ts';
import {
    accessRoutes,
    shellRoutes,
    Workspace,
} from './platform/access/index.ts';
import { loadConfig, type Config } from './platform/config/index.ts';
import {
    flushErrorReporting,
    reportError,
    startErrorReporting,
} from './platform/error-reporting/index.ts';
import {
    createPool,
    Database,
    sqlErrorCode,
} from './platform/database/index.ts';
import { registerLocaleCatalog } from './platform/i18n/index.ts';
import { RealtimeHub } from './platform/realtime/index.ts';
import { createObjectStorage } from './platform/storage/index.ts';
import { createUrlTokenCodec } from './platform/url-token/index.ts';
import {
    base,
    bodyInput,
    clientBuild,
    correlationHeader,
    HttpFailure,
    ok,
    requestCorrelationId,
    typedBody,
    type Context,
} from './platform/http/index.ts';
import {
    numberSequenceRoutes,
    registerOrganizationDefaults,
} from './foundation/number-sequence/index.ts';
import { bankAccountRoutes } from './foundation/bank/index.ts';
import { calendarRoutes } from './foundation/calendar/index.ts';
import {
    billingMcpTools,
    billingRoutes,
    paymentReceiptReport,
    registerBillingEventHandlers,
} from './foundation/billing/index.ts';
import {
    currencyRoutes,
    exchangeRateRoutes,
} from './foundation/currency/index.ts';
import {
    adjustmentReport,
    inventoryRoutes,
    inventoryValueReport,
    lplpoReport,
    stockCardReport,
    stockCountResultReport,
    stockCountSheetReport,
    transferOrderReport,
    transferReceiptReport,
    transferShipmentReport,
} from './foundation/inventory/index.ts';
import { pricingRoutes } from './foundation/pricing/index.ts';
import {
    purchaseOrderReport,
    purchaseReturnReport,
    purchasingRoutes,
    receiptReport,
    registerPurchasingAttachments,
    vendorPaymentReport,
} from './foundation/purchasing/index.ts';
import {
    registerSatusehatEvents,
    satusehatRoutes,
} from './foundation/satusehat/index.ts';
import { addressBookRoutes } from './platform/address-book/index.ts';
import { dataSharingRoutes } from './platform/data-sharing/index.ts';
import {
    findRoute,
    parseAddress,
    UNKNOWN_ADDRESS_MESSAGE,
    type EnvironmentRoute,
} from './platform/environment/index.ts';
import { geographyRoutes } from './platform/geography/index.ts';
import type { loginInputSchema } from './platform/identity/index.ts';
import {
    preferenceRoutes,
    profileRoutes,
    Session,
    Sso,
    ValkeySessions,
} from './platform/identity/index.ts';
import { organizationRoutes } from './platform/organization/index.ts';
import {
    handleAiHealthRequest,
    handleAiProxyRequest,
} from './platform/ai-runtime/index.ts';
import {
    excelExportMcpTool,
    mcpCatalog,
    verifyMcpToken,
} from './platform/mcp/index.ts';
import { reportCatalog, reportingRoutes } from './platform/reporting/index.ts';
import { attachmentRoutes } from './platform/attachments/index.ts';

registerOrganizationDefaults();
registerPharmacyEventHandlers();
registerHealthcareEventHandlers();
registerBillingEventHandlers();
registerSatusehatEvents();
registerPurchasingAttachments();

// Satu klien Valkey per proses Bun; ia tidak menyimpan apa pun milik request.
function valkeySessions(config: Config): ValkeySessions | null {
    switch (config.SESSION_BACKEND) {
        case 'database':
            return null;
        case 'valkey':
            return new ValkeySessions(
                new RedisClient(
                    `redis://${config.VALKEY_HOST}:${config.VALKEY_PORT}`,
                ),
                config.SESSION_KEY_PREFIX,
                config.SESSION_LIFETIME * 60,
            );
        default: {
            const unknown: never = config.SESSION_BACKEND;
            throw new Error(`SESSION_BACKEND tidak dikenal: ${unknown}`);
        }
    }
}

registerLocaleCatalog(healthcareEnCatalog);
registerLocaleCatalog(pharmacyEnCatalog);

// Semua dokumen cetak dan laporan, dirakit dari laporan yang di-export Core dan module. Laporan yang salah bentuk
// menggagalkan proses saat mulai.
export const reports = reportCatalog([
    paymentReceiptReport,
    drugLabelReport,
    otcSaleNoteReport,
    cpptEntryReport,
    cpptHistoryReport,
    transferOrderReport,
    transferShipmentReport,
    transferReceiptReport,
    purchaseOrderReport,
    receiptReport,
    purchaseReturnReport,
    vendorPaymentReport,
    stockCountSheetReport,
    stockCountResultReport,
    adjustmentReport,
    stockCardReport,
    lplpoReport,
    inventoryValueReport,
]);

export const mcpTools = mcpCatalog([
    ...billingMcpTools,
    ...healthcareMcpTools,
    excelExportMcpTool,
]);

// Seluruh procedure aplikasi. Tipenya dipakai klien oRPC di layar (`src/platform/shell/api.ts`), dan bentuk route-nya
// ditulis scripts/generate-client.ts ke kontrak yang dibaca klien itu.
export const router = {
    login: base
        .route({
            method: 'POST',
            path: '/login',
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        })
        .input(typedBody<z.input<typeof loginInputSchema>>())
        .handler(async ({ context, input }) =>
            ok(await context.session.login(input.body)),
        ),
    logout: base
        .route({
            method: 'POST',
            path: '/logout',
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        })
        .input(bodyInput)
        .handler(async ({ context, input }) => {
            await context.session.logout(input.body);
            return { status: 204, headers: {}, body: undefined };
        }),
    workspace: base
        .route({
            method: 'PUT',
            path: '/api/v1/workspace-context',
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        })
        .input(typedBody<z.input<typeof workspaceSelectionSchema>>())
        .handler(async ({ context, input }) => {
            context.session.csrf(input.body);
            return ok(
                await Workspace.select(context.db, context.session, input.body),
            );
        }),
    ...shellRoutes(),
    ...profileRoutes(),
    ...preferenceRoutes(),
    ...accessRoutes(),
    ...organizationRoutes(),
    ...geographyRoutes(),
    ...addressBookRoutes(),
    ...attachmentRoutes(),
    ...numberSequenceRoutes(),
    ...dataSharingRoutes(),
    ...calendarRoutes(),
    ...inventoryRoutes(),
    ...purchasingRoutes(),
    ...pricingRoutes(),
    ...billingRoutes(),
    ...satusehatRoutes({
        readVisit: readSatusehatVisit,
        readIdentity: readSatusehatIdentity,
        authorizeIdentity: authorizeSatusehatIdentity,
        authorizeLocation: authorizeSatusehatLocation,
        mapDischarge: mapSatusehatDischarge,
        healthcareWorkspace: satusehatHealthcareWorkspace,
    }),
    ...currencyRoutes(),
    ...bankAccountRoutes(),
    ...exchangeRateRoutes(),
    ...assetManagementRoutes(),
    ...healthcareRoutes(),
    ...pharmacyRoutes(),
    ...reportingRoutes(reports),
};
export type Router = typeof router;

export function createApplication(config: Config) {
    type PoolEntry = {
        sql: ReturnType<typeof createPool>;
        active: number;
        openSlots: number;
        draining: boolean;
    };
    const pool = createPool(config);
    const defaultRealtime = new RealtimeHub(pool);
    const environmentRealtime = new Map<
        string,
        { hub: RealtimeHub; sql: ReturnType<typeof createPool> }
    >();
    function realtimeFor(route: EnvironmentRoute | null): RealtimeHub {
        const databaseName = route?.database_name ?? null;
        if (!databaseName) return defaultRealtime;
        let entry = environmentRealtime.get(databaseName);
        if (!entry) {
            const sql = createPool({
                ...config,
                DB_DATABASE: databaseName,
                DB_POOL_SIZE: 1,
            });
            entry = { hub: new RealtimeHub(sql), sql };
            environmentRealtime.set(databaseName, entry);
        }
        return entry.hub;
    }
    const maxEnvironmentSlots = Math.max(
        config.DB_POOL_SIZE,
        config.DB_MAX_CONNECTIONS - config.DB_POOL_SIZE,
    );
    let usedEnvironmentSlots = 0;
    const environmentPools = new Map<string, PoolEntry>();
    const poolWaiters: (() => void)[] = [];
    let evicting: Promise<void> | null = null;
    const wakeWaiters = () => {
        while (poolWaiters.length) poolWaiters.shift()?.();
    };
    const waitForSlot = () =>
        new Promise<void>((resolve) => {
            poolWaiters.push(resolve);
        });
    const hasIdlePool = (exclude?: string) => {
        for (const [name, entry] of environmentPools)
            if (name !== exclude && entry.active === 0) return true;
        return false;
    };
    const markLruDraining = (exclude?: string) => {
        for (const entry of environmentPools.values())
            if (entry.draining) return;
        for (const [name, entry] of environmentPools) {
            if (name === exclude) continue;
            entry.draining = true;
            return;
        }
    };
    async function evictIdleForSlots(needed: number): Promise<void> {
        if (evicting) {
            await evicting;
            return;
        }
        const run = async () => {
            const victims: [string, PoolEntry][] = [];
            let planned = 0;
            for (const [name, entry] of environmentPools) {
                if (
                    usedEnvironmentSlots - planned + needed <=
                    maxEnvironmentSlots
                )
                    break;
                if (entry.active > 0) continue;
                environmentPools.delete(name);
                victims.push([name, entry]);
                planned += entry.openSlots;
            }
            if (!victims.length) return;
            await Promise.all(
                victims.map(([, entry]) =>
                    entry.sql.end({ timeout: 2 }).catch(() => undefined),
                ),
            );
            usedEnvironmentSlots -= planned;
            wakeWaiters();
        };
        evicting = run().finally(() => {
            evicting = null;
        });
        await evicting;
    }
    function closeEnvironmentPoolIfIdle(databaseName: string | null): void {
        if (!databaseName) return;
        const entry = environmentPools.get(databaseName);
        if (!entry || entry.active > 0) return;
        environmentPools.delete(databaseName);
        void entry.sql
            .end({ timeout: 2 })
            .catch(() => undefined)
            .finally(() => {
                usedEnvironmentSlots -= entry.openSlots;
                wakeWaiters();
            });
    }
    async function acquireEnvironmentEntry(
        databaseName: string,
    ): Promise<PoolEntry> {
        for (;;) {
            const existing = environmentPools.get(databaseName);
            if (existing && !existing.draining) {
                if (existing.active < existing.openSlots) {
                    environmentPools.delete(databaseName);
                    environmentPools.set(databaseName, existing);
                    existing.active++;
                    return existing;
                }
                if (existing.openSlots < config.DB_POOL_SIZE) {
                    if (usedEnvironmentSlots + 1 <= maxEnvironmentSlots) {
                        environmentPools.delete(databaseName);
                        environmentPools.set(databaseName, existing);
                        existing.openSlots++;
                        usedEnvironmentSlots++;
                        existing.active++;
                        return existing;
                    }
                    if (hasIdlePool(databaseName)) {
                        await evictIdleForSlots(1);
                        continue;
                    }
                    markLruDraining(databaseName);
                    await waitForSlot();
                    continue;
                }
                await waitForSlot();
                continue;
            }
            if (!existing) {
                if (usedEnvironmentSlots + 1 <= maxEnvironmentSlots) {
                    const entry: PoolEntry = {
                        sql: createPool({
                            ...config,
                            DB_DATABASE: databaseName,
                        }),
                        active: 1,
                        openSlots: 1,
                        draining: false,
                    };
                    usedEnvironmentSlots++;
                    environmentPools.set(databaseName, entry);
                    return entry;
                }
                if (hasIdlePool()) {
                    await evictIdleForSlots(1);
                    continue;
                }
                markLruDraining();
                await waitForSlot();
                continue;
            }
            await waitForSlot();
        }
    }
    function releaseEnvironmentEntry(name: string, entry: PoolEntry): void {
        entry.active--;
        if (
            entry.active === 0 &&
            entry.draining &&
            environmentPools.get(name) === entry
        ) {
            environmentPools.delete(name);
            void entry.sql
                .end({ timeout: 2 })
                .catch(() => undefined)
                .finally(() => {
                    usedEnvironmentSlots -= entry.openSlots;
                    wakeWaiters();
                });
            return;
        }
        wakeWaiters();
    }
    async function withEnvironmentPool<T>(
        databaseName: string | null,
        work: (sql: ReturnType<typeof createPool>) => Promise<T>,
    ): Promise<T> {
        if (!databaseName) return work(pool);
        const entry = await acquireEnvironmentEntry(databaseName);
        try {
            return await work(entry.sql);
        } finally {
            releaseEnvironmentEntry(databaseName, entry);
        }
    }
    async function reserveDatabase(databaseName: string | null) {
        if (!databaseName) {
            const connection = await pool.reserve();
            return { connection, done: () => connection.release() };
        }
        const entry = await acquireEnvironmentEntry(databaseName);
        try {
            const connection = await entry.sql.reserve();
            return {
                connection,
                done: () => {
                    connection.release();
                    releaseEnvironmentEntry(databaseName, entry);
                },
            };
        } catch (error) {
            releaseEnvironmentEntry(databaseName, entry);
            throw error;
        }
    }
    const reserveFor = (route: EnvironmentRoute | null) =>
        reserveDatabase(route?.database_name ?? null);
    const sso = config.sso
        ? new Sso(config.sso, config, pool, withEnvironmentPool)
        : null;
    const json = (status: number, body: object) =>
        Response.json(body, {
            status,
            headers: { 'Cache-Control': 'no-cache, private' },
        });
    // Domain dasar tanpa nama tenant hanya melayani dua alamat yang didaftarkan di penyedia SSO. Request lain ke sana
    // diperlakukan seperti alamat yang tidak dikenal.
    async function serveBaseHost(
        request: Request,
        pathname: string,
    ): Promise<Response | null> {
        if (!sso) return null;
        try {
            if (pathname === '/sso/callback' && request.method === 'GET')
                return await sso.callback(request);
            if (
                pathname === '/sso/backchannel-logout' &&
                request.method === 'POST'
            )
                return await sso.backchannelLogout(request);
        } catch (error) {
            reportError(error, { method: request.method, path: pathname });
            return json(500, { message: 'Server Error' });
        }
        return null;
    }
    // Alamat di bawah domain dasar yang tidak menunjuk lingkungan tercatat dijawab 404, begitu pula alamat lain saat
    // domain dasar diisi, supaya tidak ada request yang jatuh ke database runtime tanpa tenant.
    const routeCacheTtlMs = 5_000;
    const routeCache = new Map<
        string,
        { route: EnvironmentRoute; expiresAt: number }
    >();
    async function resolve(
        request: Request,
        pathname: string,
    ): Promise<EnvironmentRoute | null | 'not-found'> {
        let hostHeader =
            request.headers.get('host') ?? new URL(request.url).host;
        if (pathname === '/api/v1/mcp') {
            const claims = verifyMcpToken(
                config.key,
                request.headers.get('authorization'),
            );
            if (claims?.host) hostHeader = claims.host;
        }
        const address = parseAddress(hostHeader, config.BASE_DOMAIN);
        switch (address.kind) {
            case 'unrouted':
                return config.BASE_DOMAIN ? 'not-found' : null;
            case 'base':
                return 'not-found';
            case 'unknown':
                return 'not-found';
            case 'environment': {
                const key = `${address.tenantSlug}:${address.environment}`;
                const now = Date.now();
                const cached = routeCache.get(key);
                if (cached && cached.expiresAt > now) return cached.route;
                const found = await findRoute(
                    pool,
                    address.tenantSlug,
                    address.environment,
                );
                if (found) {
                    const previous = cached?.route.database_name ?? null;
                    routeCache.set(key, {
                        route: found,
                        expiresAt: now + routeCacheTtlMs,
                    });
                    if (previous && previous !== found.database_name) {
                        const stillReferenced = [...routeCache.values()].some(
                            (entry) =>
                                entry.expiresAt > now &&
                                entry.route.database_name === previous,
                        );
                        if (!stillReferenced)
                            closeEnvironmentPoolIfIdle(previous);
                    }
                    return found;
                }
                routeCache.delete(key);
                if (cached) {
                    const stillReferenced = [...routeCache.values()].some(
                        (entry) =>
                            entry.expiresAt > now &&
                            entry.route.database_name ===
                                cached.route.database_name,
                    );
                    if (!stillReferenced)
                        closeEnvironmentPoolIfIdle(cached.route.database_name);
                }
                return 'not-found';
            }
            default: {
                const unknown: never = address;
                throw new Error(`Alamat tidak dikenal: ${String(unknown)}`);
            }
        }
    }
    const valkey = valkeySessions(config);
    const storage = createObjectStorage(config.storage);
    const client = clientBuild(config.CLIENT_DIR);
    const handler = new OpenAPIHandler(router, {
        customErrorResponseBodyEncoder: (error): unknown =>
            error.data ?? { message: error.message },
    });
    return {
        async handle(
            request: Request,
            clientAddress: string,
        ): Promise<Response> {
            const requestUrl = new URL(request.url);
            const { pathname } = requestUrl;
            if (pathname === '/api/v1/ai/health' && request.method === 'GET') {
                return handleAiHealthRequest();
            }
            const ssoPath = pathname.startsWith('/sso/');
            if (ssoPath) {
                // SSO yang tidak disetel tidak punya satu pun alamat /sso/*.
                if (!sso) return json(404, { message: 'Not Found' });
                const host = parseAddress(
                    request.headers.get('host') ?? new URL(request.url).host,
                    config.BASE_DOMAIN,
                );
                if (host.kind === 'base')
                    return (
                        (await serveBaseHost(request, pathname)) ??
                        json(404, { message: 'Not Found' })
                    );
            }
            // Berkas build dan dokumen layar tidak membuka sesi maupun koneksi database.
            const served = await client.serve(request);
            if (served) return served;
            let environment: EnvironmentRoute | null;
            try {
                const resolved = await resolve(request, pathname);
                // Pesan ini sampai ke layar "Ruang kerja belum dapat dibuka"; ia menyebut penyebab yang paling sering,
                // yaitu alamat tanpa nama tenant di depannya, tanpa membocorkan tenant mana yang ada.
                if (resolved === 'not-found')
                    return Response.json(
                        { message: UNKNOWN_ADDRESS_MESSAGE },
                        {
                            status: 404,
                            headers: { 'Cache-Control': 'no-cache, private' },
                        },
                    );
                environment = resolved;
            } catch (error) {
                reportError(error, {
                    method: request.method,
                    path: new URL(request.url).pathname,
                });
                return Response.json(
                    { message: 'Server Error' },
                    {
                        status: 500,
                        headers: { 'Cache-Control': 'no-cache, private' },
                    },
                );
            }
            const lease = await reserveFor(environment);
            const { connection } = lease;
            const db = new Database(
                connection,
                config.TRACE_FILE,
                requestCorrelationId(request),
            );
            const activeDatabaseName =
                environment?.database_name ?? config.DB_DATABASE;
            const useSeparateReferenceDb =
                Boolean(config.REFERENCE_DB_DATABASE) &&
                config.REFERENCE_DB_DATABASE !== activeDatabaseName;
            const referenceLease = useSeparateReferenceDb
                ? await reserveDatabase(config.REFERENCE_DB_DATABASE ?? null)
                : null;
            const referenceDb = referenceLease
                ? new Database(
                      referenceLease.connection,
                      config.TRACE_FILE,
                      requestCorrelationId(request),
                  )
                : db;
            let session: Session | undefined;
            let released = false;
            let savedCookies: string[] | undefined;
            const releaseConnection = async (saveSession: boolean) => {
                if (released) return;
                released = true;
                try {
                    if (saveSession && session)
                        savedCookies = await session.save();
                } finally {
                    try {
                        await db.actor(null);
                    } finally {
                        lease.done();
                        referenceLease?.done();
                    }
                }
            };
            const releaseDb = () => releaseConnection(true);
            let response: Response;
            try {
                if (pathname === '/api/v1/mcp') {
                    response = await mcpTools.handle(request, db, referenceDb, {
                        signingKey: config.key,
                        expectedTenantId: environment?.tenant_id ?? null,
                    });
                } else {
                    session = await Session.open(
                        db,
                        config,
                        request,
                        clientAddress,
                        valkey,
                        environment,
                    );
                    if (pathname.startsWith('/api/v1/ai/')) {
                        response = await handleAiProxyRequest(
                            request,
                            requestUrl,
                            db,
                            session,
                            environment,
                            mcpTools.permissionCodes(),
                        );
                        for (const [name, value] of Object.entries(
                            session.responseHeaders,
                        ))
                            response.headers.set(name, value);
                        for (const cookie of await session.save())
                            response.headers.append('Set-Cookie', cookie);
                    } else {
                        const context: Context = {
                            db,
                            referenceDb,
                            session,
                            sso,
                            renderer: config.renderer,
                            storage,
                            releaseDb,
                            urlToken: createUrlTokenCodec(config.key),
                            realtime: realtimeFor(environment),
                            request,
                            appKey: config.key,
                            errorHeaders: {},
                        };
                        const ssoResponse =
                            ssoPath && sso
                                ? await sso.handleEnvironment(
                                      db,
                                      session,
                                      request,
                                  )
                                : null;
                        const result = ssoPath
                            ? { response: ssoResponse ?? undefined }
                            : await handler.handle(request, { context });
                        response =
                            result.response ??
                            Response.json(
                                { message: 'Not Found' },
                                { status: 404 },
                            );
                        for (const [name, value] of Object.entries({
                            ...session.responseHeaders,
                            ...context.errorHeaders,
                        }))
                            response.headers.set(name, value);
                        for (const cookie of savedCookies ??
                            (await session.save()))
                            response.headers.append('Set-Cookie', cookie);
                    }
                }
            } catch (error) {
                if (error instanceof HttpFailure) {
                    // Di luar handler hanya ValkeySessions yang melempar HttpFailure (503); lognya sudah ditulis di sana.
                    response = Response.json(error.body, {
                        status: error.status,
                        headers: error.headers,
                    });
                } else {
                    process.stderr.write(
                        JSON.stringify({
                            event: 'native-session-failed',
                            error:
                                error instanceof Error
                                    ? error.name
                                    : typeof error,
                            code: sqlErrorCode(error),
                            message:
                                error instanceof Error
                                    ? error.message
                                    : undefined,
                        }) + '\n',
                    );
                    reportError(error, {
                        method: request.method,
                        path: new URL(request.url).pathname,
                    });
                    response = Response.json(
                        { message: 'Server Error' },
                        { status: 500 },
                    );
                }
            } finally {
                await releaseConnection(false);
            }
            if (!response.headers.has('Cache-Control')) {
                response.headers.set('Cache-Control', 'no-cache, private');
            }
            response.headers.set(correlationHeader, db.correlationId);
            return response;
        },
        close: async () => {
            valkey?.close();
            await Promise.all([
                defaultRealtime.close(),
                ...[...environmentRealtime.values()].map(async (entry) => {
                    await entry.hub.close();
                    await entry.sql.end({ timeout: 2 });
                }),
            ]);
            await Promise.all([
                pool.end(),
                ...[...environmentPools.values()].map((entry) =>
                    entry.sql.end(),
                ),
            ]);
        },
    };
}

if (import.meta.main) {
    const config = loadConfig();
    startErrorReporting(config, 'http');
    const application = createApplication(config);
    const app = new Elysia({ aot: true, precompile: true });

    app.all(
        '*',
        async ({ request, server }) =>
            application.handle(
                request,
                server?.requestIP(request)?.address ?? '',
            ),
        { parse: 'none' },
    );
    app.listen({
        hostname: config.HOST,
        port: config.PORT,
        reusePort: true,
        // Bawaan Bun memutus koneksi sesudah 10 detik, padahal CoreERP tetap menjawab request yang lebih lambat.
        idleTimeout: 255,
    });
    process.stderr.write(
        JSON.stringify({
            event: 'listening',
            adapter: 'elysia-orpc',
            host: config.HOST,
            port: app.server?.port,
        }) + '\n',
    );
    const shutdown = async () => {
        await app.stop();
        await application.close();
        await flushErrorReporting();
    };
    process.on('SIGTERM', () => void shutdown());
    process.on('SIGINT', () => void shutdown());
}
