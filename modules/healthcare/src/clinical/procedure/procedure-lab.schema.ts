import { z } from 'zod';

export const labResultTypes = ['numerik', 'teks'] as const;
export type LabResultType = (typeof labResultTypes)[number];

export function isLabResultType(
    value: string | null | undefined,
): value is LabResultType {
    return value === 'numerik' || value === 'teks';
}

export const procedureLabParameterRowSchema = z.object({
    id: z.string(),
    parent_id: z.string().nullable(),
    code: z.string(),
    name: z.string(),
    sort_order: z.number(),
    level: z.number(),
    unit: z.string().nullable(),
    ucum_code: z.string().nullable(),
    reference_value: z.string().nullable(),
    reference_low: z.string().nullable(),
    reference_high: z.string().nullable(),
    result_type: z.enum(labResultTypes),
    loinc_code: z.string().nullable(),
    is_active: z.boolean(),
});

export type ProcedureLabParameterRow = z.infer<
    typeof procedureLabParameterRowSchema
>;

export const procedureLabParameterInputSchema = z.object({
    id: z.string().nullable().optional(),
    client_id: z.string().nullable().optional(),
    parent_id: z.string().nullable().optional(),
    parent_client_id: z.string().nullable().optional(),
    code: z.string(),
    name: z.string(),
    sort_order: z.number().optional(),
    unit: z.string().nullable().optional(),
    ucum_code: z.string().nullable().optional(),
    reference_value: z.string().nullable().optional(),
    reference_low: z.union([z.string(), z.number()]).nullable().optional(),
    reference_high: z.union([z.string(), z.number()]).nullable().optional(),
    result_type: z.enum(labResultTypes).optional(),
    loinc_code: z.string().nullable().optional(),
    is_active: z.boolean().optional(),
});

export type ProcedureLabParameterInput = z.infer<
    typeof procedureLabParameterInputSchema
>;
