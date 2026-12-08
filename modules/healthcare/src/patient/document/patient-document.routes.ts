import { z } from 'zod';
import {
    abort,
    base,
    ok,
    typedBody,
    typedQuery,
    type Context,
} from '@core/platform/http/index.ts';
import { databaseObjectStorage } from '@core/platform/storage/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    patientDocumentListQuerySchema,
    PatientDocumentUploadBody,
} from './patient-document.schema.ts';
import { PatientDocuments } from './patient-document.service.ts';

const patientParams = z.object({ patientId: z.string() });
const documentParams = patientParams.extend({ id: z.string() });

async function openDocuments(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new PatientDocuments(
            context.db,
            workspace,
            context.storage ?? databaseObjectStorage,
        ),
    };
}

function resolvePatientId(
    context: Context,
    tenantId: string,
    rawId: string,
): string {
    if (!rawId.startsWith('ps_')) return rawId;
    const decoded = context.urlToken.decode(rawId, {
        tenantId,
        resource: 'patient',
    });
    if (!decoded) abort(404, 'Not Found');
    return decoded;
}

// Dokumen pasien pada panel kiri pemeriksaan dan kartu pasien: daftar bertahap, unggah tervalidasi magic bytes,
// unduh/pratinjau terisolasi, dan hapus lunak berversi.
export function patientDocumentRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/patients/{patientId}/documents`;
    const route = (method: 'GET' | 'POST' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcarePatientDocumentList: route('GET')
            .input(
                typedQuery<
                    z.input<typeof patientDocumentListQuerySchema>
                >().extend({
                    params: patientParams,
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openDocuments(context);
                return ok(
                    await service.list(
                        resolvePatientId(
                            context,
                            workspace.tenantId,
                            input.params.patientId,
                        ),
                        new URL(context.request.url).searchParams,
                    ),
                );
            }),
        healthcarePatientDocumentUpload: route('POST')
            .input(
                typedBody<PatientDocumentUploadBody>().extend({
                    params: patientParams,
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openDocuments(
                    context,
                    input.body,
                );
                return {
                    status: 201 as const,
                    headers: {},
                    body: await service.upload(
                        resolvePatientId(
                            context,
                            workspace.tenantId,
                            input.params.patientId,
                        ),
                        input.body,
                    ),
                };
            }),
        healthcarePatientDocumentFile: route('GET', '/{id}/file')
            .input(
                typedQuery<{ download?: string }>().extend({
                    params: documentParams,
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openDocuments(context);
                const download = new URL(context.request.url).searchParams.get(
                    'download',
                );
                const disposition =
                    download === '1' || download === 'true'
                        ? 'attachment'
                        : 'inline';
                return service.file(
                    resolvePatientId(
                        context,
                        workspace.tenantId,
                        input.params.patientId,
                    ),
                    input.params.id,
                    disposition,
                );
            }),
        healthcarePatientDocumentDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: documentParams,
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openDocuments(
                    context,
                    input.body,
                );
                return service.destroy(
                    resolvePatientId(
                        context,
                        workspace.tenantId,
                        input.params.patientId,
                    ),
                    input.params.id,
                    input.body,
                    context.request,
                );
            }),
    };
}
