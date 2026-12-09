import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import type { Scope } from './satusehat.settings.ts';

const snomed = 'http://snomed.info/sct';
const hl7 = 'http://terminology.hl7.org/CodeSystem/';

const clinicalCodeSource = z.object({
    local_code: z.string(),
    local_name: z.string(),
    snomed_code: z.string().nullable(),
});

const personalIllnessSource = z.object({
    source_field: z.enum(['history_past', 'history_present']),
    code: z.string().regex(/^\d{6,18}$/),
    display: z.string().min(1),
    assertion: z.enum(['present', 'resolved']),
    text: z.string().min(1),
});

export const clinicalHistorySourceSchema = z.object({
    destination_id: z.uuid(),
    examination_id: z.uuid().nullable(),
    doctor_id: z.uuid().nullable(),
    finished_at: z.iso.datetime().nullable(),
    internal_referral: z.boolean(),
    external_referral: z.boolean(),
    referral_destination: z.string().nullable(),
    referral_specialty: z.string().nullable(),
    referral_reason: z.string().nullable(),
    referral_note: z.string().nullable(),
    prognosis: clinicalCodeSource.nullable(),
    discharge: clinicalCodeSource.nullable(),
    follow_up: z.boolean().nullable(),
    follow_up_date: z.iso.date().nullable(),
    illnesses: z.array(personalIllnessSource),
});

export type ReadSatusehatClinicalHistory = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<z.output<typeof clinicalHistorySourceSchema>[]>;

const prognosisDisplay = new Map([
    ['170968001', 'Prognosis good'],
    ['65872000', 'Fair prognosis'],
    ['67334001', 'Guarded prognosis'],
    ['170969009', 'Prognosis bad'],
]);

const seededPrognosis = new Map([
    ['01', { name: 'Sanam (Sembuh)', code: '170968001' }],
    ['02', { name: 'Bonam (Baik)', code: '170968001' }],
    ['03', { name: 'Malam (Buruk/Jelek)', code: '170969009' }],
    [
        '04',
        {
            name: 'Dubia ad Sanam/Bolam (Tidak tentu/Ragu-ragu, cenderung Sembuh/Baik)',
            code: '65872000',
        },
    ],
    [
        '05',
        {
            name: 'Dubia ad Malam (Tidak tentu/Ragu-ragu, cenderung Buruk/Jelek)',
            code: '67334001',
        },
    ],
]);

const dischargeDisplay = new Map([
    ['359746009', "Patient's condition stable"],
    ['162668006', "Patient's condition unstable"],
    ['268910001', "Patient's condition improved"],
]);

const seededDischarge = new Map([
    ['stabil', '359746009'],
    ['tidak stabil', '162668006'],
    ['perbaikan', '268910001'],
]);

function concept(system: string, code: string, display: string) {
    return { coding: [{ system, code, display }] };
}

function mappingRequired(resource: string, field: string, key: string): never {
    const error = new SatusehatFailure(resource, field);
    error.resourceKey = key;
    throw error;
}

function prognosisConcept(
    source: z.output<typeof clinicalCodeSource>,
    key: string,
) {
    const seed = seededPrognosis.get(source.local_code);
    const code =
        source.snomed_code ??
        (seed?.name === source.local_name ? seed.code : undefined);
    const display = code ? prognosisDisplay.get(code) : undefined;
    if (!code || !display)
        mappingRequired(
            'prognosis_mapping_required',
            'ClinicalImpression.prognosisCodeableConcept',
            key,
        );
    return concept(snomed, code, display);
}

function dischargeConcept(
    source: z.output<typeof clinicalCodeSource>,
    key: string,
) {
    const name = source.local_name.trim().toLowerCase();
    const local = source.local_code.trim().toLowerCase();
    const code =
        source.snomed_code ??
        (local === name ? seededDischarge.get(local) : undefined);
    const display = code ? dischargeDisplay.get(code) : undefined;
    if (!code || !display)
        mappingRequired(
            'discharge_condition_mapping_required',
            'Condition.code',
            key,
        );
    return concept(snomed, code, display);
}

