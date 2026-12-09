import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import { scopeArgs, type Scope } from './satusehat.settings.ts';

const snomed = 'http://snomed.info/sct';
const icd9cm = 'http://hl7.org/fhir/sid/icd-9-cm';

const timingFields = {
    started_at: z.iso.datetime().nullable(),
    ended_at: z.iso.datetime().nullable(),
    finished_at: z.iso.datetime().nullable(),
};

export const performedProcedureSourceSchema = z.object({
    id: z.uuid(),
    code: z.string().min(1),
    name: z.string().min(1),
    doctor_id: z.uuid().nullable(),
    diagnosis_id: z.uuid().nullable(),
    ...timingFields,
});

export const educationProcedureSourceSchema = z.object({
    examination_id: z.uuid(),
    code: z.string().regex(/^\d{6,18}$/),
    display: z.string().min(1),
    text: z.string().min(1),
    doctor_id: z.uuid().nullable(),
    ...timingFields,
});

export const satusehatProcedureSourceSchema = z.object({
    performed: z.array(performedProcedureSourceSchema),
    educations: z.array(educationProcedureSourceSchema),
});

export type ReadSatusehatProcedures = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<z.output<typeof satusehatProcedureSourceSchema>>;

function performedTiming(
    row: Pick<
        z.output<typeof performedProcedureSourceSchema>,
        'started_at' | 'ended_at' | 'finished_at'
    >,
    fallback: string | null,
) {
    if (row.started_at)
        return {
            performedPeriod: {
                start: row.started_at,
                ...(row.ended_at ? { end: row.ended_at } : {}),
            },
        };
    const instant = row.ended_at ?? row.finished_at ?? fallback;
    return instant ? { performedDateTime: instant } : {};
}

async function resolvePerformer(
    context: ClinicalContext,
    doctorId: string | null,
) {
    if (!doctorId) return undefined;
    return [
        {
            actor: {
                reference:
                    'Practitioner/' + (await context.practitioner(doctorId)),
            },
        },
    ];
}

export async function publishSatusehatProcedures(
    context: ClinicalContext,
    read: ReadSatusehatProcedures,
): Promise<SummaryReference[]> {
    if (context.visit.status !== 'selesai') return [];

    const source = await read(context.db, context.scope, context.visit.id);
    if (!source.performed.length && !source.educations.length) return [];

    const diagnosisIds = new Map<string, string>();
    if (source.performed.some((row) => row.diagnosis_id !== null)) {
        const rows = await context.db.rows(
            z.object({ resource_key: z.string(), remote_id: z.string() }),
            `select resource_key, remote_id from satusehat_clinical_resources
             where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3
               and resource_key like 'diagnosis-%' and remote_id is not null`,
            [...scopeArgs(context.scope), context.visit.id],
        );
        for (const row of rows)
            diagnosisIds.set(row.resource_key, row.remote_id);
    }

    const subject = { reference: 'Patient/' + context.patientIhs };
    const encounter = { reference: 'Encounter/' + context.encounterId };
    const references: SummaryReference[] = [];

    for (const row of source.performed) {
        const performer = await resolvePerformer(context, row.doctor_id);
        const conditionId = row.diagnosis_id
            ? diagnosisIds.get('diagnosis-' + row.diagnosis_id)
            : undefined;
        const id = await deliver(context, 'procedure-' + row.id, {
            resourceType: 'Procedure',
            status: 'completed',
            code: {
                coding: [{ system: icd9cm, code: row.code, display: row.name }],
                text: row.name,
            },
            subject,
            encounter,
            ...performedTiming(row, context.visit.finished_at),
            ...(performer ? { performer } : {}),
            ...(conditionId
                ? {
                      reasonReference: [
                          { reference: 'Condition/' + conditionId },
                      ],
                  }
                : {}),
        });
        references.push({ section: 'procedure', reference: 'Procedure/' + id });
    }

    for (const row of source.educations) {
        const performer = await resolvePerformer(context, row.doctor_id);
        const id = await deliver(
            context,
            `education-${row.examination_id}-${row.code}`,
            {
                resourceType: 'Procedure',
                status: 'completed',
                category: {
                    coding: [
                        {
                            system: snomed,
                            code: '409073007',
                            display: 'Education',
                        },
                    ],
                },
                code: {
                    coding: [
                        {
                            system: snomed,
                            code: row.code,
                            display: row.display,
                        },
                    ],
                    text: row.text,
                },
                subject,
                encounter,
                ...performedTiming(row, context.visit.finished_at),
                ...(performer ? { performer } : {}),
            },
        );
        references.push({ section: 'education', reference: 'Procedure/' + id });
    }

    return references;
}
