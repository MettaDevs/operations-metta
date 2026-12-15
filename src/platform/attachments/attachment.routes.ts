import { z } from 'zod';
import {
    abort,
    base,
    lookupId,
    ok,
    typedBody,
    typedQuery,
    type Context,
} from '../http/index.ts';
import { attachmentRecordType } from './attachment-record-types.ts';
import type {
    AttachmentArchiveBody,
    attachmentListQuerySchema,
    AttachmentUploadBody,
} from './attachment.schema.ts';
import { RecordAttachments } from './attachment.service.ts';

const recordParams = z.object({ recordType: z.string(), recordId: z.string() });
const attachmentParams = recordParams.extend({ id: z.string() });

// Record yang tidak boleh dibuka dijawab 404, sama dengan record yang tidak ada atau tabel yang tidak didaftarkan;
// boleh dibuka tetapi tidak boleh diubah dijawab 403 saat melampirkan atau mengarsipkan.
async function attachments(
    context: Context,
    params: z.infer<typeof recordParams>,
    options: { body?: unknown; change?: boolean } = {},
) {
    const type = attachmentRecordType(params.recordType);
    const recordId = lookupId(params.recordId);
    if (!type || !recordId) abort(404, 'Not Found');
    const workspace = await type.workspace(context, options.body);
    if (!(await type.canRead(context.db, workspace, recordId)))
        abort(404, 'Not Found');
    const canChange = await type.canChange(context.db, workspace, recordId);
    if (options.change && !canChange) abort(403, 'Tidak diizinkan.');
    return new RecordAttachments(
        context.db,
        context.storage ?? null,
        workspace,
        type,
        recordId,
        canChange,
    );
}

export function attachmentRoutes() {
    const path = '/api/v1/records/{recordType}/{recordId}/attachments';
    const route = (method: 'GET' | 'POST' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        attachmentList: route('GET')
            .input(
                typedQuery<z.input<typeof attachmentListQuerySchema>>().extend({
                    params: recordParams,
                }),
            )
            .handler(async ({ context, input }) =>
                ok(
                    await (
                        await attachments(context, input.params)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        attachmentUpload: route('POST')
            .input(
                typedBody<AttachmentUploadBody>().extend({
                    params: recordParams,
                }),
            )
            .handler(async ({ context, input }) =>
                (
                    await attachments(context, input.params, {
                        body: input.body,
                        change: true,
                    })
                ).upload(input.body),
            ),
        attachmentFile: route('GET', '/{id}/file')
            .input(
                typedQuery<{ download?: string }>().extend({
                    params: attachmentParams,
                }),
            )
            .handler(async ({ context, input }) => {
                const download = new URL(context.request.url).searchParams.get(
                    'download',
                );
                return (await attachments(context, input.params)).file(
                    input.params.id,
                    download === '1' ? 'attachment' : 'inline',
                );
            }),
        attachmentArchive: route('DELETE', '/{id}')
            .input(
                typedBody<AttachmentArchiveBody>().extend({
                    params: attachmentParams,
                }),
            )
            .handler(async ({ context, input }) =>
                (
                    await attachments(context, input.params, {
                        body: input.body,
                        change: true,
                    })
                ).archive(context.request, input.params.id, input.body),
            ),
    };
}
