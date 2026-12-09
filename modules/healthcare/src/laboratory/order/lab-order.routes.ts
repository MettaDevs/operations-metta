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
    labCatalogQuerySchema,
    labOrderAddItemsInputSchema,
    labOrderCancelInputSchema,
    labOrderCancelItemInputSchema,
    labOrderCreateInputSchema,
    labOrderQueueQuerySchema,
    labOrderSaveInputSchema,
    labSpecimenInputSchema,
} from './lab-order.schema.ts';
import { LabOrders } from './lab-order.service.ts';

async function labOrders(context: Context, body?: unknown) {
    return new LabOrders(context.db, await moduleWorkspace(context, body));
}

export function labOrderRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/laboratory`;
    const route = (
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        suffix = '',
    ) =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });

    return {
        healthcareLabCatalog: route('GET', '/catalog')
            .input(typedQuery<z.input<typeof labCatalogQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await labOrders(context)
                    ).catalog(new URL(context.request.url).searchParams),
                ),
            ),
        healthcareLabMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await labOrders(context)).metadata()),
        ),
        healthcareLabOrderQueue: route('GET', '/orders')
            .input(typedQuery<z.input<typeof labOrderQueueQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await labOrders(context)
                    ).queue(new URL(context.request.url).searchParams),
                ),
            ),
        healthcareLabVisitOrders: route('GET', '/visits/{visitId}/orders')
            .input(z.object({ params: z.object({ visitId: z.string() }) }))
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context)
                    ).listByVisit(input.params.visitId),
                ),
            ),
        healthcareLabOrderShow: route('GET', '/orders/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) =>
                ok(await (await labOrders(context)).show(input.params.id)),
            ),
        healthcareLabOrderCreate: route('POST', '/orders')
            .input(typedBody<z.input<typeof labOrderCreateInputSchema>>())
            .handler(async ({ context, input }) =>
                (await labOrders(context, input.body)).create(input.body),
            ),
        healthcareLabOrderStart: route('POST', '/orders/{id}/start')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).start(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabOrderSave: route('PUT', '/orders/{id}/results')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<z.input<typeof labOrderSaveInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).saveResults(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabOrderComplete: route('POST', '/orders/{id}/complete')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<z.input<typeof labOrderSaveInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).complete(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabOrderSendCharges: route(
            'POST',
            '/orders/{id}/send-charges',
        )
            .input(recordInput)
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context)
                    ).sendCharges(input.params.id),
                ),
            ),
        healthcareLabOrderAddItems: route('POST', '/orders/{id}/items')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<
                        z.input<typeof labOrderAddItemsInputSchema>
                    >(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).addItems(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabOrderCancelItem: route('POST', '/orders/{id}/cancel-item')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<
                        z.input<typeof labOrderCancelItemInputSchema>
                    >(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).cancelItem(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabOrderCancel: route('POST', '/orders/{id}/cancel')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<z.input<typeof labOrderCancelInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).cancelOrder(context.request, input.params.id, input.body),
                ),
            ),
        healthcareLabSpecimenCreate: route('POST', '/orders/{id}/specimens')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<z.input<typeof labSpecimenInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await labOrders(context, input.body)).createSpecimen(
                    input.params.id,
                    input.body,
                ),
            ),
        healthcareLabSpecimenUpdate: route(
            'PATCH',
            '/orders/{id}/specimens/{specimenId}',
        )
            .input(
                z.object({
                    params: z.object({
                        id: z.string(),
                        specimenId: z.string(),
                    }),
                    body: z.custom<z.input<typeof labSpecimenInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).updateSpecimen(
                        context.request,
                        input.params.id,
                        input.params.specimenId,
                        input.body,
                    ),
                ),
            ),
        healthcareLabSpecimenDelete: route(
            'DELETE',
            '/orders/{id}/specimens/{specimenId}',
        )
            .input(
                z.object({
                    params: z.object({
                        id: z.string(),
                        specimenId: z.string(),
                    }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await labOrders(context, input.body)
                    ).deleteSpecimen(
                        context.request,
                        input.params.id,
                        input.params.specimenId,
                        input.body,
                    ),
                ),
            ),
    };
}
