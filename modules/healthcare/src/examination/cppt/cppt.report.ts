import type { Workspace } from '@core/platform/access/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import {
    defineReport,
    field,
    type ReportRecord,
} from '@core/platform/reporting/index.ts';
import { moduleWorkspace } from '../../module.ts';
import { cpptEntryLayouts } from './cppt.layout.ts';
import type { CpptPopupEntry } from './cppt.schema.ts';
import { Cppts } from './cppt.service.ts';

export const cpptEntryFields = {
    source: field.text('Sumber catatan'),
    patient_name: field.text('Nama pasien'),
    medical_record_number: field.text('Nomor rekam medis'),
    birth_date: field.date('Tanggal lahir'),
    gender: field.text('Jenis kelamin'),
    unit_name: field.text('Poli atau unit'),
    registration_number: field.text('Nomor registrasi'),
    examination_number: field.text('Nomor pemeriksaan'),
    recorded_at: field.datetime('Waktu pemeriksaan'),
    doctor_name: field.text('Dokter'),
    ppa_name: field.text('Perawat atau PPA'),
    chief_complaint: field.text('Keluhan utama'),
    additional_complaint: field.text('Keluhan tambahan'),
    present_history: field.text('Riwayat penyakit sekarang'),
    past_history: field.text('Riwayat penyakit dahulu'),
    family_history: field.text('Riwayat penyakit keluarga'),
    objective_summary: field.text('Ringkasan pemeriksaan objektif'),
    assessment_summary: field.text('Ringkasan asesmen'),
    drug_therapy: field.text('Terapi obat'),
    non_drug_therapy: field.text('Terapi non-obat'),
    diagnoses: field.lines('Daftar diagnosa', {
        icd10_code: field.text('Kode ICD-10'),
        icd10_name: field.text('Nama diagnosa'),
        type_name: field.text('Jenis'),
        case_name: field.text('Kasus'),
    }),
    procedures: field.lines('Daftar tindakan', {
        procedure_name: field.text('Tindakan'),
        quantity: field.quantity('Jumlah'),
    }),
    prescription_lines: field.lines('Daftar obat resep', {
        drug_label: field.text('Nama obat'),
        quantity: field.text('Jumlah'),
        signa: field.text('Signa'),
        usage_instruction: field.text('Aturan pakai'),
    }),
};

export function summarizeObjective(
    objective: CpptPopupEntry['objective'],
): string | null {
    const parts: string[] = [];
    if (objective.consciousness)
        parts.push(`Kesadaran: ${objective.consciousness}`);
    if (objective.systolic !== null || objective.diastolic !== null) {
        parts.push(
            `TD: ${objective.systolic ?? '-'} / ${objective.diastolic ?? '-'} mmHg`,
        );
    }
    if (objective.pulse_rate !== null)
        parts.push(`Nadi: ${objective.pulse_rate} x/mnt`);
    if (objective.respiratory_rate !== null)
        parts.push(`Napas: ${objective.respiratory_rate} x/mnt`);
    if (objective.temperature !== null)
        parts.push(`Suhu: ${objective.temperature} C`);
    if (objective.oxygen_saturation !== null)
        parts.push(`SpO2: ${objective.oxygen_saturation}%`);
    if (objective.height !== null) parts.push(`TB: ${objective.height} cm`);
    if (objective.weight !== null) parts.push(`BB: ${objective.weight} kg`);
    if (objective.waist_circumference !== null)
        parts.push(`LP: ${objective.waist_circumference} cm`);
    if (objective.pain_scale !== null)
        parts.push(`Skala nyeri: ${objective.pain_scale}`);
    return parts.length ? parts.join(' | ') : null;
}

