import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import {
    SatusehatFailure,
    type ClinicalResourceType,
    type FhirResource,
    type SatusehatClient,
} from './satusehat.client.ts';
import type { VisitSource } from './satusehat.encounter.ts';
import { facilityArgs, scopeArgs, type Scope } from './satusehat.settings.ts';

const loinc = 'http://loinc.org';
const kemkes = 'http://terminology.kemkes.go.id';
const hl7 = 'http://terminology.hl7.org/CodeSystem/';
const icd10 = 'http://hl7.org/fhir/sid/icd-10';
const snomed = 'http://snomed.info/sct';

export const outpatientCodeInput = z.object({
    facility_id: z.uuid().optional(),
    source_kind: z.enum(['diagnosis', 'complaint', 'consciousness']),
    source_value: z.string().trim().min(1).max(500),
    snomed_code: z.string().regex(/^\d{6,18}$/),
    snomed_display: z.string().trim().min(1).max(250),
});
export function outpatientCodeKey(kind: string, value: string) {
    return kind === 'diagnosis'
        ? value.trim().toUpperCase()
        : value.trim().toLowerCase();
}

type Coding = { system: string; code: string; display?: string };
type Identifier = { system: string; value: string };
type SubjectReference = { reference: string };
const coding = (system: string, code: string, display?: string): Coding => ({
    system,
    code,
    ...(display ? { display } : {}),
});
const concept = (...value: Coding[]) => ({ coding: value });
const reference = (type: string, id: string) => ({
    reference: type + '/' + id,
});

type ClinicalPayload = { subject: SubjectReference } & (
    | { resourceType: 'Specimen'; encounter?: never; context?: never }
    | {
          resourceType: 'MedicationDispense';
          encounter?: never;
          context: SubjectReference;
      }
    | {
          resourceType: Exclude<
              ClinicalResourceType,
              'Specimen' | 'MedicationDispense'
          >;
          encounter: SubjectReference;
          context?: never;
      }
);
export type ClinicalContext = {
    db: Database;
    scope: Scope;
    visit: VisitSource;
    organizationId: string;
    encounterId: string;
    patientIhs: string;
    client: SatusehatClient;
    practitioner: (id: string) => Promise<string>;
};

export async function deliver(
    context: ClinicalContext,
    resourceKey: string,
    facts: ClinicalPayload & Record<string, unknown>,
    identifiers?: readonly [Identifier, ...Identifier[]],
) {
    try {
        return await writeClinicalResource(
            context,
            resourceKey,
            facts,
            identifiers,
        );
    } catch (error) {
        if (error instanceof SatusehatFailure) error.resourceKey = resourceKey;
        throw error;
    }
}

async function writeClinicalResource(
    context: ClinicalContext,
    resourceKey: string,
    facts: ClinicalPayload & Record<string, unknown>,
    identifiers?: readonly [Identifier, ...Identifier[]],
) {
    const {
        db,
        scope,
        visit,
        client,
        organizationId,
        encounterId,
        patientIhs,
    } = context;
    const type = facts.resourceType;
    const storageKey = [...scopeArgs(scope), visit.id, resourceKey];
    const identifier = identifiers?.[0] ?? {
        system: `http://sys-ids.kemkes.go.id/${type.toLowerCase()}/${organizationId}`,
        value: `${visit.number}:${resourceKey}`,
    };
    const payload = {
        ...facts,
        identifier:
            type === 'Composition' ? identifier : (identifiers ?? [identifier]),
    };
    const hash = createHash('sha256')
        .update(JSON.stringify(payload))
        .digest('hex');
    const existing = await db.one(
        z.object({
            remote_id: z.string().nullable(),
            payload_hash: z.string().nullable(),
            create_pending: z.boolean(),
        }),
        `select remote_id, payload_hash, create_pending from satusehat_clinical_resources
         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and resource_key = $4`,
        storageKey,
    );
    let id = existing?.remote_id ?? undefined;
    if (id && existing?.payload_hash === hash) return id;

    const matches = (resource: FhirResource) =>
        resource.subject?.reference === facts.subject.reference &&
        (type === 'Specimen' ||
            (type === 'MedicationDispense'
                ? resource.context?.reference === facts.context?.reference
                : resource.encounter?.reference ===
                  facts.encounter?.reference)) &&
        resource.identifier?.some(
            (item) =>
                item.system === identifier.system &&
                item.value === identifier.value,
        ) === true;
    if (existing?.create_pending) {
        const found = await client.search(type, {
            subject: patientIhs,
            ...(type === 'Specimen'
                ? {}
                : type === 'MedicationDispense'
                  ? { context: encounterId }
                  : { encounter: encounterId }),
        });
        const [match, duplicate] = found.resources.filter(matches);
        if (found.incomplete || !match || duplicate)
            throw new SatusehatFailure(
                'clinical_reconciliation_required',
                type + '.identifier',
                undefined,
                undefined,
                undefined,
                true,
            );
        id = match.id;
        await db.execute(
            `update satusehat_clinical_resources set remote_id = $5, create_pending = false
            where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and resource_key = $4`,
            [...storageKey, id],
        );
    }
    if (!id) {
        await db.execute(
            `insert into satusehat_clinical_resources (tenant_id, legal_entity_id, visit_id, resource_key, create_pending)
            values ($1, $2, $3, $4, true) on conflict (tenant_id, legal_entity_id, visit_id, resource_key)
            do update set create_pending = true`,
            storageKey,
        );
    }
    try {
        const sent = await client.write(
            type,
            id ? { ...payload, id } : payload,
            id,
        );
        if (!matches(sent))
            throw new SatusehatFailure(
                'invalid_clinical_response',
                type + '.identifier',
                undefined,
                undefined,
                undefined,
                !id,
            );
        await db.execute(
            `update satusehat_clinical_resources set remote_id = $5, payload_hash = $6, create_pending = false
            where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and resource_key = $4`,
            [...storageKey, sent.id, hash],
        );
        return sent.id;
    } catch (error) {
        if (!id && error instanceof SatusehatFailure && !error.uncertain)
            await db.execute(
                `update satusehat_clinical_resources set create_pending = false
                where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and resource_key = $4`,
                storageKey,
            );
        throw error;
    }
}

