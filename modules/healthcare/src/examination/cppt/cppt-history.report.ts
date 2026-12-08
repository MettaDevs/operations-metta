import type { Workspace } from '@core/platform/access/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import {
    defineReport,
    field,
    type ReportRecord,
} from '@core/platform/reporting/index.ts';
import { moduleWorkspace } from '../../module.ts';
import { cpptHistoryLayouts } from './cppt-history.layout.ts';
import { summarizeObjective } from './cppt.report.ts';
import type { CpptPopupEntry } from './cppt.schema.ts';
import { Cppts } from './cppt.service.ts';

export const cpptHistoryFields = {
    patient_name: field.text('Nama pasien'),
    medical_record_number: field.text('Nomor rekam medis'),
    birth_date: field.date('Tanggal lahir'),
    gender: field.text('Jenis kelamin'),
    entries: field.lines('Riwayat CPPT', {
        source: field.text('Sumber catatan'),
        recorded_at: field.datetime('Waktu pemeriksaan'),
        unit_name: field.text('Poli atau unit'),
        registration_number: field.text('Nomor registrasi'),
        examination_number: field.text('Nomor pemeriksaan'),
        doctor_name: field.text('Dokter'),
        ppa_name: field.text('Perawat atau PPA'),
        subjective_text: field.text('Subjektif (S)'),
        objective_text: field.text('Objektif (O)'),
        assessment_text: field.text('Asesmen (A)'),
        plan_text: field.text('Perencanaan (P)'),
    }),
};

function summarizeSubjective(
    subjective: CpptPopupEntry['subjective'],
): string | null {
    const parts: string[] = [];
    if (subjective.chief_complaint)
        parts.push(`Keluhan utama: ${subjective.chief_complaint}`);
    if (subjective.additional_complaint)
        parts.push(`Tambahan: ${subjective.additional_complaint}`);
    if (!subjective.history_none) {
        if (subjective.present_history)
            parts.push(`RPS: ${subjective.present_history}`);
        if (subjective.past_history)
            parts.push(`RPD: ${subjective.past_history}`);
        if (subjective.family_history)
            parts.push(`RPK: ${subjective.family_history}`);
    }
    return parts.length ? parts.join(' | ') : null;
}

function summarizeAssessment(
    assessment: CpptPopupEntry['assessment'],
): string | null {
    if (assessment.diagnoses.length > 0) {
        return assessment.diagnoses
            .map(
                (item) =>
                    `${item.icd10_code} - ${item.icd10_name} (${item.type_name})`,
            )
            .join('; ');
    }
    return assessment.text;
}

function summarizePlan(plan: CpptPopupEntry['plan']): string | null {
    const parts: string[] = [];
    if (plan.drug_therapy) parts.push(`Terapi obat: ${plan.drug_therapy}`);
    if (plan.non_drug_therapy) parts.push(`Non-obat: ${plan.non_drug_therapy}`);
    if (plan.procedures.length > 0) {
        parts.push(
            `Tindakan: ${plan.procedures.map((item) => `${item.name} (${item.quantity}x)`).join(', ')}`,
        );
    }
    const drugs = plan.prescriptions.flatMap((prescription) =>
        prescription.lines
            .filter((line) => line.drug_name !== null)
            .map((line) => {
                const name = line.substitute_name
                    ? `${line.drug_name ?? ''} (diganti ${line.substitute_name})`
                    : (line.drug_name ?? '');
                return [name, line.quantity, line.signa]
                    .filter(Boolean)
                    .join(' ');
            }),
    );
    if (drugs.length > 0) parts.push(`Resep: ${drugs.join('; ')}`);
    return parts.length ? parts.join(' | ') : null;
}

async function loadCpptHistory(
    db: Database,
    workspace: Workspace,
    recordId: string,
    parameters: URLSearchParams,
): Promise<ReportRecord<typeof cpptHistoryFields> | null> {
    const loaded = await new Cppts(db, workspace).reportHistory(
        recordId,
        parameters,
    );
    if (!loaded) return null;
    return {
        legalEntityId: loaded.legalEntityId,
        operatingUnitId: loaded.operatingUnitId,
        fileName: `Riwayat CPPT ${loaded.patient.medical_record_number}`,
        values: {
            patient_name: loaded.patient.patient_name,
            medical_record_number: loaded.patient.medical_record_number,
            birth_date: loaded.patient.birth_date,
            gender: loaded.patient.gender,
            entries: loaded.entries.map((entry) => ({
                source: entry.source,
                recorded_at: entry.date_time,
                unit_name: entry.unit_name,
                registration_number: entry.registration_number,
                examination_number: entry.examination_number,
                doctor_name: entry.doctor_name,
                ppa_name: entry.ppa_name,
                subjective_text: summarizeSubjective(entry.subjective),
                objective_text: summarizeObjective(entry.objective),
                assessment_text: summarizeAssessment(entry.assessment),
                plan_text: summarizePlan(entry.plan),
            })),
        },
    };
}

export const cpptHistoryReport = defineReport({
    code: 'healthcare.cppt-history',
    name: 'Riwayat CPPT pasien',
    moduleId: 'healthcare',
    permission: 'healthcare.examination.read',
    workspace: (context) => moduleWorkspace(context),
    fields: cpptHistoryFields,
    sample: {
        legalEntityId: '00000000-0000-0000-0000-000000000000',
        operatingUnitId: null,
        fileName: 'Riwayat CPPT 00.00.12',
        values: {
            patient_name: 'Pasien Contoh',
            medical_record_number: '00.00.12',
            birth_date: '1990-05-17',
            gender: 'Perempuan',
            entries: [
                {
                    source: 'SIMPUS',
                    recorded_at: '2026-11-17T02:15:00.000000Z',
                    unit_name: 'Poli Umum',
                    registration_number: 'RJ-2611-0001',
                    examination_number: 'RJ-2611-0001-01',
                    doctor_name: 'dr. Contoh',
                    ppa_name: 'Ns. Contoh',
                    subjective_text: 'Keluhan utama: Demam sejak 3 hari',
                    objective_text:
                        'Kesadaran: COMPOS MENTIS | TD: 120 / 80 mmHg',
                    assessment_text:
                        'J06.9 - Infeksi saluran napas atas akut (Primer)',
                    plan_text:
                        'Terapi obat: Antipiretik | Resep: Parasetamol 500 mg 10 TAB 3x1',
                },
                {
                    source: 'RME LAMA',
                    recorded_at: '2026-10-02T03:00:00.000000Z',
                    unit_name: 'Poli Umum',
                    registration_number: 'REG-2026-088',
                    examination_number: null,
                    doctor_name: 'dr. Lama',
                    ppa_name: 'Perawat Lama',
                    subjective_text: 'Keluhan utama: Kontrol hipertensi',
                    objective_text: 'TD: 130 / 85 mmHg',
                    assessment_text: 'I10 - Hipertensi esensial',
                    plan_text: 'Terapi obat: Amlodipine 5 mg',
                },
            ],
        },
    },
    layouts: cpptHistoryLayouts,
    load: loadCpptHistory,
});
