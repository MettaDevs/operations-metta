import { z } from 'zod';
import {
    abort,
    base,
    ok,
    recordInput,
    type Context,
    type listParametersSchema,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type { cpptEntriesQuerySchema } from './cppt.schema.ts';
import { Cppts } from './cppt.service.ts';

async function openCppts(context: Context) {
    const workspace = await moduleWorkspace(context);
    return {
        workspace,
        service: new Cppts(context.db, workspace),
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

// CPPT satu pemeriksaan, daftar CPPT popup (SIMPUS dan RME eksternal), dan Riwayat kunjungan pasiennya.
export function cpptRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination/destinations/{id}`;
    const route = (suffix: string) =>
        base.route({
            method: 'GET',
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcareCppt: route('/cppt')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openCppts(context);
                return ok(
                    await service.show(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                    ),
                );
            }),
        healthcareCpptPopup: route('/cppt/entries')
            .input(
                recordInput.extend({
                    query: z.custom<z.input<typeof cpptEntriesQuerySchema>>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openCppts(context);
                return ok(
                    await service.entries(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
        healthcareVisitHistory: route('/visit-history')
            .input(
                recordInput.extend({
                    query: z.custom<z.input<typeof listParametersSchema>>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openCppts(context);
                return ok(
                    await service.history(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
    };
}
