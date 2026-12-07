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
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    visitCancelInputSchema,
    visitClassificationQuerySchema,
    visitInputSchema,
    visitListQuerySchema,
} from './visit.schema.ts';
import { Visits } from './visit.service.ts';

async function openVisits(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new Visits(context.db, workspace),
    };
}

function withVisitToken<T extends { id: string }>(
    context: Context,
    tenantId: string,
    row: T,
): T & { url_token: string } {
    return {
        ...row,
        url_token: context.urlToken.encode({
            tenantId,
            resource: 'visit',
            id: row.id,
        }),
    };
}

function resolveVisitId(
    context: Context,
    tenantId: string,
    rawId: string,
): string {
    if (!rawId.startsWith('rg_')) return rawId;
    const decoded = context.urlToken.decode(rawId, {
        tenantId,
        resource: 'visit',
    });
    if (!decoded) abort(404, 'Not Found');
    return decoded;
}

// Pendaftaran kunjungan: data form, daftar dengan penghitung status, detail, daftarkan, dan batalkan.
export function visitRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/visits`;
    const route = (method: 'GET' | 'POST', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcareVisitMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await openVisits(context)).service.metadata()),
        ),
        // Siklus hidup dan klaster yang akan dicatat untuk pasien, dan apakah status hamil perlu ditanyakan.
        healthcareVisitClassification: route('GET', '/classification')
            .input(typedQuery<z.input<typeof visitClassificationQuerySchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await openVisits(context)
                    ).service.classification(
                        new URL(context.request.url).searchParams,
                    ),
                ),
            ),
        healthcareVisitList: route('GET')
            .input(typedQuery<z.input<typeof visitListQuerySchema>>())
            .handler(async ({ context }) => {
                const { workspace, service } = await openVisits(context);
                const listed = await service.list(
                    new URL(context.request.url).searchParams,
                );
                return ok({
                    ...listed,
                    data: listed.data.map((row) =>
                        withVisitToken(context, workspace.tenantId, row),
                    ),
                });
            }),
        healthcareVisitShow: route('GET', '/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openVisits(context);
                const shown = await service.show(
                    resolveVisitId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                );
                return ok({
                    data: withVisitToken(
                        context,
                        workspace.tenantId,
                        shown.data,
                    ),
                });
            }),
        // Layar mengirim Idempotency-Key per isian, jadi simpan ulang setelah jaringan putus tidak mendaftarkan dua kali.
        healthcareVisitCreate: route('POST')
            .input(
                typedBody<z.input<typeof visitInputSchema>>().extend({
                    headers: z
                        .object({ 'idempotency-key': z.string().optional() })
                        .optional(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openVisits(
                    context,
                    input.body,
                );
                const created = await service.create(
                    context.request,
                    input.body,
                );
                return {
                    ...created,
                    body: {
                        ...created.body,
                        data: withVisitToken(
                            context,
                            workspace.tenantId,
                            created.body.data,
                        ),
                    },
                };
            }),
        healthcareVisitCancel: route('POST', '/{id}/cancel')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<z.input<typeof visitCancelInputSchema>>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openVisits(
                    context,
                    input.body,
                );
                const cancelled = await service.cancel(
                    context.request,
                    resolveVisitId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    input.body,
                );
                return {
                    ...cancelled,
                    body: {
                        ...cancelled.body,
                        data: withVisitToken(
                            context,
                            workspace.tenantId,
                            cancelled.body.data,
                        ),
                    },
                };
            }),
    };
}
