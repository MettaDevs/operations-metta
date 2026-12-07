import { z } from 'zod';
import {
    clinicalDomainSnomedItemSchema,
    complaintSnomedItemSchema,
} from '../../clinical/snomed/snomed.schema.ts';
import { dischargeSchema } from '../discharge/discharge.schema.ts';

// Isi tab Rekam Medis poli sistem lama, panel Anamnesa sampai E-Resep. Satu bentuk untuk dibaca dan disimpan: layar
// mengirim kembali bentuk yang ia terima. Angka boleh datang sebagai teks dari isian; service yang memeriksanya.

const text = z.string().nullable();
const flag = z.boolean().nullable();
const number = z.number().nullable();

export const anamnesisSchema = z.object({
    doctor_id: text,
    nurse_id: text,
    chief_complaint: text,
    additional_complaint: text,
    illness_years: number,
    illness_months: number,
    illness_days: number,
});

export const historySchema = z.object({
    none: z.boolean(),
    present: text,
    past: text,
    family: text,
});

export const allergyCategories = [
    'makanan',
    'udara',
    'obat',
    'lainnya',
] as const;
export const allergyStatuses = ['aktif', 'tidak_aktif', 'sembuh'] as const;

// Satu alergi pasien. Alergennya allergen_id untuk makanan, udara, dan golongan obat, drug_id untuk obat tertentu, atau
// name untuk lainnya. Jenis dan alergen tidak berubah sesudah dicatat; yang bisa diubah hanya reaksi dan status. Versi
// baris tersimpan dikirim kembali apa adanya; nama alergen, kode dan nama obat, serta waktu dan pencatatnya hanya dibaca.
export const allergyItemSchema = z.object({
    id: text,
    version: number,
    category: z.enum(allergyCategories).nullable(),
    allergen_id: text,
    allergen_name: text,
    drug_id: text,
    drug_code: text,
    drug_name: text,
    name: text,
    reaction: text,
    status: z.enum(allergyStatuses),
    recorded_at: text,
    recorded_by: text,
});

// Daftar alergi milik pasien, terbawa ke pemeriksaan berikutnya. Tidak ada alergi milik pemeriksaan ini. Pemeriksaan lain
// pasien yang sama boleh terbuka bersamaan, jadi Simpan hanya membuang baris yang disebut di removed, dengan versi yang
// dimuat layar. Jawaban selalu membawa removed kosong.
export const allergySchema = z.object({
    none: z.boolean(),
    items: z.array(allergyItemSchema),
    removed: z.array(z.object({ id: z.string(), version: z.number() })),
});

export const statusSchema = z.object({
    uses_mobility_aid: flag,
    mobility_aid_note: text,
    communication_barrier: flag,
    communication_barrier_note: text,
    caregiver_at_home: flag,
    caregiver_at_home_note: text,
    needs_assistance: flag,
    needs_assistance_note: text,
    emotional_expression: text,
    language: text,
    language_note: text,
    lives_with: text,
    lives_with_note: text,
    social_economy: text,
    past_mental_disorder: text,
    economic_status: text,
    family_relationship: text,
});

export const physicalSchema = z.object({
    consciousness: text,
    systolic: number,
    diastolic: number,
    height: number,
    height_method: text,
    weight: number,
    waist_circumference: number,
    pulse_rate: number,
    respiratory_rate: number,
    oxygen_saturation: number,
    temperature: number,
    eye_opening: text,
    verbal_response: text,
    motor_response: text,
    mobility: text,
    toileting: text,
    eating: text,
    bathing: text,
    dressing: text,
    heart_rhythm: text,
    triage: text,
});

export const painSchema = z.object({
    has_pain: flag,
    trigger: text,
    quality: text,
    location: text,
    scale: number,
    timing: text,
});

export const fallRiskSchema = z.object({
    unsteady_gait: flag,
    uses_support: flag,
});

// Pemeriksaan Dasar Gigi: Extraoral (bengkak sampai suhu kulit) lalu Intraoral, seperti PemeriksaanGigiDasar.php.
export const dentalSchema = z.object({
    swelling: text,
    consistency: text,
    skin_color: text,
    skin_temperature: text,
    mobility: text,
    gum_color: text,
    caries: text,
    intraoral_swelling: text,
    percussion: text,
    pressure: text,
    palpation: text,
    caries_status: text,
});

export const otherSchema = z.object({
    drug_therapy: text,
    non_drug_therapy: text,
    consumables: text,
    plan: text,
    smoking: flag,
    alcohol: flag,
    low_vegetable_fruit: flag,
    nursing_care_type: text,
    education: text,
    nursing_care_description: text,
    observation: text,
    notes: text,
    biopsychosocial: text,
    nursing_actions: text,
});

