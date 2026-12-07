import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { RedisClient } from 'bun';
import { Elysia } from 'elysia';
import type { z } from 'zod';
import { assetManagementRoutes } from '../modules/asset-management/src/index.ts';
import {
    healthcareMcpTools,
    healthcareRoutes,
    registerHealthcareEventHandlers,
} from '../modules/healthcare/src/index.ts';
import {
    drugLabelReport,
    otcSaleNoteReport,
    pharmacyRoutes,
    registerPharmacyEventHandlers,
} from '../modules/pharmacy/src/index.ts';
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
import { RealtimeHub } from './platform/realtime/index.ts';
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
    vendorPaymentReport,
} from './foundation/purchasing/index.ts';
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

registerOrganizationDefaults();
registerPharmacyEventHandlers();
registerHealthcareEventHandlers();
registerBillingEventHandlers();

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

// Semua dokumen cetak dan laporan, dirakit dari laporan yang di-export Core dan module. Laporan yang salah bentuk
// menggagalkan proses saat mulai.
export const reports = reportCatalog([
    paymentReceiptReport,
    drugLabelReport,
    otcSaleNoteReport,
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
    ...numberSequenceRoutes(),
    ...dataSharingRoutes(),
    ...calendarRoutes(),
    ...inventoryRoutes(),
    ...purchasingRoutes(),
    ...pricingRoutes(),
    ...billingRoutes(),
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
    // Pool database runtime: peta alamat, dan data lingkungan yang memakai database bersama. Lingkungan dengan
    // database sendiri mendapat pool-nya saat pertama kali dibuka.
    const pool = createPool(config);
    const environmentPools = new Map<string, ReturnType<typeof createPool>>();
    const defaultRealtime = new RealtimeHub(pool);
    const environmentRealtime = new Map<string, RealtimeHub>();
    function poolForDatabase(databaseName: string | null) {
        if (!databaseName) return pool;
        let environmentPool = environmentPools.get(databaseName);
        if (!environmentPool) {
            environmentPool = createPool({
                ...config,
                DB_DATABASE: databaseName,
            });
            environmentPools.set(databaseName, environmentPool);
        }
        return environmentPool;
    }
    const poolFor = (route: EnvironmentRoute | null) =>
        poolForDatabase(route?.database_name ?? null);
    function realtimeFor(route: EnvironmentRoute | null): RealtimeHub {
        const databaseName = route?.database_name ?? null;
        if (!databaseName) return defaultRealtime;
        let hub = environmentRealtime.get(databaseName);
        if (!hub) {
            hub = new RealtimeHub(poolForDatabase(databaseName));
            environmentRealtime.set(databaseName, hub);
        }
        return hub;
    }
    const sso = config.sso
        ? new Sso(config.sso, config, pool, poolForDatabase)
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
            case 'environment':
                return (
                    (await findRoute(
                        pool,
                        address.tenantSlug,
                        address.environment,
                    )) ?? 'not-found'
                );
            default: {
                const unknown: never = address;
                throw new Error(`Alamat tidak dikenal: ${String(unknown)}`);
            }
        }
    }
    const valkey = valkeySessions(config);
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
            const connection = await poolFor(environment).reserve();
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
            const referenceConnection = useSeparateReferenceDb
                ? await poolForDatabase(
                      config.REFERENCE_DB_DATABASE ?? null,
                  ).reserve()
                : null;
            const referenceDb = referenceConnection
                ? new Database(
                      referenceConnection,
                      config.TRACE_FILE,
                      requestCorrelationId(request),
                  )
                : db;
            let session: Session | undefined;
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
                            urlToken: createUrlTokenCodec(config.key),
                            realtime: realtimeFor(environment),
                            request,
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
                        for (const cookie of await session.save())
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
                await db.actor(null);
                connection.release();
                referenceConnection?.release();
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
                ...[...environmentRealtime.values()].map((hub) => hub.close()),
            ]);
            await Promise.all([
                pool.end(),
                ...[...environmentPools.values()].map((environmentPool) =>
                    environmentPool.end(),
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
