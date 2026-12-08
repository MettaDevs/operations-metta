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
    vendorTypeInputSchema,
    vendorTypeListQuerySchema,
} from './vendor-type.schema.ts';
import { VendorTypes } from './vendor-type.service.ts';

type Input = z.input<typeof vendorTypeInputSchema>;

async function vendorTypes(context: Context, body?: unknown) {
    return new VendorTypes(context.db, await moduleWorkspace(context, body));
}

// Jenis vendor: dibaca pemegang izin lihat; tambah, ubah, dan hapus masing-masing dengan izinnya sendiri.
export function vendorTypeRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/vendor-types`;
    const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        vendorTypeMetadata: route('GET', '/metadata').handler(
            async ({ context }) => ok((await vendorTypes(context)).metadata()),
        ),
        vendorTypeList: route('GET')
            .input(typedQuery<z.input<typeof vendorTypeListQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await vendorTypes(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        vendorTypeCreate: route('POST')
            .input(typedBody<Input>())
            .handler(async ({ context, input }) =>
                (await vendorTypes(context, input.body)).create(input.body),
            ),
        vendorTypeUpdate: route('PATCH', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await vendorTypes(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        vendorTypeDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await vendorTypes(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