export async function publishSatusehatClinicalHistory(
    context: ClinicalContext,
    read: ReadSatusehatClinicalHistory,
): Promise<SummaryReference[]> {
    if (context.visit.status !== 'selesai') return [];

    const rows = await read(context.db, context.scope, context.visit.id);
    const references: SummaryReference[] = [];
    const subject = { reference: 'Patient/' + context.patientIhs };
    const encounter = { reference: 'Encounter/' + context.encounterId };

    for (const exam of rows) {
        const examId = exam.examination_id;
        if (!examId) continue;
        for (const illness of exam.illnesses) {
            const isPast = illness.source_field === 'history_past';
            const clinicalCode =
                illness.assertion === 'resolved'
                    ? 'resolved'
                    : isPast
                      ? 'inactive'
                      : 'active';
            const clinicalDisplay =
                clinicalCode === 'resolved'
                    ? 'Resolved'
                    : clinicalCode === 'inactive'
                      ? 'Inactive'
                      : 'Active';
            const key = `${isPast ? 'past' : 'present'}-illness-${examId}-${illness.code}`;
            const id = await deliver(context, key, {
                resourceType: 'Condition',
                clinicalStatus: concept(
                    hl7 + 'condition-clinical',
                    clinicalCode,
                    clinicalDisplay,
                ),
                category: [
                    concept(
                        hl7 + 'condition-category',
                        'problem-list-item',
                        'Problem List Item',
                    ),
                ],
                code: {
                    ...concept(snomed, illness.code, illness.display),
                    text: illness.text,
                },
                subject,
                encounter,
            });
            references.push({
                section: isPast ? 'pastIllness' : 'presentIllness',
                reference: 'Condition/' + id,
            });
        }
        if (!exam.prognosis) continue;
        const key = 'prognosis-' + examId;
        const prognosis = prognosisConcept(exam.prognosis, key);
        const assessor = exam.doctor_id
            ? {
                  reference:
                      'Practitioner/' +
                      (await context.practitioner(exam.doctor_id)),
              }
            : undefined;
        const id = await deliver(context, key, {
            resourceType: 'ClinicalImpression',
            status: 'completed',
            code: concept(snomed, '20481000', 'Determination of prognosis'),
            subject,
            encounter,
            ...(assessor ? { assessor } : {}),
            prognosisCodeableConcept: [prognosis],
        });
        references.push({
            section: 'prognosis',
            reference: 'ClinicalImpression/' + id,
        });
    }

    const terminal = rows.find(
        (row) => !row.internal_referral && row.finished_at !== null,
    );
    if (!terminal) return references;

    const discharge = terminal.discharge;
    const other =
        discharge &&
        !discharge.snomed_code &&
        discharge.local_code.toLowerCase() === 'lain-lain' &&
        discharge.local_name.toLowerCase() === 'lain-lain';
    if (discharge && !other) {
        const key = 'discharge-condition-' + context.visit.id;
        const id = await deliver(context, key, {
            resourceType: 'Condition',
            clinicalStatus: concept(
                hl7 + 'condition-clinical',
                'active',
                'Active',
            ),
            category: [
                concept(
                    hl7 + 'condition-category',
                    'problem-list-item',
                    'Problem List Item',
                ),
            ],
            code: dischargeConcept(discharge, key),
            subject,
            encounter,
        });
        references.push({ section: 'discharge', reference: 'Condition/' + id });
    }

    const requestDoctorId =
        terminal.doctor_id ??
        [...rows].reverse().find((row) => row.doctor_id)?.doctor_id;
    async function serviceRequester(key: string) {
        if (!requestDoctorId)
            mappingRequired(
                'practitioner_missing',
                'ServiceRequest.requester',
                key,
            );
        return {
            reference:
                'Practitioner/' + (await context.practitioner(requestDoctorId)),
        };
    }

    if (terminal.follow_up) {
        const key = 'follow-up-' + context.visit.id;
        if (!terminal.follow_up_date)
            mappingRequired(
                'follow_up_date_required',
                'ServiceRequest.occurrenceDateTime',
                key,
            );
        const requester = await serviceRequester(key);
        const id = await deliver(context, key, {
            resourceType: 'ServiceRequest',
            status: 'active',
            intent: 'plan',
            category: [concept(snomed, '3457005', 'Patient referral')],
            code: concept(snomed, '185389009', 'Follow-up visit'),
            subject,
            encounter,
            occurrenceDateTime: `${terminal.follow_up_date}T00:00:00Z`,
            requester,
            performer: [requester],
        });
        references.push({
            section: 'followUp',
            reference: 'ServiceRequest/' + id,
        });
    }

    if (terminal.external_referral) {
        const key = 'referral-' + context.visit.id;
        const target = terminal.referral_destination?.trim();
        if (!target)
            mappingRequired(
                'referral_destination_required',
                'ServiceRequest.patientInstruction',
                key,
            );
        const requester = await serviceRequester(key);
        const specialty = terminal.referral_specialty?.trim();
        const reason = terminal.referral_reason?.trim();
        const note = terminal.referral_note?.trim();
        const instruction = specialty ? `${target} (${specialty})` : target;
        const id = await deliver(context, key, {
            resourceType: 'ServiceRequest',
            status: 'active',
            intent: 'original-order',
            category: [concept(snomed, '3457005', 'Patient referral')],
            code: {
                coding: [{ system: snomed, code: '737492002' }],
                text: instruction,
            },
            subject,
            encounter,
            ...(terminal.finished_at
                ? { authoredOn: terminal.finished_at }
                : {}),
            requester,
            performer: [{ display: instruction }],
            ...(reason ? { reasonCode: [{ text: reason }] } : {}),
            patientInstruction: instruction,
            ...(note ? { note: [{ text: note }] } : {}),
        });
        references.push({
            section: 'followUp',
            reference: 'ServiceRequest/' + id,
        });
    }
    return references;
}
