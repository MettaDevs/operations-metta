import { z } from 'zod';
import {
    abort,
    base,
    ok,
    recordInput,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    CreateObservationInput,
    sidebarPageQuerySchema,
    UpdateCkgInput,
    UpdateIlpInput,
} from './sidebar.schema.ts';
import { ExaminationSidebar } from './sidebar.service.ts';

async function openSidebar(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new ExaminationSidebar(context.db, workspace),
    };
}

function resolveDestinationId(
    context: Context,
    tenantId: string,
    rawId: string,
): string {
    if (!rawId.startsWith('rm_')) return rawId;
    const decoded = context.urlToken.decode(rawId, {
        tenantId,
        resource: 'examination',
    });
    if (!decoded) abort(404, 'Not Found');
    return decoded;
}

export function sidebarRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination/destinations/{id}/sidebar`;
    const route = (method: 'GET' | 'PUT' | 'POST', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    const pagedInput = recordInput.extend({
        query: z.custom<z.input<typeof sidebarPageQuerySchema>>(),
    });
    return {
        healthcareExaminationSidebar: route('GET')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(context);
                return ok(
                    await service.overview(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                    ),
                );
            }),
        healthcareExaminationSidebarPatientHistory: route(
            'GET',
            '/patient-history',
        )
            .input(pagedInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(context);
                return ok(
                    await service.patientHistory(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
        healthcareExaminationSidebarSpecialDiseases: route(
            'GET',
            '/special-diseases',
        )
            .input(pagedInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(context);
                return ok(
                    await service.specialDiseases(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
        healthcareExaminationSidebarScreenings: route('GET', '/screenings')
            .input(pagedInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(context);
                return ok(
                    await service.screenings(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
        healthcareExaminationSidebarUpdateIlp: route('PUT', '/ilp')
            .input(recordInput.extend({ body: z.custom<UpdateIlpInput>() }))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(
                    context,
                    input.body,
                );
                return ok(
                    await service.updateIlp(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareExaminationSidebarUpdateCkg: route('PUT', '/ckg')
            .input(recordInput.extend({ body: z.custom<UpdateCkgInput>() }))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(
                    context,
                    input.body,
                );
                return ok(
                    await service.updateCkg(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareExaminationSidebarCreateObservation: route(
            'POST',
            '/observations',
        )
            .input(
                recordInput.extend({
                    body: z.custom<CreateObservationInput>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openSidebar(
                    context,
                    input.body,
                );
                return {
                    status: 201 as const,
                    headers: {},
                    body: await service.createObservation(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                };
            }),
    };
}
