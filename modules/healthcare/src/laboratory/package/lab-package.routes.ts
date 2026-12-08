import { z } from 'zod';
import {
    base,
    ok,
    typedBody,
    typedQuery,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    labPackageInputSchema,
    labPackageListQuerySchema,
} from './lab-package.schema.ts';
import { LabPackages } from './lab-package.service.ts';

type Input = z.input<typeof labPackageInputSchema>;

async function labPackages(context: Context, body?: unknown) {
    return new LabPackages(context.db, await moduleWorkspace(context, body));
}

export function labPackageRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/laboratory/packages`;
    const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });

    return {
        healthcareLabPackageMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await labPackages(context)).metadata()),
        ),
        healthcareLabPackageList: route('GET')
            .input(typedQuery<z.input<typeof labPackageListQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await labPackages(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        healthcareLabPackageCreate: route('POST')
            .input(typedBody<Input>())
            .handler(async ({ context, input }) =>
                (await labPackages(context, input.body)).create(input.body),
            ),
        healthcareLabPackageUpdate: route('PATCH', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await labPackages(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        healthcareLabPackageDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await labPackages(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