export const findingSchema = z.object({ aspect_id: z.string(), result: text });
export const anatomySchema = z.object({
    id: text,
    body_part: text,
    description: text,
});

// Baris diagnosa (SIMtrRJDiagnosaAwal). Satu kode ICD-10 sekali per pemeriksaan, jadi baris dikenali dari kodenya.
// Kode dan nama ICD-10 hanya dibaca, untuk label pilihan. Posisi gigi hanya ada bila section memakai Pemeriksaan dasar
// gigi, seperti kolom Posisi Gigi sistem lama.
export const diagnosisSchema = z.object({
    icd10_id: text,
    icd10_code: text,
    icd10_name: text,
    type_id: text,
    case_id: text,
    doctor_id: text,
    nurse_id: text,
    tooth_position: text.optional(),
});

// Baris Biaya Tindakan (SIMtrRJTransaksi). Satu tindakan sekali per pemeriksaan, jadi baris dikenali dari tindakannya.
// Kode, nama, tarif, pengisi, dan jamnya hanya dibaca; tarif dihitung server saat baris pertama kali disimpan.
// diagnosis_icd10_id: diagnosa pemeriksaan ini yang menjadi alasan tindakan (Procedure.reasonReference SATUSEHAT), menurut
// kode ICD-10-nya. Opsional dan tidak tampil di layar, karena sistem lama tidak punya tautan ini.
export const procedureSchema = z.object({
    procedure_id: text,
    procedure_code: text,
    procedure_name: text,
    quantity: number,
    doctor_id: text,
    diagnosis_icd10_id: text,
    tariff: text,
    added_by: text,
    added_at: text,
});

export const drugUnitSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    quantity_per_unit: z.string(),
});

// Baris resep (SIMtrResepDetail): obat tunggal (compound kosong), kepala racikan "Racikan N" (is_compound_header,
// drug_id kosong, compound N), atau komponen racikan (compound N, drug_id diisi). Kepala racikan ditandai sendiri
// seperti SIMtrResepDetail.isRacikan sistem lama, karena komponen yang obatnya belum dipilih juga belum punya drug_id.
// Baris dikenali dari obatnya, atau dari nomor racikannya untuk kepala racikan. Kode dan nama obat hanya dibaca.
export const prescriptionLineSchema = z.object({
    is_compound_header: z.boolean(),
    drug_id: text,
    drug_code: text,
    drug_name: text,
    // Satuan jumlah baris obat; kosong saat disimpan berarti satuan jual obat. Kode, nama, isi, dan pilihan satuan hanya
    // dibaca.
    unit_id: text,
    unit_code: text,
    unit_name: text,
    quantity_per_unit: text,
    units: z.array(drugUnitSchema),
    compound: number,
    quantity: number,
    requested_quantity: number,
    signa: text,
    usage_instruction_id: text,
    // Dosis untuk MedicationRequest.dosageInstruction SATUSEHAT, wajib pada obat tunggal dan kepala racikan, kosong pada
    // komponen racikan: berapa kali sehari, jumlah sekali pakai dalam satuan dosis, rute pemberian, dan lama pemberian
    // dalam hari. Kode dan nama satuan dosis hanya dibaca.
    frequency_per_day: number,
    dose: number,
    dose_unit_id: text,
    dose_unit_code: text,
    dose_unit_name: text,
    route_id: text,
    duration_days: number,
    // Medication SATUSEHAT untuk racikan, wajib pada kepala racikan dan kosong pada baris lain: jenis racikan (true
    // d.t.d., false dibagi rata) dan bentuk sediaan hasilnya dari daftar bentuk sediaan tenant.
    dtd: flag,
    dosage_form_id: text,
    // Diagnosa pemeriksaan ini yang menjadi alasan obat tunggal atau racikan (MedicationRequest.reasonReference
    // SATUSEHAT), menurut kode ICD-10-nya; kosong pada komponen racikan. Opsional dan tidak tampil di layar.
    diagnosis_icd10_id: text,
    notes: text,
    // Yang dipegang pasien: diserahkan farmasi dikurangi yang dikembalikan, seperti "Obat Direalisasi" di CPPT sistem
    // lama. Hanya dibaca; kosong selama belum diserahkan.
    dispensed_quantity: text.optional(),
    // Total yang dikembalikan pasien ke farmasi; hanya dibaca, kosong bila belum pernah ada retur.
    returned_quantity: text.optional(),
    // Obat pengganti yang diserahkan farmasi sebagai ganti obat ini, dan alasannya; hanya dibaca, kosong bila obat
    // yang diserahkan obat resep.
    substitute_name: text.optional(),
    substitution_reason: text.optional(),
});

