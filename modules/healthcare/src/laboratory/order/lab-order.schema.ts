import { z } from 'zod';
import { listParametersSchema } from '@core/platform/http/index.ts';
import {
    labFastingStatuses,
    labInterpretations,
    labOrderSources,
    labOrderStatuses,
    labPriorities,
    labSpecimenStatuses,
} from './lab-order.statuses.ts';

export const labCatalogProcedureSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    category_id: z.string().nullable(),
    category_name: z.string().nullable(),
    loinc_code: z.string().nullable(),
    parameter_count: z.number(),
    tariff: z.string().nullable(),
});

export const labCatalogPackageSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    procedure_ids: z.array(z.string()),
});

export const labCatalogQuerySchema = z.object({
    section_id: z.string().optional(),
    visit_id: z.string().optional(),
    patient_type_id: z.string().optional(),
});

export const labOrderQueueQuerySchema = listParametersSchema.extend({
    date: z.string().optional(),
    date_from: z.string().optional(),
    date_to: z.string().optional(),
    section_id: z.string().optional(),
    status: z.enum(labOrderStatuses).optional(),
    source: z.enum(labOrderSources).optional(),
});

export const labOrderQueueRowSchema = z.object({
    id: z.string(),
    order_number: z.string(),
    visit_id: z.string(),
    registration_number: z.string(),
    date: z.string(),
    ordered_at: z.string(),
    source: z.enum(labOrderSources),
    section_id: z.string(),
    section_name: z.string(),
    source_section_name: z.string().nullable(),
    patient_id: z.string(),
    medical_record_number: z.string(),
    patient_name: z.string(),
    patient_gender: z.string().nullable(),
    patient_type_name: z.string().nullable(),
    requester_name: z.string().nullable(),
    status: z.enum(labOrderStatuses),
    priority: z.enum(labPriorities),
    critical_result: z.boolean(),
    item_count: z.number(),
    charges_sent_at: z.string().nullable(),
    version: z.number(),
});

export const labOrderItemRowSchema = z.object({
    id: z.string(),
    sort_order: z.number(),
    procedure_id: z.string(),
    procedure_code: z.string(),
    procedure_name: z.string(),
    category_name: z.string().nullable(),
    loinc_code: z.string().nullable(),
    tariff: z.string(),
    status: z.enum(['aktif', 'batal']),
    cancelled_at: z.string().nullable(),
    cancel_reason: z.string().nullable(),
});

export const labResultRowSchema = z.object({
    id: z.string(),
    order_item_id: z.string(),
    parameter_id: z.string().nullable(),
    parent_result_id: z.string().nullable(),
    specimen_id: z.string().nullable(),
    code: z.string(),
    name: z.string(),
    sort_order: z.number(),
    level: z.number(),
    is_parent: z.boolean(),
    unit: z.string().nullable(),
    ucum_code: z.string().nullable(),
    reference_value: z.string().nullable(),
    reference_low: z.string().nullable(),
    reference_high: z.string().nullable(),
    result_type: z.enum(['numerik', 'teks']),
    loinc_code: z.string().nullable(),
    value: z.string().nullable(),
    numeric_value: z.string().nullable(),
    interpretation: z.enum(labInterpretations).nullable(),
    note: z.string().nullable(),
    examined_at: z.string().nullable(),
    examiner_practitioner_id: z.string().nullable(),
});

export const labSpecimenRowSchema = z.object({
    id: z.string(),
    sample_number: z.string(),
    national_specimen_number: z.string().nullable(),
    status: z.enum(labSpecimenStatuses),
    specimen_type_id: z.string().nullable(),
    specimen_type_name: z.string(),
    snomed_code: z.string().nullable(),
    quantity: z.string().nullable(),
    quantity_unit: z.string().nullable(),
    ucum_code: z.string().nullable(),
    collected_at: z.string(),
    collector_practitioner_id: z.string().nullable(),
    collector_name: z.string().nullable(),
    collection_method: z.string().nullable(),
    collection_method_snomed: z.string().nullable(),
    body_site: z.string().nullable(),
    body_site_snomed: z.string().nullable(),
    fasting_status: z.enum(labFastingStatuses).nullable(),
    fasting_duration_hours: z.string().nullable(),
    transported_at: z.string().nullable(),
    received_at: z.string().nullable(),
    receiver_practitioner_id: z.string().nullable(),
    receiver_name: z.string().nullable(),
    specimen_condition: z.string().nullable(),
    expires_at: z.string().nullable(),
    responsible_practitioner_id: z.string().nullable(),
    responsible_name: z.string().nullable(),
    note: z.string().nullable(),
    version: z.number(),
});

