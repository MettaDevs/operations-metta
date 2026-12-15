import { z } from 'zod';

// Batas unggah lampiran, sama dengan CoreERP (`coreerp.attachments`): 10 MB per berkas, dan jenis berkas yang dipakai
// dokumen bisnis. Layar membaca batas ini dari jawaban daftar lampiran, tidak menulisnya sendiri.
export const maxAttachmentBytes = 10 * 1024 * 1024;
export const attachmentExtensions = [
    'pdf',
    'jpg',
    'jpeg',
    'png',
    'docx',
    'xlsx',
] as const;
export type AttachmentExtension = (typeof attachmentExtensions)[number];

export const attachmentMimeTypes: Record<AttachmentExtension, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const attachmentRowSchema = z.object({
    id: z.string(),
    line_number: z.number().int().nullable(),
    file_name: z.string(),
    mime_type: z.string(),
    size_bytes: z.coerce.number(),
    created_at: z.string().nullable(),
    created_by_name: z.string().nullable(),
    version: z.number().int(),
});
export type AttachmentRow = z.infer<typeof attachmentRowSchema>;

export const attachmentListQuerySchema = z.object({
    line_number: z.coerce.number().int().min(1).optional(),
});

export type AttachmentUploadBody = {
    file: Blob;
    line_number?: number | string | null;
};

export type AttachmentArchiveBody = { version: number };
