import { z } from 'zod';
import {
    base,
    ok,
    recordInput,
    type Context,
    type listParametersSchema,
} from '@core/platform/http/index.ts';
import {
    parseIdempotencyKey,
    withIdempotency,
} from '@core/platform/idempotency/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    MedicalRecordInput,
    PrescriptionSendInput,
} from './medical-record.schema.ts';
import { MedicalRecords } from './medical-record.service.ts';

type MedicalRecordSaveBody = Awaited<ReturnType<MedicalRecords['save']>>;
const medicalRecordSaveReplaySchema = z.custom<MedicalRecordSaveBody>(
    (raw) =>
        typeof raw === 'object' &&
        raw !== null &&
        'data' in raw &&
        'context' in raw,
);

async function records(context: Context, body?: unknown) {
    return new MedicalRecords(
        context.db,
        await moduleWorkspace(context, body),
        context.referenceDb,
    );
}

// Isi tab Rekam Medis satu tujuan kunjungan di halaman pemeriksaan: data acuan, baca, dan Simpan.
export function medicalRecordRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination`;
    const route = (method: 'GET' | 'PUT' | 'POST', suffix: string) =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcareMedicalRecordMetadata: route(
            'GET',
            '/medical-record/metadata',
        ).handler(async ({ context }) =>
            ok(await (await records(context)).metadata()),
        ),
        healthcareMedicalRecordShow: route(
            'GET',
            '/destinations/{id}/medical-record',
        )
            .input(recordInput)
            .handler(async ({ context, input }) =>
                ok(await (await records(context)).show(input.params.id)),
            ),
        healthcareDiagnosisHistory: route(
            'GET',
            '/destinations/{id}/diagnosis-history',
        )
            .input(
                recordInput.extend({
                    query: z.custom<z.input<typeof listParametersSchema>>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await records(context)
                    ).diagnosisHistory(
                        input.params.id,
                        new URL(context.request.url).searchParams,
                    ),
                ),
            ),
        healthcareProcedureTariff: route(
            'GET',
            '/destinations/{id}/procedure-tariff',
        )
            .input(
                recordInput.extend({
                    query: z.custom<{ procedure_id: string }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await records(context)
                    ).procedureTariff(
                        input.params.id,
                        new URL(context.request.url).searchParams.get(
                            'procedure_id',
                        ) ?? '',
                    ),
                ),
            ),
        healthcareMedicalRecordSave: route(
            'PUT',
            '/destinations/{id}/medical-record',
        )
            .input(
                recordInput.extend({
                    body: z.custom<MedicalRecordInput>(),
                    headers: z
                        .object({ 'idempotency-key': z.string().optional() })
                        .optional(),
                }),
            )
            .handler(async ({ context, input }) => {
                const workspace = await moduleWorkspace(context, input.body);
                const service = new MedicalRecords(
                    context.db,
                    workspace,
                    context.referenceDb,
                );
                const key = parseIdempotencyKey(context.request);
                const result = await withIdempotency(
                    context.db,
                    {
                        tenantId: workspace.tenantId,
                        actorId: workspace.userId,
                        key,
                        method: 'PUT',
                        path: new URL(context.request.url).pathname,
                        payload: input.body,
                    },
                    () => service.save(input.params.id, input.body),
                    (raw) => medicalRecordSaveReplaySchema.parse(raw),
                );
                return {
                    status: 200 as const,
                    headers: result.headers,
                    body: result.body,
                };
            }),
        healthcarePrescriptionSend: route(
            'POST',
            '/destinations/{id}/prescriptions/send',
        )
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<PrescriptionSendInput>(),
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await records(context, input.body)
                    ).sendPrescription(input.params.id, input.body),
                ),
            ),
    };
}
