import { z } from 'zod';

export const noteKindSchema = z.enum([
    'education',
    'plan',
    'nursing_care',
    'nursing_actions',
]);

export type NoteKind = z.infer<typeof noteKindSchema>;

export const clinicIcd10PriorSchema = z.object({
    section_key: z.string(),
    symptom_key: z.string(),
    icd10_code: z.string(),
    icd10_name: z.string(),
    support_count: z.coerce.number().int(),
    total_for_key: z.coerce.number().int(),
    wilson_score: z.coerce.number(),
    recency_weight: z.coerce.number(),
    last_seen_at: z.string(),
});

export type ClinicIcd10Prior = z.infer<typeof clinicIcd10PriorSchema>;

export const clinicNotePatternSchema = z.object({
    section_key: z.string(),
    note_kind: noteKindSchema,
    trigger_key: z.string(),
    canonical_text: z.string(),
    snomed_code: z.string().nullable(),
    snomed_display: z.string().nullable(),
    support_count: z.coerce.number().int(),
    recency_weight: z.coerce.number(),
    last_seen_at: z.string(),
});

export type ClinicNotePattern = z.infer<typeof clinicNotePatternSchema>;

export const rawClinicalCaseSchema = z.object({
    section_name: z.string().nullable().optional(),
    symptom_keys: z.array(z.string()),
    icd10_code: z.string(),
    icd10_name: z.string(),
    education: z.string().nullable().optional(),
    plan: z.string().nullable().optional(),
    nursing_care: z.string().nullable().optional(),
    nursing_actions: z.string().nullable().optional(),
    observed_at: z.string(),
    education_snomed_code: z.string().nullable().optional(),
    education_snomed_display: z.string().nullable().optional(),
});

export type RawClinicalCase = z.infer<typeof rawClinicalCaseSchema>;

export const lexicalIcd10CandidateSchema = z.object({
    kode: z.string(),
    kode_bpjs: z.string().nullable(),
    nama: z.string(),
    grup_icd: z.string().nullable(),
    non_spesialis: z.boolean(),
    skdr: z.boolean(),
    score: z.coerce.number(),
});

export type LexicalIcd10Candidate = z.infer<typeof lexicalIcd10CandidateSchema>;

export const rankedIcd10CandidateSchema = lexicalIcd10CandidateSchema.extend({
    clinic_support_count: z.number().int(),
    clinic_prior_score: z.number(),
    patient_history_boost: z.number().optional(),
    patient_history_reason: z.string().nullable().optional(),
    combined_score: z.number(),
});

export type RankedIcd10Candidate = z.infer<typeof rankedIcd10CandidateSchema>;

export const patientHistoryDiagnosisSchema = z.object({
    icd10_code: z.string(),
    icd10_name: z.string(),
    section_name: z.string().nullable(),
    chief_complaint: z.string().nullable(),
    observed_at: z.string(),
});

export type PatientHistoryDiagnosis = z.infer<
    typeof patientHistoryDiagnosisSchema
>;

export const patientHistoryPriorSchema = z.object({
    icd10_code: z.string(),
    icd10_name: z.string(),
    visit_count: z.number().int(),
    last_seen_at: z.string(),
    days_since: z.number(),
    same_section: z.boolean(),
    complaint_overlap: z.number(),
    boost_score: z.number(),
    is_chronic_context: z.boolean(),
    reason: z.string(),
});

export type PatientHistoryPrior = z.infer<typeof patientHistoryPriorSchema>;

export const snomedEducationPhraseSchema = z.object({
    phrase_id: z.string(),
    term_id: z.string(),
    snomed_code: z.string(),
    snomed_display: z.string(),
    priority: z.coerce.number(),
});

export type SnomedEducationPhrase = z.infer<typeof snomedEducationPhraseSchema>;

export const clinicPatternBundleSchema = z.object({
    icd10Priors: z.array(clinicIcd10PriorSchema),
    notePatterns: z.array(clinicNotePatternSchema),
});

export type ClinicPatternBundle = z.infer<typeof clinicPatternBundleSchema>;