async function loadCpptEntry(
    db: Database,
    workspace: Workspace,
    recordId: string,
): Promise<ReportRecord<typeof cpptEntryFields> | null> {
    const loaded = await new Cppts(db, workspace).reportEntry(recordId);
    if (!loaded) return null;
    const { entry, patient } = loaded;
    const prescriptionLines = entry.plan.prescriptions.flatMap((prescription) =>
        prescription.lines
            .filter((line) => line.drug_name !== null)
            .map((line) => ({
                drug_label: line.substitute_name
                    ? `${line.drug_name ?? ''} (diganti ${line.substitute_name})`
                    : (line.drug_name ?? null),
                quantity: line.quantity,
                signa: line.signa,
                usage_instruction: line.usage_instruction,
            })),
    );
    const docNumber =
        entry.examination_number ?? entry.registration_number ?? entry.id;
    return {
        legalEntityId: loaded.legalEntityId,
        operatingUnitId: loaded.operatingUnitId,
        fileName: `CPPT ${docNumber}`,
        values: {
            source: entry.source,
            patient_name: patient.patient_name,
            medical_record_number: patient.medical_record_number,
            birth_date: patient.birth_date,
            gender: patient.gender,
            unit_name: entry.unit_name,
            registration_number: entry.registration_number,
            examination_number: entry.examination_number,
            recorded_at: entry.date_time,
            doctor_name: entry.doctor_name,
            ppa_name: entry.ppa_name,
            chief_complaint: entry.subjective.chief_complaint,
            additional_complaint: entry.subjective.additional_complaint,
            present_history: entry.subjective.history_none
                ? null
                : entry.subjective.present_history,
            past_history: entry.subjective.history_none
                ? null
                : entry.subjective.past_history,
            family_history: entry.subjective.history_none
                ? null
                : entry.subjective.family_history,
            objective_summary: summarizeObjective(entry.objective),
            assessment_summary:
                entry.source_kind === 'external' ? entry.assessment.text : null,
            drug_therapy: entry.plan.drug_therapy,
            non_drug_therapy: entry.plan.non_drug_therapy,
            diagnoses: entry.assessment.diagnoses.map((diagnosis) => ({
                icd10_code: diagnosis.icd10_code,
                icd10_name: diagnosis.icd10_name,
                type_name: diagnosis.type_name,
                case_name: diagnosis.case_name,
            })),
            procedures: entry.plan.procedures.map((procedure) => ({
                procedure_name: procedure.name,
                quantity: String(procedure.quantity),
            })),
            prescription_lines: prescriptionLines,
        },
    };
}

export const cpptEntryReport = defineReport({
    code: 'healthcare.cppt-entry',
    name: 'Catatan perkembangan pasien terintegrasi (CPPT)',
    moduleId: 'healthcare',
    permission: 'healthcare.examination.read',
    workspace: (context) => moduleWorkspace(context),
    fields: cpptEntryFields,
    sample: {
        legalEntityId: '00000000-0000-0000-0000-000000000000',
        operatingUnitId: null,
        fileName: 'CPPT RJ-2611-0001',
        values: {
            source: 'SIMPUS',
            patient_name: 'Pasien Contoh',
            medical_record_number: '00.00.12',
            birth_date: '1990-05-17',
            gender: 'Perempuan',
            unit_name: 'Poli Umum',
            registration_number: 'RJ-2611-0001',
            examination_number: 'RJ-2611-0001-01',
            recorded_at: '2026-11-17T02:15:00.000000Z',
            doctor_name: 'dr. Contoh',
            ppa_name: 'Ns. Contoh',
            chief_complaint: 'Demam sejak 3 hari',
            additional_complaint: 'Batuk ringan',
            present_history: 'Demam naik turun disertai nyeri menelan',
            past_history: 'Asma ringan',
            family_history: 'Tidak ada',
            objective_summary:
                'Kesadaran: COMPOS MENTIS | TD: 120 / 80 mmHg | Nadi: 84 x/mnt | Suhu: 37.8 C',
            assessment_summary: 'ISPA Akut',
            drug_therapy: 'Simptomatik antipiretik',
            non_drug_therapy: 'Istirahat dan hidrasi cukup',
            diagnoses: [
                {
                    icd10_code: 'J06.9',
                    icd10_name: 'Infeksi saluran napas atas akut',
                    type_name: 'Primer',
                    case_name: 'Baru',
                },
            ],
            procedures: [{ procedure_name: 'Nebulisasi', quantity: '1' }],
            prescription_lines: [
                {
                    drug_label: 'Parasetamol 500 mg',
                    quantity: '10 TAB',
                    signa: '3x1',
                    usage_instruction: 'Sesudah makan',
                },
            ],
        },
    },
    layouts: cpptEntryLayouts,
    load: loadCpptEntry,
});
