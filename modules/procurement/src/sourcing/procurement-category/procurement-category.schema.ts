import { z } from 'zod';
import { listParametersSchema } from '@core/platform/http/index.ts';

// Kategori pengadaan, misalnya Pengadaan Barang, Pengadaan Jasa, atau Pengadaan Aset. Dipakai untuk mengelompokkan
// vendor dan permintaan pengadaan.
export const procurementCategoryRowSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    is_active: z.boolean(),
    version: z.number(),
});

export const procurementCategoryListQuerySchema = listParametersSchema.extend({
    status: z.enum(['active', 'inactive']).optional(),
});

export const procurementCategoryInputSchema = z.object({
    code: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    is_active: z.boolean().optional(),
    version: z.number().optional(),
});
