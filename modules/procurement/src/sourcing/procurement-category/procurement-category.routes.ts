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
    procurementCategoryInputSchema,
    procurementCategoryListQuerySchema,
} from './procurement-category.schema.ts';
import { ProcurementCategories } from './procurement-category.service.ts';

type Input = z.input<typeof procurementCategoryInputSchema>;

async function categories(context: Context, body?: unknown) {
    return new ProcurementCategories(
        context.db,
        await moduleWorkspace(context, body),
    );
}

// Kategori pengadaan: dibaca pemegang izin lihat; tambah, ubah, dan hapus masing-masing dengan izinnya sendiri.
export function procurementCategoryRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/procurement-categories`;
    const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        procurementCategoryMetadata: route('GET', '/metadata').handler(
            async ({ context }) => ok((await categories(context)).metadata()),
        ),
        procurementCategoryList: route('GET')
            .input(
                typedQuery<
                    z.input<typeof procurementCategoryListQuerySchema>
                >(),
            )
            .handler(async ({ context }) =>
                ok(
                    await (
                        await categories(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        procurementCategoryCreate: route('POST')
            .input(typedBody<Input>())
            .handler(async ({ context, input }) =>
                (await categories(context, input.body)).create(input.body),
            ),
        procurementCategoryUpdate: route('PATCH', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await categories(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        procurementCategoryDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await categories(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