const numericVitals = [
    ['systolic', '8480-6', 'Systolic blood pressure', 'mm[Hg]', 'mmHg'],
    ['diastolic', '8462-4', 'Diastolic blood pressure', 'mm[Hg]', 'mmHg'],
    ['height', '8302-2', 'Body height', 'cm', 'cm'],
    ['weight', '29463-7', 'Body weight', 'kg', 'kg'],
    [
        'waist',
        '8280-0',
        'Waist Circumference at umbilicus by Tape measure',
        'cm',
        'cm',
    ],
    ['pulse', '8867-4', 'Heart rate', '{beats}/min', 'beats/minute'],
    ['respiratory', '9279-1', 'Respiratory rate', '/min', 'breaths/minute'],
    [
        'oxygen',
        '59408-5',
        'Oxygen saturation in Arterial blood by Pulse oximetry',
        '%',
        '%',
    ],
    ['temperature', '8310-5', 'Body temperature', 'Cel', 'C'],
] as const;

export async function outpatientFacts(
    context: ClinicalContext,
    existingCondition: (
        diagnosis: VisitSource['diagnoses'][number],
    ) => Promise<string | undefined>,
) {
    const { db, scope, visit, encounterId, patientIhs, practitioner } = context;
    const subject = reference('Patient', patientIhs);
    const encounter = reference('Encounter', encounterId);
    const mappings = await db.rows(
        outpatientCodeInput.omit({ facility_id: true }),
        `select source_kind, source_value, snomed_code, snomed_display from satusehat_diagnosis_codes
         where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3`,
        facilityArgs(scope),
    );
    function mapped(
        kind: z.output<typeof outpatientCodeInput>['source_kind'],
        value: string,
    ) {
        const key = outpatientCodeKey(kind, value);
        const row = mappings.find(
            (entry) => entry.source_kind === kind && entry.source_value === key,
        );
        if (!row)
            throw new SatusehatFailure(
                kind === 'diagnosis'
                    ? 'condition_mapping_required'
                    : `${kind}_mapping_required`,
                kind === 'consciousness'
                    ? 'Observation.valueCodeableConcept'
                    : 'Condition.code',
            );
        return coding(snomed, row.snomed_code, row.snomed_display);
    }
    const author = [...visit.examinations]
        .reverse()
        .find((exam) => exam.doctor_id)?.doctor_id;
    if (!author)
        throw new SatusehatFailure(
            'resume_author_required',
            'Composition.author',
        );
    if (!visit.finished_at)
        throw new SatusehatFailure('resume_date_required', 'Composition.date');
    const authorIhs = await practitioner(author);
    const diagnoses: string[] = [];
    const primaryComplaints: string[] = [];
    const additionalComplaints: string[] = [];
    const observations: string[] = [];
    for (const diagnosis of visit.diagnoses) {
        const linked = await existingCondition(diagnosis);
        diagnoses.push(
            linked ??
                (await deliver(context, 'diagnosis-' + diagnosis.id, {
                    resourceType: 'Condition',
                    clinicalStatus: concept(
                        coding(hl7 + 'condition-clinical', 'active'),
                    ),
                    verificationStatus: concept(
                        coding(hl7 + 'condition-ver-status', 'confirmed'),
                    ),
                    category: [
                        concept(
                            coding(
                                hl7 + 'condition-category',
                                'encounter-diagnosis',
                                'Encounter Diagnosis',
                            ),
                        ),
                    ],
                    code: concept(
                        coding(icd10, diagnosis.code, diagnosis.name),
                        mapped('diagnosis', diagnosis.code),
                    ),
                    subject,
                    encounter,
                })),
        );
    }
    for (const exam of visit.examinations) {
        for (const [kind, complaint, collected] of [
            ['chief', exam.chief_complaint, primaryComplaints],
            ['additional', exam.additional_complaint, additionalComplaints],
        ] as const) {
            if (!complaint?.trim()) continue;
            collected.push(
                await deliver(context, kind + '-' + exam.id, {
                    resourceType: 'Condition',
                    clinicalStatus: concept(
                        coding(hl7 + 'condition-clinical', 'active'),
                    ),
                    category: [
                        kind === 'chief'
                            ? concept(
                                  coding(
                                      kemkes,
                                      'chief-complaint',
                                      'Chief Complaint',
                                  ),
                              )
                            : concept(
                                  coding(
                                      hl7 + 'condition-category',
                                      'problem-list-item',
                                      'Problem List Item',
                                  ),
                              ),
                    ],
                    code: {
                        ...concept(mapped('complaint', complaint)),
                        text: complaint,
                    },
                    subject,
                    encounter,
                }),
            );
        }

        const vital = exam.vital;
        if (!vital) continue;
        const results = numericVitals.flatMap(
            ([key, code, display, unitCode, unit]) => {
                const value = vital[key];
                return value === null
                    ? []
                    : [
                          {
                              code,
                              display,
                              result: {
                                  valueQuantity: {
                                      value,
                                      unit,
                                      system: 'http://unitsofmeasure.org',
                                      code: unitCode,
                                  },
                              },
                          },
                      ];
            },
        );
        const values: { code: string; display: string; result: object }[] = [
            ...results,
        ];
        if (vital.consciousness?.trim())
            values.push({
                code: '67775-7',
                display: 'Level of responsiveness',
                result: {
                    valueCodeableConcept: concept(
                        mapped('consciousness', vital.consciousness),
                    ),
                },
            });
        if (!values.length) continue;
        if (!vital.performer_id)
            throw new SatusehatFailure(
                'vital_performer_required',
                'Observation.performer',
            );
        const performer = reference(
            'Practitioner',
            await practitioner(vital.performer_id),
        );
        for (const { code, display, result } of values) {
            observations.push(
                await deliver(context, 'vital-' + exam.id + '-' + code, {
                    resourceType: 'Observation',
                    status: 'final',
                    category: [
                        concept(
                            coding(
                                hl7 + 'observation-category',
                                code === '67775-7' ? 'exam' : 'vital-signs',
                                code === '67775-7' ? 'Exam' : 'Vital Signs',
                            ),
                        ),
                    ],
                    code: concept(coding(loinc, code, display)),
                    subject,
                    encounter,
                    effectiveDateTime: vital.measured_at,
                    issued: vital.measured_at,
                    performer: [performer],
                    ...result,
                }),
            );
        }
    }
    return {
        authorIhs,
        finishedAt: visit.finished_at,
        diagnoses,
        primaryComplaints,
        additionalComplaints,
        observations,
    };
}

