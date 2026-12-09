import { z } from 'zod';
import { base, ok, type Context } from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type { PrescriptionReviewInput } from './prescription-review.schema.ts';
import { PrescriptionReviews } from './prescription-review.service.ts';

async function reviews(context: Context, body?: unknown) {
    return new PrescriptionReviews(
        context.db,
        await moduleWorkspace(context, body),
    );
}

export function prescriptionReviewRoutes() {
    const root: `/${string}` = `/api/modules/${moduleId}/v1`;
    const route = (method: 'GET' | 'PUT', path: string) =>
        base.route({
            method,
            path: `${root}${path}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    const path = '/prescriptions/{id}/review';
    return {
        pharmacyPrescriptionReviewShow: route('GET', path)
            .input(z.object({ params: z.object({ id: z.string() }) }))
            .handler(async ({ context, input }) =>
                ok(await (await reviews(context)).show(input.params.id)),
            ),
        pharmacyPrescriptionReviewSave: route('PUT', path)
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<PrescriptionReviewInput>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await reviews(context, input.body)
                    ).save(input.params.id, input.body),
                ),
            ),
    };
}
