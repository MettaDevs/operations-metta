import { z } from 'zod';

export const reviewConformities = ['sesuai', 'tidak_sesuai'] as const;
export type ReviewConformity = (typeof reviewConformities)[number];
export const reviewConformitySchema = z.enum(reviewConformities);

export const conformityFields = [
    'admin_identitas_pasien',
    'admin_identitas_dokter',
    'admin_tanggal_resep',
    'admin_unit_asal',
    'farmasetik_sediaan',
    'farmasetik_dosis_jumlah',
    'farmasetik_stabilitas',
    'farmasetik_aturan_pakai',
    'klinis_tepat_indikasi',
] as const;

export const clinicalBooleanFields = [
    'klinis_duplikasi',
    'klinis_alergi',
    'klinis_kontraindikasi',
    'klinis_interaksi',
] as const;

export const prescriptionReviewSchema = z.object({
    id: z.string(),
    status: z.literal('completed'),
    reviewed_at: z.string(),
    reviewer: z.object({ id: z.string(), name: z.string() }),
    admin_identitas_pasien: reviewConformitySchema,
    admin_identitas_dokter: reviewConformitySchema,
    admin_tanggal_resep: reviewConformitySchema,
    admin_unit_asal: reviewConformitySchema,
    farmasetik_sediaan: reviewConformitySchema,
    farmasetik_dosis_jumlah: reviewConformitySchema,
    farmasetik_stabilitas: reviewConformitySchema,
    farmasetik_aturan_pakai: reviewConformitySchema,
    klinis_tepat_indikasi: reviewConformitySchema,
    klinis_duplikasi: z.boolean(),
    klinis_alergi: z.boolean(),
    klinis_kontraindikasi: z.boolean(),
    klinis_interaksi: z.boolean(),
    notes: z.string().nullable(),
    version: z.number(),
});
export type PrescriptionReview = z.infer<typeof prescriptionReviewSchema>;

export const prescriptionReviewInputSchema = z.object({
    admin_identitas_pasien: reviewConformitySchema,
    admin_identitas_dokter: reviewConformitySchema,
    admin_tanggal_resep: reviewConformitySchema,
    admin_unit_asal: reviewConformitySchema,
    farmasetik_sediaan: reviewConformitySchema,
    farmasetik_dosis_jumlah: reviewConformitySchema,
    farmasetik_stabilitas: reviewConformitySchema,
    farmasetik_aturan_pakai: reviewConformitySchema,
    klinis_tepat_indikasi: reviewConformitySchema,
    klinis_duplikasi: z.boolean(),
    klinis_alergi: z.boolean(),
    klinis_kontraindikasi: z.boolean(),
    klinis_interaksi: z.boolean(),
    notes: z.string().max(500).nullable().optional(),
    version: z.number().nullable().optional(),
});
export type PrescriptionReviewInput = z.input<
    typeof prescriptionReviewInputSchema
>;
