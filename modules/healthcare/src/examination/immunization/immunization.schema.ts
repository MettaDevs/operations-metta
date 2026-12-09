import { z } from 'zod';

export const immunizationStatuses = ['completed', 'not-done'] as const;
export type ImmunizationStatus = (typeof immunizationStatuses)[number];

export const reportOrigins = ['provider', 'record', 'recall'] as const;
export type ReportOrigin = (typeof reportOrigins)[number];

export const breastfeedingChoices = [
    'asi_eksklusif',
    'asi_mpasi',
    'non_asi',
] as const;
export type BreastfeedingChoice = (typeof breastfeedingChoices)[number];

export const kmsProfileSchema = z.object({
    id: z.string(),
    birth_weight_kg: z.number().nullable(),
    birth_length_cm: z.number().nullable(),
    child_order: z.number().int().nullable(),
    delivery_type: z.string().nullable(),
    birth_attendant: z.string().nullable(),
    birth_place_type: z.string().nullable(),
    note_0_5_hours: z.string().nullable(),
    note_6_48_hours: z.string().nullable(),
    note_3_7_days: z.string().nullable(),
    note_8_28_days: z.string().nullable(),
    exclusive_breastfeeding: z.string().nullable(),
    vit_a_6_months: z.boolean().nullable(),
    version: z.number().int(),
});
export type KmsProfile = z.infer<typeof kmsProfileSchema>;

export const kmsProfileInputSchema = z.object({
    birth_weight_kg: z.number().nullable().optional(),
    birth_length_cm: z.number().nullable().optional(),
    child_order: z.number().int().nullable().optional(),
    delivery_type: z.string().nullable().optional(),
    birth_attendant: z.string().nullable().optional(),
    birth_place_type: z.string().nullable().optional(),
    note_0_5_hours: z.string().nullable().optional(),
    note_6_48_hours: z.string().nullable().optional(),
    note_3_7_days: z.string().nullable().optional(),
    note_8_28_days: z.string().nullable().optional(),
    exclusive_breastfeeding: z.string().nullable().optional(),
    vit_a_6_months: z.boolean().nullable().optional(),
    version: z.number().int().nullable().optional(),
});
export type KmsProfileInput = z.input<typeof kmsProfileInputSchema>;

export const visitKmsSchema = z.object({
    id: z.string(),
    milestone: z.string().nullable(),
    child_food: z.string().nullable(),
    current_breastfeeding: z.enum(breastfeedingChoices).nullable(),
    advice: z.string().nullable(),
    notes: z.string().nullable(),
    version: z.number().int(),
});
export type VisitKms = z.infer<typeof visitKmsSchema>;

export const visitKmsInputSchema = z.object({
    milestone: z.string().nullable().optional(),
    child_food: z.string().nullable().optional(),
    current_breastfeeding: z.enum(breastfeedingChoices).nullable().optional(),
    advice: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    version: z.number().int().nullable().optional(),
});
export type VisitKmsInput = z.input<typeof visitKmsInputSchema>;

export const immunizationItemSchema = z.object({
    id: z.string(),
    vaccine_id: z.string().nullable(),
    vaccine_code: z.string().nullable(),
    vaccine_name: z.string(),
    category_id: z.string().nullable(),
    category_name: z.string().nullable(),
    drug_id: z.string().nullable(),
    drug_code: z.string().nullable(),
    drug_name: z.string().nullable(),
    batch_id: z.string().nullable(),
    status: z.enum(immunizationStatuses),
    status_reason: z.string().nullable(),
    primary_source: z.boolean(),
    report_origin: z.enum(reportOrigins).nullable(),
    occurrence_at: z.string(),
    dose_number: z.number().int().nullable(),
    dose_quantity: z.number().nullable(),
    dose_unit: z.string().nullable(),
    route_code: z.string().nullable(),
    site: z.string().nullable(),
    lot_number: z.string().nullable(),
    expiration_date: z.string().nullable(),
    program_reason: z.string().nullable(),
    kfa_code: z.string().nullable(),
    cvx_group_code: z.string().nullable(),
    cvx_code: z.string().nullable(),
    performer_id: z.string().nullable(),
    performer_name: z.string().nullable(),
    has_aefi: z.boolean(),
    aefi_symptoms: z.string().nullable(),
    aefi_at: z.string().nullable(),
    notes: z.string().nullable(),
    version: z.number().int(),
});
export type ImmunizationItem = z.infer<typeof immunizationItemSchema>;

export const immunizationItemInputSchema = z.object({
    id: z.string().nullable().optional(),
    vaccine_id: z.string().nullable().optional(),
    vaccine_name: z.string().nullable().optional(),
    drug_id: z.string().nullable().optional(),
    batch_id: z.string().nullable().optional(),
    status: z.enum(immunizationStatuses).optional(),
    status_reason: z.string().nullable().optional(),
    primary_source: z.boolean().optional(),
    report_origin: z.enum(reportOrigins).nullable().optional(),
    occurrence_at: z.string().nullable().optional(),
    dose_number: z.number().int().nullable().optional(),
    dose_quantity: z.number().nullable().optional(),
    dose_unit: z.string().nullable().optional(),
    route_code: z.string().nullable().optional(),
    site: z.string().nullable().optional(),
    lot_number: z.string().nullable().optional(),
    expiration_date: z.string().nullable().optional(),
    program_reason: z.string().nullable().optional(),
    kfa_code: z.string().nullable().optional(),
    cvx_group_code: z.string().nullable().optional(),
    cvx_code: z.string().nullable().optional(),
    performer_id: z.string().nullable().optional(),
    has_aefi: z.boolean().optional(),
    aefi_symptoms: z.string().nullable().optional(),
    aefi_at: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
});
export type ImmunizationItemInput = z.input<typeof immunizationItemInputSchema>;

export const immunizationSaveInputSchema = z.object({
    kms_profile: kmsProfileInputSchema.nullable().optional(),
    visit_kms: visitKmsInputSchema.nullable().optional(),
    items: z.array(immunizationItemInputSchema).optional(),
});
export type ImmunizationSaveInput = z.input<typeof immunizationSaveInputSchema>;

export const batchChoiceSchema = z.object({
    id: z.string(),
    batch_number: z.string(),
    expiry_date: z.string().nullable(),
    stock_quantity: z.number().nullable(),
});
export type BatchChoice = z.infer<typeof batchChoiceSchema>;
