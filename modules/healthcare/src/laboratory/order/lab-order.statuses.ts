import { z } from 'zod';

export const labOrderStatuses = [
    'menunggu',
    'diproses',
    'selesai',
    'batal',
] as const;
export type LabOrderStatus = (typeof labOrderStatuses)[number];

export const labOrderSources = ['registrasi', 'poli'] as const;
export type LabOrderSource = (typeof labOrderSources)[number];

export const labPriorities = ['routine', 'stat'] as const;
export type LabPriority = (typeof labPriorities)[number];

export const labInterpretations = ['normal', 'tidak_normal', 'kritis'] as const;
export type LabInterpretation = (typeof labInterpretations)[number];

export const labSpecimenStatuses = [
    'available',
    'unavailable',
    'unsatisfactory',
    'entered-in-error',
] as const;
export type LabSpecimenStatus = (typeof labSpecimenStatuses)[number];

export const labFastingStatuses = ['F', 'NF', 'FNA'] as const;
export type LabFastingStatus = (typeof labFastingStatuses)[number];

export function isLabPriority(
    value: string | null | undefined,
): value is LabPriority {
    return value === 'routine' || value === 'stat';
}

export function isLabInterpretation(
    value: string | null | undefined,
): value is LabInterpretation {
    return value === 'normal' || value === 'tidak_normal' || value === 'kritis';
}

export function isLabSpecimenStatus(
    value: string | null | undefined,
): value is LabSpecimenStatus {
    return (
        value === 'available' ||
        value === 'unavailable' ||
        value === 'unsatisfactory' ||
        value === 'entered-in-error'
    );
}

export function isLabFastingStatus(
    value: string | null | undefined,
): value is LabFastingStatus {
    return value === 'F' || value === 'NF' || value === 'FNA';
}

const transitions: Record<LabOrderStatus, readonly LabOrderStatus[]> = {
    menunggu: ['diproses', 'selesai', 'batal'],
    diproses: ['selesai', 'batal'],
    selesai: [],
    batal: [],
};

export function canTransitionLabOrder(
    from: LabOrderStatus,
    to: LabOrderStatus,
): boolean {
    return transitions[from].includes(to);
}

export function isLabOrderEditableClinically(status: LabOrderStatus): boolean {
    return status !== 'batal';
}

export const visitLabSummaryResultSchema = z.object({
    id: z.string(),
    code: z.string().nullable(),
    name: z.string(),
    type: z.enum(['numerik', 'teks']),
    value: z.string().nullable(),
    numeric_value: z.number().nullable(),
    unit: z.string().nullable(),
    ucum: z.string().nullable(),
    reference_text: z.string().nullable(),
    interpretation: z.enum(labInterpretations).nullable(),
    measured_at: z.string().nullable(),
});

export const visitLabSummaryOrderSchema = z.object({
    id: z.string(),
    visit_id: z.string(),
    number: z.string(),
    status: z.enum(labOrderStatuses),
    ordered_at: z.string(),
    completed_at: z.string().nullable(),
    items: z.array(
        z.object({
            id: z.string(),
            name: z.string(),
            code: z.string().nullable(),
            cancelled: z.boolean(),
            results: z.array(visitLabSummaryResultSchema),
        }),
    ),
});
export type VisitLabSummaryOrder = z.infer<typeof visitLabSummaryOrderSchema>;
