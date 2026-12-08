import { z } from 'zod';
import { specialDiseaseSeverities } from './special-diseases.catalog.ts';

const text = z.string().nullable();
const int = z.number().int().nullable();

export const sidebarPageQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional(),
    per_page: z.coerce.number().int().min(1).max(20).optional(),
});

export function paginationMetaSchema<T extends z.ZodType>(rowSchema: T) {
    return z.object({
        data: z.array(rowSchema),
        total: z.number().int(),
        page: z.number().int(),
        per_page: z.number().int(),
        total_pages: z.number().int(),
    });
}

export const patientProfileSchema = z.object({
    patient_id: z.string(),
    registration_id: z.string(),
    patient_type_name: z.string(),
    section_name: z.string(),
    room_name: text,
    patient_name: z.string(),
    nrm: z.string(),
    old_number: text,
    document_number: text,
    blood_type: text,
    email: text,
    nik: text,
    nik_masked: z.boolean(),
    family_card_number: text,
    family_card_masked: z.boolean(),
    father_name: text,
    mother_name: text,
    birth_place: text,
    birth_date: text,
    age_years: int,
    age_months: int,
    age_days: int,
    marital_status: text,
    religion: text,
    education: text,
    occupation_name: text,
    phone: text,
    gender: text,
    family_status: text,
    nationality_name: text,
    address: text,
    province_name: text,
    regency_name: text,
    district_name: text,
    village_name: text,
});
export type PatientProfile = z.infer<typeof patientProfileSchema>;

export const pregnancyRiskSchema = z.object({
    score: int,
    status: text,
    color: text,
    active: z.boolean(),
});
export type PregnancyRisk = z.infer<typeof pregnancyRiskSchema>;

export const ilpClusterOptionSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
});

export const ilpLifeCycleOptionSchema = z.object({
    id: z.string(),
    cluster_id: z.string(),
    code: z.string(),
    name: z.string(),
});

export const ilpSummarySchema = z.object({
    cluster_id: text,
    cluster_code: text,
    cluster_name: text,
    life_cycle_id: text,
    life_cycle_name: text,
    screening_done_count: z.number().int(),
    screening_total_count: z.number().int(),
    clusters: z.array(ilpClusterOptionSchema),
    life_cycles: z.array(ilpLifeCycleOptionSchema),
});
export type IlpSummary = z.infer<typeof ilpSummarySchema>;

export const visualScreeningSignSchema = z.object({
    id: z.string(),
    name: z.string(),
    category_id: z.string(),
    category_name: z.string(),
    category_color: z.string(),
});
export type VisualScreeningSign = z.infer<typeof visualScreeningSignSchema>;

export const visualScreeningSummarySchema = z.object({
    category_id: text,
    category_name: text,
    category_color: text,
    signs: z.array(visualScreeningSignSchema),
});
export type VisualScreeningSummary = z.infer<
    typeof visualScreeningSummarySchema
>;

export const ckgSummarySchema = z.object({
    marked: z.boolean(),
    marked_at: text,
});
export type CkgSummary = z.infer<typeof ckgSummarySchema>;

export const sidebarObservationSchema = z.object({
    id: z.string(),
    kind: z.enum(['initial', 'observation']),
    title: z.string(),
    recorded_at: text,
    practitioner_name: text,
    subjective: text,
    objective: text,
    assessment: text,
    plan: text,
    active: z.boolean(),
});
export type SidebarObservation = z.infer<typeof sidebarObservationSchema>;

export const sidebarOverviewSchema = z.object({
    patient_profile: patientProfileSchema,
    pregnancy_risk: pregnancyRiskSchema,
    ilp: ilpSummarySchema,
    visual_screening: visualScreeningSummarySchema,
    ckg: ckgSummarySchema,
    observations: z.array(sidebarObservationSchema),
});
export type SidebarOverview = z.infer<typeof sidebarOverviewSchema>;

export const patientHistoryVisitRowSchema = z.object({
    visit_id: z.string(),
    destination_id: z.string(),
    registration_number: z.string(),
    examination_id: text,
    date: z.string(),
    section_name: z.string(),
    patient_history: text,
    past_history: text,
    family_history: text,
});
export type PatientHistoryVisitRow = z.infer<
    typeof patientHistoryVisitRowSchema
>;

export const patientHistoryAllergySchema = z.object({
    id: z.string(),
    category: z.string(),
    name: z.string(),
    reaction: text,
    status: z.string(),
    date: z.string(),
});
export type PatientHistoryAllergy = z.infer<typeof patientHistoryAllergySchema>;

export const patientHistoryResponseSchema = z.object({
    visits: paginationMetaSchema(patientHistoryVisitRowSchema),
    allergies: z.array(patientHistoryAllergySchema),
});
export type PatientHistoryResponse = z.infer<
    typeof patientHistoryResponseSchema
>;

export const specialDiseaseRowSchema = z.object({
    code: text,
    name: z.string(),
    group: z.string(),
    severity: z.enum(specialDiseaseSeverities),
    color: z.string(),
    source: z.enum(['diagnosis', 'chronic_disease']),
    date: z.string(),
    section_name: z.string(),
    examination_id: z.string(),
    destination_id: z.string(),
});
export type SpecialDiseaseRow = z.infer<typeof specialDiseaseRowSchema>;

export const specialDiseasesResponseSchema = paginationMetaSchema(
    specialDiseaseRowSchema,
);
export type SpecialDiseasesResponse = z.infer<
    typeof specialDiseasesResponseSchema
>;

export const screeningHistoryRowSchema = z.object({
    visit_id: z.string(),
    registration_number: z.string(),
    date: z.string(),
    section_name: z.string(),
    category_id: text,
    category_name: text,
    category_color: text,
    signs: z.array(visualScreeningSignSchema),
});
export type ScreeningHistoryRow = z.infer<typeof screeningHistoryRowSchema>;

export const screeningsResponseSchema = paginationMetaSchema(
    screeningHistoryRowSchema,
);
export type ScreeningsResponse = z.infer<typeof screeningsResponseSchema>;

export const updateIlpInputSchema = z.object({
    cluster_id: z.string(),
    life_cycle_id: z.string(),
});
export type UpdateIlpInput = z.infer<typeof updateIlpInputSchema>;

export const updateCkgInputSchema = z.object({
    marked: z.boolean(),
});
export type UpdateCkgInput = z.infer<typeof updateCkgInputSchema>;

export const createObservationInputSchema = z.object({
    title: z.string(),
    subjective: z.string().nullable().optional(),
    objective: z.string().nullable().optional(),
    assessment: z.string().nullable().optional(),
    plan: z.string().nullable().optional(),
});
export type CreateObservationInput = z.infer<
    typeof createObservationInputSchema
>;