// Resep (SIMtrResep). Hanya draf yang diubah Simpan; nomor, status, waktu kirim, dokter, dan perawat hanya dibaca.
export const prescriptionSchema = z.object({
    id: text,
    number: text,
    status: z.enum(['draf', 'dikirim', 'dibatalkan']),
    sent_at: text,
    // Waktu dan nomor penyerahan dari farmasi; hanya dibaca.
    dispensed_at: text.optional(),
    dispensing_number: text.optional(),
    // Waktu dan alasan farmasi membatalkan resep yang tidak diambil pasien; hanya dibaca.
    cancelled_at: text.optional(),
    cancel_reason: text.optional(),
    doctor_name: text,
    nurse_name: text,
    notes: text,
    lines: z.array(prescriptionLineSchema),
});

// Isi rekam medis memuat panel yang dipakai section tujuan saja (medical-record.panels.ts). Panel lain tidak ada di
// bentuk ini, dan Simpan menolaknya.
export const medicalRecordSchema = z.object({
    id: text,
    version: number,
    panel_versions: z.record(z.string(), z.number().int()).optional(),
    anamnesis: anamnesisSchema.optional(),
    complaint_snomed: z.array(complaintSnomedItemSchema).optional(),
    domain_snomed: z.array(clinicalDomainSnomedItemSchema).optional(),
    history: historySchema.optional(),
    allergy: allergySchema.optional(),
    status: statusSchema.optional(),
    physical: physicalSchema.optional(),
    pain: painSchema.optional(),
    fall_risk: fallRiskSchema.optional(),
    dental: dentalSchema.optional(),
    findings: z.array(findingSchema).optional(),
    anatomy: z.array(anatomySchema).optional(),
    other: otherSchema.optional(),
    diagnoses: z.array(diagnosisSchema).optional(),
    prognosis_id: text.optional(),
    chronic_disease_ids: z.array(z.string()).optional(),
    procedures: z.array(procedureSchema).optional(),
    prescriptions: z.array(prescriptionSchema).optional(),
    discharge: dischargeSchema.optional(),
});
export type MedicalRecord = z.infer<typeof medicalRecordSchema>;

// Kiriman layar. Bentuk panelnya diperiksa per isian oleh service, supaya pesan salahnya menunjuk isian itu.
const panel = z.record(z.string(), z.unknown()).optional();
export const medicalRecordInputSchema = z.object({
    version: z.number().nullable().optional(),
    changed_panels: z.array(z.string()).optional(),
    base_versions: z.record(z.string(), z.number().int()).optional(),
    changed_fields: z.record(z.string(), z.array(z.string())).optional(),
    base_field_values: z
        .record(z.string(), z.record(z.string(), z.unknown()))
        .optional(),
    line_deltas: z
        .object({
            diagnoses: z
                .object({
                    added: z.array(z.unknown()).default([]),
                    removed_icd10_ids: z.array(z.string()).default([]),
                })
                .optional(),
        })
        .optional(),
    anamnesis: panel,
    complaint_snomed: z.array(z.unknown()).optional(),
    domain_snomed: z.array(z.unknown()).optional(),
    history: panel,
    allergy: panel,
    status: panel,
    physical: panel,
    pain: panel,
    fall_risk: panel,
    dental: panel,
    findings: z.array(z.unknown()).optional(),
    anatomy: z.array(z.unknown()).optional(),
    other: panel,
    diagnoses: z.array(z.unknown()).optional(),
    prognosis_id: z.unknown().optional(),
    chronic_disease_ids: z.array(z.unknown()).optional(),
    procedures: z.array(z.unknown()).optional(),
    prescriptions: z.array(z.unknown()).optional(),
    discharge: panel,
});
// Kirim ke farmasi: daftar resep layar (draf diambil darinya) beserta dokter dan perawat Anamnesa yang sedang diisi.
export const prescriptionSendSchema = z.object({
    version: z.number().nullable().optional(),
    doctor_id: z.unknown().optional(),
    nurse_id: z.unknown().optional(),
    prescriptions: z.array(z.unknown()).optional(),
});
// Bentuk kiriman layar: angka boleh masih berupa teks isian.
type Loose<T> = T extends number
    ? number | string
    : T extends (infer U)[]
      ? Loose<U>[]
      : T extends object
        ? { [K in keyof T]: Loose<T[K]> }
        : T;
export type MedicalRecordInput = Loose<MedicalRecord> & {
    changed_panels?: string[];
    base_versions?: Record<string, number>;
    changed_fields?: Record<string, string[]>;
    base_field_values?: Record<string, Record<string, unknown>>;
    line_deltas?: {
        diagnoses?: {
            added?: unknown[];
            removed_icd10_ids?: string[];
        };
    };
};
export type PrescriptionSendInput = Pick<
    MedicalRecordInput,
    'version' | 'prescriptions'
> & {
    doctor_id?: string | null;
    nurse_id?: string | null;
};
