import { z } from 'zod';

export const complaintSourceFields = [
    'chief_complaint',
    'additional_complaint',
] as const;

export const clinicalAssertions = [
    'present',
    'resolved',
    'absent',
    'uncertain',
] as const;

export const codingStatuses = [
    'matched',
    'narrative_only',
    'needs_review',
] as const;

export const codingMethods = [
    'exact_term_gate',
    'closed_pool_llm',
    'literal_gate',
    'no_candidate_gate',
    'manual_clinician',
] as const;

export type ComplaintSourceField = (typeof complaintSourceFields)[number];
export type ClinicalAssertion = (typeof clinicalAssertions)[number];
export type CodingStatus = (typeof codingStatuses)[number];
export type CodingMethod = (typeof codingMethods)[number];

export const snomedReviewCandidateSchema = z.object({
    kode: z.string().min(1),
    preferred_term: z.string().min(1),
    label_id: z.string().optional(),
});

export type SnomedReviewCandidate = z.infer<typeof snomedReviewCandidateSchema>;

export const complaintSnomedItemSchema = z
    .object({
        source_field: z.enum(complaintSourceFields),
        source_span: z.string().min(1),
        term_id: z.string().min(1),
        assertion: z.enum(clinicalAssertions),
        status: z.enum(codingStatuses),
        snomed_code: z.string().nullable(),
        snomed_display: z.string().nullable(),
        reason: z.string().nullable(),
        method: z.enum(codingMethods),
        candidates: z.array(snomedReviewCandidateSchema).max(4).optional(),
    })
    .refine(
        (item) =>
            item.status === 'matched'
                ? Boolean(item.snomed_code && item.snomed_display)
                : item.snomed_code === null,
        {
            message:
                'Status matched wajib membawa kode dan display SNOMED CT; status lain tidak boleh membawa kode.',
        },
    );

export type ComplaintSnomedItem = z.infer<typeof complaintSnomedItemSchema>;

export const mapComplaintsInputSchema = z.object({
    chief_complaint: z.string().nullable().optional(),
    additional_complaint: z.string().nullable().optional(),
});

export type MapComplaintsInput = z.input<typeof mapComplaintsInputSchema>;

export const snomedFindingCandidateSchema = z.object({
    kode: z.string(),
    preferred_term: z.string(),
    fsn: z.string(),
    exact_match: z.boolean(),
    score: z.coerce.number(),
});

export type SnomedFindingCandidate = z.infer<
    typeof snomedFindingCandidateSchema
>;

export const snomedClinicalDomains = [
    'personal_history',
    'allergy_substance',
    'education',
    'body_structure',
    'allergy_reaction',
] as const;

export type SnomedClinicalDomain = (typeof snomedClinicalDomains)[number];

export const domainSnomedSourceFields = [
    'history_present',
    'history_past',
    'history_family',
    'education',
    'plan',
    'allergy_other',
    'allergy_reaction',
    'pain_location',
    'anatomy_body_part',
] as const;

export type DomainSnomedSourceField = (typeof domainSnomedSourceFields)[number];

export const clinicalDomainSnomedItemSchema = z
    .object({
        domain: z.enum(snomedClinicalDomains),
        source_field: z.enum(domainSnomedSourceFields).optional(),
        source_span: z.string().min(1),
        term_id: z.string().min(1),
        assertion: z.enum(clinicalAssertions),
        status: z.enum(codingStatuses),
        snomed_code: z.string().nullable(),
        snomed_display: z.string().nullable(),
        reason: z.string().nullable(),
        method: z.enum(codingMethods),
        candidates: z.array(snomedReviewCandidateSchema).max(4).optional(),
    })
    .refine(
        (item) =>
            item.status === 'matched'
                ? Boolean(item.snomed_code && item.snomed_display)
                : item.snomed_code === null,
        {
            message:
                'Status matched wajib membawa kode dan display SNOMED CT; status lain tidak boleh membawa kode.',
        },
    );

export type ClinicalDomainSnomedItem = z.infer<
    typeof clinicalDomainSnomedItemSchema
>;

export const mapClinicalDomainInputSchema = z.object({
    domain: z.enum(snomedClinicalDomains),
    source_field: z.enum(domainSnomedSourceFields).optional(),
    text: z.string().nullable().optional(),
});

export type MapClinicalDomainInput = z.input<
    typeof mapClinicalDomainInputSchema
>;

export const crossFieldTargetPanels = [
    'allergy',
    'history_past',
    'education',
    'plan',
    'additional_complaint',
] as const;

export type CrossFieldTargetPanel = (typeof crossFieldTargetPanels)[number];

export const crossFieldSuggestionSchema = z.object({
    target_panel: z.enum(crossFieldTargetPanels),
    target_label: z.string(),
    domain: z.enum(snomedClinicalDomains),
    source_span: z.string(),
    term_id: z.string(),
    snomed_code: z.string(),
    snomed_display: z.string(),
});

export type CrossFieldSuggestion = z.infer<typeof crossFieldSuggestionSchema>;
