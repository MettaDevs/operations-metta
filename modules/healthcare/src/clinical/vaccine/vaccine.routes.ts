import { z } from 'zod';
import {
    base,
    ok,
    recordInput,
    typedBody,
    typedQuery,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    vaccineCategoryListQuerySchema,
    vaccineInputSchema,
    vaccineListQuerySchema,
} from './vaccine.schema.ts';
import { Vaccines } from './vaccine.service.ts';

type Input = z.input<typeof vaccineInputSchema>;

async function vaccines(context: Context, body?: unknown) {
    return new Vaccines(context.db, await moduleWorkspace(context, body));
}

export function vaccineRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/vaccines`;
    const route = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcareVaccineCategories: route('GET', '/categories')
            .input(typedQuery<z.input<typeof vaccineCategoryListQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await vaccines(context)
                    ).categories(new URL(context.request.url).searchParams),
                ),
            ),
        healthcareVaccineMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await vaccines(context)).metadata()),
        ),
        healthcareVaccineList: route('GET')
            .input(typedQuery<z.input<typeof vaccineListQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await vaccines(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        healthcareVaccineShow: route('GET', '/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) =>
                ok(await (await vaccines(context)).show(input.params.id)),
            ),
        healthcareVaccineCreate: route('POST')
            .input(typedBody<Input>())
            .handler(async ({ context, input }) =>
                (await vaccines(context, input.body)).create(input.body),
            ),
        healthcareVaccineUpdate: route('PUT', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await vaccines(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        healthcareVaccineDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await vaccines(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
