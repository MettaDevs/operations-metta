import type { z } from 'zod';
import {
    base,
    ok,
    typedBody,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type { labParameterInputSchema } from './lab-parameter.schema.ts';
import { LabParameters } from './lab-parameter.service.ts';

async function labParameters(context: Context, body?: unknown) {
    return new LabParameters(context.db, await moduleWorkspace(context, body));
}

export function labParameterRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/laboratory/parameters`;
    const route = (method: 'GET' | 'PUT') =>
        base.route({
            method,
            path,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });

    return {
        healthcareLabParameters: route('GET').handler(async ({ context }) =>
            ok(await (await labParameters(context)).show()),
        ),
        healthcareLabParametersUpdate: route('PUT')
            .input(typedBody<z.input<typeof labParameterInputSchema>>())
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labParameters(context, input.body)
                    ).update(context.request, input.body),
                ),
            ),
    };
}
