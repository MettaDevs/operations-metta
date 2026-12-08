import { z } from 'zod';
import { listParametersSchema } from '@core/platform/http/index.ts';

// Jenis vendor, misalnya Supplier, Distributor, Kontraktor, atau Penyedia jasa. Dipakai untuk mengelompokkan vendor
// pengadaan dan menyaring vendor saat kualifikasi dan permintaan penawaran.
export const vendorTypeRowSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    is_active: z.boolean(),
    version: z.number(),
});

export const vendorTypeListQuerySchema = listParametersSchema.extend({
    status: z.enum(['active', 'inactive']).optional(),
});

export const vendorTypeInputSchema = z.object({
    code: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    is_active: z.boolean().optional(),
    version: z.number().optional(),
});
