import { z } from 'zod';
import { listParametersSchema } from '@core/platform/http/index.ts';

export const vaccineAgeGroups = ['anak', 'dewasa', 'semua'] as const;
export type VaccineAgeGroup = (typeof vaccineAgeGroups)[number];

export const vaccineRoutesList = ['IM', 'PO', 'SC', 'ID'] as const;
export type VaccineRoute = (typeof vaccineRoutesList)[number];

export const vaccineProgramReasons = [
    'IM-Dasar',
    'IM-Baduta',
    'IM-SD',
    'IM-WUS',
    'IM-Tambahan',
    'IM-Khusus',
    'IM-Pilihan',
] as const;
export type VaccineProgramReason = (typeof vaccineProgramReasons)[number];

export const vaccineCategoryRowSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    sort_order: z.number().int(),
    is_active: z.boolean(),
    version: z.number().int(),
});
export type VaccineCategoryRow = z.infer<typeof vaccineCategoryRowSchema>;

export const vaccineCategoryListQuerySchema = z.object({
    status: z.enum(['active', 'inactive']).optional(),
});

export const vaccineRowSchema = z.object({
    id: z.string(),
    category_id: z.string(),
    category_code: z.string(),
    category_name: z.string(),
    code: z.string(),
    name: z.string(),
    age_group: z.enum(vaccineAgeGroups),
    cvx_group_code: z.string().nullable(),
    cvx_code: z.string().nullable(),
    program_reason: z.enum(vaccineProgramReasons).nullable(),
    default_dose_number: z.number().int(),
    route_code: z.enum(vaccineRoutesList),
    default_dose_quantity: z.number(),
    dose_unit: z.string(),
    sort_order: z.number().int(),
    is_active: z.boolean(),
    drug_id: z.string().nullable(),
    drug_code: z.string().nullable(),
    drug_name: z.string().nullable(),
    kfa_code: z.string().nullable(),
    version: z.number().int(),
});
export type VaccineRow = z.infer<typeof vaccineRowSchema>;

export const vaccineListQuerySchema = listParametersSchema.extend({
    category_id: z.string().optional(),
    age_group: z.enum(vaccineAgeGroups).optional(),
    status: z.enum(['active', 'inactive']).optional(),
});

export const vaccineInputSchema = z.object({
    category_id: z.string(),
    code: z.string(),
    name: z.string(),
    age_group: z.enum(vaccineAgeGroups).optional(),
    cvx_group_code: z.string().nullable().optional(),
    cvx_code: z.string().nullable().optional(),
    program_reason: z.enum(vaccineProgramReasons).nullable().optional(),
    default_dose_number: z.number().optional(),
    route_code: z.enum(vaccineRoutesList).optional(),
    default_dose_quantity: z.number().optional(),
    dose_unit: z.string().optional(),
    sort_order: z.number().optional(),
    is_active: z.boolean().optional(),
    drug_id: z.string().nullable().optional(),
    version: z.number().optional(),
});
export type VaccineInput = z.input<typeof vaccineInputSchema>;
