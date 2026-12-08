import { z } from 'zod';

export const maxPatientDocumentBytes = 5 * 1024 * 1024;

export const patientDocumentMimeTypes = [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
] as const;

export type PatientDocumentMime = (typeof patientDocumentMimeTypes)[number];

export const patientDocumentCategories = [
    'KTP',
    'KK',
    'BPJS',
    'Hasil Lab',
    'Radiologi',
    'Surat Rujukan',
    'Surat Keterangan',
    'Lainnya',
] as const;

export type PatientDocumentCategory =
    (typeof patientDocumentCategories)[number];

export const patientDocumentListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional(),
    per_page: z.coerce.number().int().min(1).max(20).optional(),
});

export const patientDocumentRowSchema = z.object({
    id: z.string(),
    patient_id: z.string(),
    registration_id: z.string().nullable(),
    category: z.string(),
    document_name: z.string(),
    file_name: z.string(),
    mime_type: z.enum(patientDocumentMimeTypes),
    size_bytes: z.number().int(),
    sha256: z.string(),
    uploaded_by_user_id: z.string().nullable(),
    uploaded_by_name: z.string().nullable(),
    uploaded_at: z.string(),
    version: z.number().int(),
    view_url: z.string(),
    download_url: z.string(),
});

export type PatientDocumentRow = z.infer<typeof patientDocumentRowSchema>;

export const patientDocumentListResponseSchema = z.object({
    data: z.array(patientDocumentRowSchema),
    total: z.number().int(),
    page: z.number().int(),
    per_page: z.number().int(),
    total_pages: z.number().int(),
});

export type PatientDocumentListResponse = z.infer<
    typeof patientDocumentListResponseSchema
>;

export type PatientDocumentUploadBody = {
    file: Blob;
    category: string;
    document_name: string;
    registration_id?: string | null;
};

export const patientDocumentDeleteBodySchema = z.object({
    version: z.number().int(),
});