export async function publishOutpatientSummary(
    context: ClinicalContext,
    facts: Awaited<ReturnType<typeof outpatientFacts>>,
) {
    const subsection = (
        code: string,
        title: string,
        type: ClinicalResourceType,
        ids: string[],
    ) => ({
        title,
        code: concept(coding(loinc, code)),
        entry: ids.map((id) => reference(type, id)),
    });
    const anamnesis = [
        ...(facts.primaryComplaints.length
            ? [
                  subsection(
                      '10154-3',
                      'Keluhan Utama',
                      'Condition',
                      facts.primaryComplaints,
                  ),
              ]
            : []),
        ...(facts.additionalComplaints.length
            ? [
                  subsection(
                      '11450-4',
                      'Keluhan Penyerta',
                      'Condition',
                      facts.additionalComplaints,
                  ),
              ]
            : []),
    ];
    const sections = [
        ...(anamnesis.length
            ? [
                  {
                      title: 'Anamnesis',
                      code: concept(coding(kemkes, 'TK000003')),
                      section: anamnesis,
                  },
              ]
            : []),
        ...(facts.observations.length
            ? [
                  {
                      title: 'Pemeriksaan Fisik',
                      code: concept(coding(kemkes, 'TK000007')),
                      section: [
                          subsection(
                              '8716-3',
                              'Tanda Vital',
                              'Observation',
                              facts.observations,
                          ),
                      ],
                  },
              ]
            : []),
        ...(facts.diagnoses.length
            ? [
                  {
                      title: 'Diagnosis',
                      code: concept(coding(kemkes, 'TK000004')),
                      section: [
                          subsection(
                              '78375-3',
                              'Diagnosis Akhir',
                              'Condition',
                              facts.diagnoses,
                          ),
                      ],
                  },
              ]
            : []),
    ];
    if (!sections.length)
        throw new SatusehatFailure(
            'resume_sections_required',
            'Composition.section',
        );
    return deliver(context, 'resume', {
        resourceType: 'Composition',
        status: 'final',
        type: concept(
            coding(loinc, '88645-7', 'Outpatient hospital Discharge summary'),
        ),
        category: [concept(coding(loinc, 'LP173421-1', 'Report'))],
        subject: reference('Patient', context.patientIhs),
        encounter: reference('Encounter', context.encounterId),
        date: facts.finishedAt,
        author: [reference('Practitioner', facts.authorIhs)],
        custodian: reference('Organization', context.organizationId),
        title: 'Resume medis rawat jalan',
        section: sections,
    });
}
