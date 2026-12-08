import { z } from 'zod';
import { listParametersSchema } from '@core/platform/http/index.ts';

export const labPackageItemSchema = z.object({
    procedure_id: z.string(),
    procedure_code: z.string(),
    procedure_name: z.string(),
    category_name: z.string().nullable(),
});

export const labPackageRowSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    sort_order: z.number(),
    is_active: z.boolean(),
    items: z.array(labPackageItemSchema),
    version: z.number(),
});

export const labPackageListQuerySchema = listParametersSchema.extend({
    status: z.enum(['active', 'inactive']).optional(),
});

export const labPackageInputSchema = z.object({
    code: z.string(),
    name: z.string(),
    sort_order: z.number().optional(),
    is_active: z.boolean().optional(),
    procedure_ids: z.array(z.string()),
    version: z.number().optional(),
});
