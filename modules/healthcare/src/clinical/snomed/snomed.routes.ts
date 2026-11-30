import { z } from 'zod';
import { base, ok, type Context } from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import {
    mapClinicalDomainInputSchema,
    mapComplaintsInputSchema,
    type MapClinicalDomainInput,
    type MapComplaintsInput,
} from './snomed.schema.ts';
import {
    mapClinicalDomainDeterministically,
    mapClinicalDomainWithAi,
    mapComplaintsDeterministically,
    mapComplaintsWithAi,
    searchSnomedBodyStructures,
    searchSnomedFindings,
    searchSnomedProcedures,
    searchSnomedSubstances,
} from './snomed.service.ts';

export function snomedRoutes() {
    const basePath: `/${string}` = `/api/modules/${moduleId}/v1`;
    return {
        healthcareSnomedMapComplaints: base
            .route({
                method: 'POST',
                path: `${basePath}/examination/snomed/map-complaints`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(z.object({ body: z.custom<MapComplaintsInput>() }))
            .handler(
                async ({
                    context,
                    input,
                }: {
                    context: Context;
                    input: { body: MapComplaintsInput };
                }) => {
                    const ws = await moduleWorkspace(context, input.body);
                    ws.guard('examination', 'read');
                    const parsed = mapComplaintsInputSchema.parse(
                        input.body ?? {},
                    );
                    return ok(
                        await mapComplaintsDeterministically(
                            context.referenceDb,
                            parsed,
                            {
                                tenantDb: context.db,
                                tenantId: ws.tenantId,
                            },
                        ),
                    );
                },
            ),
        healthcareSnomedMapComplaintsAi: base
            .route({
                method: 'POST',
                path: `${basePath}/examination/snomed/map-complaints-ai`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(z.object({ body: z.custom<MapComplaintsInput>() }))
            .handler(
                async ({
                    context,
                    input,
                }: {
                    context: Context;
                    input: { body: MapComplaintsInput };
                }) => {
                    const ws = await moduleWorkspace(context, input.body);
                    ws.guard('examination', 'read');
                    const parsed = mapComplaintsInputSchema.parse(
                        input.body ?? {},
                    );
                    const requestUrl = new URL(context.request.url);
                    const requestOrigin = requestUrl.origin;
                    const environmentHost =
                        context.request.headers.get('host') ?? requestUrl.host;
                    const mcpToken = context.session.signMcpToken({
                        tenantId: ws.tenantId,
                        userId: ws.userId,
                        permissions: ['healthcare.examination.read'],
                        host: environmentHost,
                    });
                    return ok(
                        await mapComplaintsWithAi(context.referenceDb, parsed, {
                            requestOrigin,
                            tenantDb: context.db,
                            tenantId: ws.tenantId,
                            environmentId:
                                context.session.environment?.kind ??
                                'production',
                            environmentHost,
                            legalEntityId: ws.legalEntityId ?? undefined,
                            userId: ws.userId,
                            mcpToken,
                        }),
                    );
                },
            ),
        healthcareSnomedFindingSearch: base
            .route({
                method: 'GET',
                path: `${basePath}/clinical/snomed/findings`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(
                z.object({
                    query: z.custom<{ q?: string; limit?: string }>(),
                }),
            )
            .handler(async ({ context }: { context: Context }) => {
                const ws = await moduleWorkspace(context);
                ws.guard('examination', 'read');
                const sp = new URL(context.request.url).searchParams;
                const q = sp.get('q') ?? '';
                const limit = Number(sp.get('limit') ?? 8) || 8;
                return ok(
                    await searchSnomedFindings(context.referenceDb, q, limit),
                );
            }),
        healthcareSnomedSubstanceSearch: base
            .route({
                method: 'GET',
                path: `${basePath}/clinical/snomed/substances`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(
                z.object({
                    query: z.custom<{ q?: string; limit?: string }>(),
                }),
            )
            .handler(async ({ context }: { context: Context }) => {
                const ws = await moduleWorkspace(context);
                ws.guard('examination', 'read');
                const sp = new URL(context.request.url).searchParams;
                const q = sp.get('q') ?? '';
                const limit = Number(sp.get('limit') ?? 8) || 8;
                return ok(
                    await searchSnomedSubstances(context.referenceDb, q, limit),
                );
            }),
        healthcareSnomedProcedureSearch: base
            .route({
                method: 'GET',
                path: `${basePath}/clinical/snomed/procedures`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(
                z.object({
                    query: z.custom<{ q?: string; limit?: string }>(),
                }),
            )
            .handler(async ({ context }: { context: Context }) => {
                const ws = await moduleWorkspace(context);
                ws.guard('examination', 'read');
                const sp = new URL(context.request.url).searchParams;
                const q = sp.get('q') ?? '';
                const limit = Number(sp.get('limit') ?? 8) || 8;
                return ok(
                    await searchSnomedProcedures(context.referenceDb, q, limit),
                );
            }),
        healthcareSnomedBodyStructureSearch: base
            .route({
                method: 'GET',
                path: `${basePath}/clinical/snomed/body-structures`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(
                z.object({
                    query: z.custom<{ q?: string; limit?: string }>(),
                }),
            )
            .handler(async ({ context }: { context: Context }) => {
                const ws = await moduleWorkspace(context);
                ws.guard('examination', 'read');
                const sp = new URL(context.request.url).searchParams;
                const q = sp.get('q') ?? '';
                const limit = Number(sp.get('limit') ?? 8) || 8;
                return ok(
                    await searchSnomedBodyStructures(
                        context.referenceDb,
                        q,
                        limit,
                    ),
                );
            }),
        healthcareSnomedMapDomain: base
            .route({
                method: 'POST',
                path: `${basePath}/examination/snomed/map-domain`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(z.object({ body: z.custom<MapClinicalDomainInput>() }))
            .handler(
                async ({
                    context,
                    input,
                }: {
                    context: Context;
                    input: { body: MapClinicalDomainInput };
                }) => {
                    const ws = await moduleWorkspace(context, input.body);
                    ws.guard('examination', 'read');
                    const parsed = mapClinicalDomainInputSchema.parse(
                        input.body ?? {},
                    );
                    return ok(
                        await mapClinicalDomainDeterministically(
                            context.referenceDb,
                            parsed,
                            {
                                tenantDb: context.db,
                                tenantId: ws.tenantId,
                            },
                        ),
                    );
                },
            ),
        healthcareSnomedMapDomainAi: base
            .route({
                method: 'POST',
                path: `${basePath}/examination/snomed/map-domain-ai`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(z.object({ body: z.custom<MapClinicalDomainInput>() }))
            .handler(
                async ({
                    context,
                    input,
                }: {
                    context: Context;
                    input: { body: MapClinicalDomainInput };
                }) => {
                    const ws = await moduleWorkspace(context, input.body);
                    ws.guard('examination', 'read');
                    const parsed = mapClinicalDomainInputSchema.parse(
                        input.body ?? {},
                    );
                    const requestUrl = new URL(context.request.url);
                    const requestOrigin = requestUrl.origin;
                    const environmentHost =
                        context.request.headers.get('host') ?? requestUrl.host;
                    const mcpToken = context.session.signMcpToken({
                        tenantId: ws.tenantId,
                        userId: ws.userId,
                        permissions: ['healthcare.examination.read'],
                        host: environmentHost,
                    });
                    return ok(
                        await mapClinicalDomainWithAi(
                            context.referenceDb,
                            parsed,
                            {
                                requestOrigin,
                                tenantDb: context.db,
                                tenantId: ws.tenantId,
                                environmentId:
                                    context.session.environment?.kind ??
                                    'production',
                                environmentHost,
                                legalEntityId: ws.legalEntityId ?? undefined,
                                userId: ws.userId,
                                mcpToken,
                            },
                        ),
                    );
                },
            ),
    };
}
