import { z } from 'zod';
import {
    abort,
    base,
    ok,
    recordInput,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type { ImmunizationSaveInput } from './immunization.schema.ts';
import { Immunizations } from './immunization.service.ts';

async function openImmunization(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new Immunizations(context.db, workspace),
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

export function immunizationRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination/destinations/{id}/immunizations`;
    const route = (method: 'GET' | 'PUT') =>
        base.route({
            method,
            path,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcareImmunizationShow: route('GET')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openImmunization(context);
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
        healthcareImmunizationSave: route('PUT')
            .input(
                recordInput.extend({ body: z.custom<ImmunizationSaveInput>() }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openImmunization(
                    context,
                    input.body,
                );
                return ok(
                    await service.save(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
    };
}