export const labOrderCreateInputSchema = z.object({
    visit_id: z.string(),
    section_id: z.string(),
    source: z.enum(labOrderSources),
    destination_id: z.string().nullable().optional(),
    source_destination_id: z.string().nullable().optional(),
    procedure_ids: z.array(z.string()).min(1),
    priority: z.enum(labPriorities).optional(),
    clinical_note: z.string().nullable().optional(),
    requester_practitioner_id: z.string().nullable().optional(),
});

export const labOrderSaveInputSchema = z.object({
    priority: z.enum(labPriorities).optional(),
    critical_result: z.boolean().optional(),
    conclusion: z.string().nullable().optional(),
    examiner_practitioner_id: z.string().nullable().optional(),
    responsible_practitioner_id: z.string().nullable().optional(),
    external_referral: z.boolean().optional(),
    external_vendor_name: z.string().nullable().optional(),
    external_referral_note: z.string().nullable().optional(),
    results: z.array(
        z.object({
            id: z.string(),
            value: z.string().nullable().optional(),
            reference_value: z.string().nullable().optional(),
            unit: z.string().nullable().optional(),
            interpretation: z.enum(labInterpretations).nullable().optional(),
            specimen_id: z.string().nullable().optional(),
            note: z.string().nullable().optional(),
        }),
    ),
    version: z.number(),
});

export const labOrderCancelItemInputSchema = z.object({
    item_id: z.string(),
    reason: z.string().nullable().optional(),
    version: z.number(),
});

export const labOrderCancelInputSchema = z.object({
    reason: z.string(),
    version: z.number(),
});

export const labOrderAddItemsInputSchema = z.object({
    procedure_ids: z.array(z.string()).min(1),
    version: z.number(),
});

export const labSpecimenInputSchema = z.object({
    specimen_type_id: z.string().nullable().optional(),
    specimen_type_name: z.string().optional(),
    snomed_code: z.string().nullable().optional(),
    status: z.enum(labSpecimenStatuses).optional(),
    national_specimen_number: z.string().nullable().optional(),
    quantity: z.union([z.string(), z.number()]).nullable().optional(),
    quantity_unit: z.string().nullable().optional(),
    ucum_code: z.string().nullable().optional(),
    collected_at: z.string().nullable().optional(),
    collector_practitioner_id: z.string().nullable().optional(),
    collection_method: z.string().nullable().optional(),
    collection_method_snomed: z.string().nullable().optional(),
    body_site: z.string().nullable().optional(),
    body_site_snomed: z.string().nullable().optional(),
    fasting_status: z.enum(labFastingStatuses).nullable().optional(),
    fasting_duration_hours: z
        .union([z.string(), z.number()])
        .nullable()
        .optional(),
    transported_at: z.string().nullable().optional(),
    received_at: z.string().nullable().optional(),
    receiver_practitioner_id: z.string().nullable().optional(),
    specimen_condition: z.string().nullable().optional(),
    expires_at: z.string().nullable().optional(),
    responsible_practitioner_id: z.string().nullable().optional(),
    note: z.string().nullable().optional(),
    version: z.number().optional(),
});

export const labVisitOrderRowSchema = labOrderQueueRowSchema.extend({
    conclusion: z.string().nullable(),
    examiner_name: z.string().nullable(),
    responsible_name: z.string().nullable(),
    external_referral: z.boolean(),
    external_vendor_name: z.string().nullable(),
    items: z.array(labOrderItemRowSchema),
    results: z.array(labResultRowSchema),
});
