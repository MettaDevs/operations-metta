import {
    abort,
    base,
    ok,
    recordInput,
    typedBody,
    type Context,
} from '@core/platform/http/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    KiaAncInput,
    KiaEpisodeCloseInput,
    KiaEpisodeInput,
    KiaPncInput,
} from './kia.schema.ts';
import { KiaService } from './kia.service.ts';

async function openKia(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new KiaService(context.db, workspace),
    };
}

function resolveDestinationId(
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

export function kiaRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/examination/destinations/{id}/kia`;
    const route = (method: 'GET' | 'PUT' | 'POST', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });

    return {
        healthcareKiaShow: route('GET')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(context);
                return ok(
                    await service.show(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                    ),
                );
            }),
        healthcareKiaEpisodeSave: route('PUT', '/episode')
            .input(recordInput.extend(typedBody<KiaEpisodeInput>().shape))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(
                    context,
                    input.body,
                );
                return ok(
                    await service.saveEpisode(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareKiaEpisodeNew: route('POST', '/episode/new')
            .input(recordInput.extend(typedBody<KiaEpisodeInput>().shape))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(
                    context,
                    input.body,
                );
                return ok(
                    await service.startNewEpisode(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareKiaEpisodeClose: route('POST', '/episode/close')
            .input(recordInput.extend(typedBody<KiaEpisodeCloseInput>().shape))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(
                    context,
                    input.body,
                );
                return ok(
                    await service.closeEpisode(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareKiaAncSave: route('PUT', '/anc')
            .input(recordInput.extend(typedBody<KiaAncInput>().shape))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(
                    context,
                    input.body,
                );
                return ok(
                    await service.saveAnc(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
        healthcareKiaPncSave: route('PUT', '/pnc')
            .input(recordInput.extend(typedBody<KiaPncInput>().shape))
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openKia(
                    context,
                    input.body,
                );
                return ok(
                    await service.savePnc(
                        resolveDestinationId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        input.body,
                    ),
                );
            }),
    };
}
