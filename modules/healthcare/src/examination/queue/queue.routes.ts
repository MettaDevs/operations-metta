import { z } from 'zod';
import {
    abort,
    base,
    ok,
    recordInput,
    typedBody,
    typedQuery,
    type Context,
} from '@core/platform/http/index.ts';
import { sseStreamResponse } from '@core/platform/realtime/index.ts';
import { scheduleTenantClinicPatternsRefresh } from '../../clinical/clinic-patterns/clinic-patterns.service.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    callInputSchema,
    callNextInputSchema,
    QueueEntry,
    queueListQuerySchema,
    startInputSchema,
} from './queue.schema.ts';
import { ExaminationQueue } from './queue.service.ts';
import type { QueueAction } from './queue.statuses.ts';

async function openQueue(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new ExaminationQueue(context.db, workspace),
    };
}

function withUrlToken(
    context: Context,
    tenantId: string,
    entry: QueueEntry,
): QueueEntry & { url_token: string } {
    return {
        ...entry,
        url_token: context.urlToken.encode({
            tenantId,
            resource: 'examination',
            id: entry.id,
        }),
    };
}

function resolveExaminationId(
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

// Antrean poli: data layar, daftar hari ini dengan penghitung status, panggil berikutnya, dan tindakan per tujuan.
export function examinationQueueRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination`;
    const route = (method: 'GET' | 'POST', suffix: string) =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    const action = (suffix: string, name: QueueAction) =>
        route('POST', `/destinations/{id}/${suffix}`)
            .input(recordInput.extend({ body: z.unknown().optional() }))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(
                    context,
                    input.body,
                );
                const result = await service.act(
                    resolveExaminationId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    name,
                    input.body,
                );
                if (name === 'selesai_periksa') {
                    scheduleTenantClinicPatternsRefresh(
                        context.db,
                        workspace.tenantId,
                    );
                }
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            });
    return {
        healthcareExaminationMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await openQueue(context)).service.metadata()),
        ),
        healthcareExaminationQueue: route('GET', '/queue')
            .input(typedQuery<z.input<typeof queueListQuerySchema>>())
            .handler(async ({ context }) => {
                const { workspace, service } = await openQueue(context);
                const listed = await service.list(
                    new URL(context.request.url).searchParams,
                );
                return ok({
                    ...listed,
                    data: listed.data.map((entry) =>
                        withUrlToken(context, workspace.tenantId, entry),
                    ),
                    current: listed.current
                        ? withUrlToken(
                              context,
                              workspace.tenantId,
                              listed.current,
                          )
                        : null,
                });
            }),
        healthcareExaminationQueueStream: route('GET', '/queue/stream')
            .input(typedQuery<z.input<typeof queueListQuerySchema>>())
            .handler(async ({ context }) => {
                const { service } = await openQueue(context);
                const accept = await service.streamFilter(
                    new URL(context.request.url).searchParams,
                );
                return sseStreamResponse({
                    request: context.request,
                    hub: context.realtime,
                    accept,
                    serialize: (event) => ({
                        event: 'queue-changed',
                        data: {
                            section_id: event.section_id ?? null,
                            date: event.date ?? null,
                        },
                    }),
                });
            }),
        healthcareExaminationCallNext: route('POST', '/queue/call-next')
            .input(typedBody<z.input<typeof callNextInputSchema>>())
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(
                    context,
                    input.body,
                );
                const result = await service.callNext(input.body);
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            }),
        healthcareExaminationShow: route('GET', '/destinations/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(context);
                const result = await service.show(
                    resolveExaminationId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                );
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            }),
        // Alamat lama halaman pemeriksaan: NoReg lalu kode section (dipakai pengalihan ke token terenkripsi).
        healthcareExaminationFind: route(
            'GET',
            '/visits/{registrationNumber}/sections/{sectionCode}',
        )
            .input(
                z.object({
                    params: z.object({
                        registrationNumber: z.string(),
                        sectionCode: z.string(),
                    }),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(context);
                const result = await service.find(
                    input.params.registrationNumber,
                    input.params.sectionCode,
                );
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            }),
        healthcareExaminationCall: route('POST', '/destinations/{id}/call')
            .input(
                recordInput.extend({
                    body: z.custom<z.input<typeof callInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(
                    context,
                    input.body,
                );
                const result = await service.act(
                    resolveExaminationId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    'panggil',
                    input.body,
                );
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            }),
        healthcareExaminationRecall: action('recall', 'panggil_ulang'),
        healthcareExaminationSkip: action('skip', 'lewati'),
        healthcareExaminationNoShow: action('no-show', 'tidak_datang'),
        healthcareExaminationStart: route('POST', '/destinations/{id}/start')
            .input(
                recordInput.extend({
                    body: z.custom<z.input<typeof startInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openQueue(
                    context,
                    input.body,
                );
                const result = await service.act(
                    resolveExaminationId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    'mulai_periksa',
                    input.body,
                );
                return ok({
                    data: withUrlToken(
                        context,
                        workspace.tenantId,
                        result.data,
                    ),
                });
            }),
        healthcareExaminationFinish: action('finish', 'selesai_periksa'),
    };
}
