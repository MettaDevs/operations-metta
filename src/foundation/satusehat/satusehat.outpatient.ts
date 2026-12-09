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

type QuestionnaireAnswer = {
    valueReference?: SubjectReference;
    valueCoding?: Coding;
    valueBoolean?: boolean;
    valueString?: string;
};
type QuestionnaireItem = {
    linkId: string;
    text?: string;
    answer?: readonly QuestionnaireAnswer[];
    item?: readonly QuestionnaireItem[];
};
type SubjectPayload = { subject: SubjectReference } & (
    | { resourceType: 'Specimen'; encounter?: never; context?: never }
    | {
          resourceType: 'MedicationDispense';
          encounter?: never;
          context: SubjectReference;
      }
    | {
          resourceType: 'QuestionnaireResponse';
          encounter: SubjectReference;
          context?: never;
          questionnaire: string;
          item: readonly QuestionnaireItem[];
      }
    | {
          resourceType: Exclude<
              ClinicalResourceType,
              | 'Specimen'
              | 'MedicationDispense'
              | 'AllergyIntolerance'
              | 'Immunization'
              | 'QuestionnaireResponse'
          >;
          encounter: SubjectReference;
          context?: never;
      }
);
type ClinicalPayload =
    | SubjectPayload
    | {
          resourceType: 'AllergyIntolerance' | 'Immunization';
          patient: SubjectReference;
          subject?: never;
          encounter: SubjectReference;
          context?: never;
      };

export type SummaryReference = {
    section:
        | 'allergies'
        | 'pastIllness'
        | 'presentIllness'
        | 'carePlan'
        | 'laboratory'
        | 'procedure'
        | 'education'
        | 'pharmacy'
        | 'prognosis'
        | 'discharge'
        | 'followUp';
    reference: string;
};
export type PublishClinical = (
    context: ClinicalContext,
) => Promise<readonly SummaryReference[] | void>;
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

function questionnaireRequestRefs(
    items:
        | readonly {
              linkId?: string;
              answer?: readonly {
                  valueReference?: { reference?: string };
              }[];
          }[]
        | undefined,
): string[] {
    const group = items?.find((entry) => entry.linkId === '4');
    return (group?.answer ?? [])
        .map((answer) => answer.valueReference?.reference)
        .filter(
            (ref): ref is string =>
                typeof ref === 'string' && ref.startsWith('MedicationRequest/'),
        )
        .sort();
}

function sameStrings(left: readonly string[], right: readonly string[]) {
    return (
        left.length === right.length &&
        left.every((value, index) => value === right[index])
    );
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
    const payload =
        type === 'QuestionnaireResponse'
            ? facts
            : {
                  ...facts,
                  identifier:
                      type === 'Composition'
                          ? identifier
                          : (identifiers ?? [identifier]),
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
        (facts.resourceType === 'AllergyIntolerance' ||
        facts.resourceType === 'Immunization'
            ? resource.patient?.reference === facts.patient.reference
            : resource.subject?.reference === facts.subject?.reference) &&
        (type === 'Specimen' ||
            (type === 'MedicationDispense'
                ? resource.context?.reference === facts.context?.reference
                : resource.encounter?.reference ===
                  facts.encounter?.reference)) &&
        (facts.resourceType === 'QuestionnaireResponse'
            ? resource.questionnaire === facts.questionnaire &&
              sameStrings(
                  questionnaireRequestRefs(resource.item),
                  questionnaireRequestRefs(facts.item),
              )
            : resource.identifier?.some(
                  (item) =>
                      item.system === identifier.system &&
                      item.value === identifier.value,
              ) === true);
    const identityField =
        type +
        (type === 'QuestionnaireResponse' ? '.questionnaire' : '.identifier');
    const patientScoped =
        type === 'AllergyIntolerance' || type === 'Immunization';
    if (existing?.create_pending) {
        const found = await client.search(
            type,
            patientScoped
                ? { patient: patientIhs }
                : {
                      subject: patientIhs,
                      ...(type === 'Specimen'
                          ? {}
                          : type === 'MedicationDispense'
                            ? { context: encounterId }
                            : { encounter: encounterId }),
                  },
        );
        const [match, duplicate] = found.resources.filter(matches);
        if (found.incomplete || !match || duplicate)
            throw new SatusehatFailure(
                'clinical_reconciliation_required',
                identityField,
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
                identityField,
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
        const duration = exam.illness_duration;
        const onset = [
            [duration?.years, 'tahun'],
            [duration?.months, 'bulan'],
            [duration?.days, 'hari'],
        ]
            .flatMap(([value, unit]) =>
                typeof value === 'number' && value > 0
                    ? [`${value} ${unit}`]
                    : [],
            )
            .join(' ');
        for (const [kind, complaint, sourceCode, collected] of [
            ['chief', exam.chief_complaint, exam.chief_code, primaryComplaints],
            [
                'additional',
                exam.additional_complaint,
                exam.additional_code,
                additionalComplaints,
            ],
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
                        ...concept(
                            sourceCode
                                ? coding(
                                      snomed,
                                      sourceCode.code,
                                      sourceCode.display,
                                  )
                                : mapped('complaint', complaint),
                        ),
                        text: complaint,
                    },
                    ...(kind === 'chief' && onset
                        ? { onsetString: onset }
                        : {}),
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
    published: readonly SummaryReference[] = [],
) {
    const confirmed = (...groups: SummaryReference['section'][]) =>
        [
            ...new Set(
                published
                    .filter((item) => groups.includes(item.section))
                    .map((item) => item.reference),
            ),
        ]
            .sort()
            .map((value) => ({ reference: value }));
    const subsection = (
        title: string,
        code: string,
        entry: SubjectReference[],
        system = loinc,
    ) =>
        entry.length
            ? [{ title, code: concept(coding(system, code)), entry }]
            : [];
    const section = (
        title: string,
        code: string,
        parts: ReturnType<typeof subsection>,
    ) =>
        parts.length
            ? [{ title, code: concept(coding(kemkes, code)), section: parts }]
            : [];
    const anamnesis = [
        ...subsection(
            'Keluhan Utama',
            '10154-3',
            facts.primaryComplaints.map((id) => reference('Condition', id)),
        ),
        ...subsection(
            'Keluhan Penyerta',
            '11450-4',
            facts.additionalComplaints.map((id) => reference('Condition', id)),
        ),
        ...subsection('Riwayat Alergi', '48765-2', confirmed('allergies')),
        ...subsection(
            'Riwayat Penyakit Pribadi Terdahulu',
            '11348-0',
            confirmed('pastIllness'),
        ),
        ...subsection(
            'Riwayat Penyakit Pribadi Sekarang',
            '10164-2',
            confirmed('presentIllness'),
        ),
    ];
    const sections = [
        ...section('Anamnesis', 'TK000003', anamnesis),
        ...section(
            'Pemeriksaan Fisik',
            'TK000007',
            subsection(
                'Tanda Vital',
                '8716-3',
                facts.observations.map((id) => reference('Observation', id)),
            ),
        ),
        ...section(
            'Pemeriksaan Penunjang',
            'TK000009',
            subsection(
                'Hasil Pemeriksaan Laboratorium',
                '11502-2',
                confirmed('laboratory'),
            ),
        ),
        ...section(
            'Diagnosis',
            'TK000004',
            subsection(
                'Diagnosis Akhir',
                '78375-3',
                facts.diagnoses.map((id) => reference('Condition', id)),
            ),
        ),
        ...subsection('Tindakan', 'TK000005', confirmed('procedure'), kemkes),
        ...subsection('Edukasi', '34895-3', confirmed('education')),
        ...subsection(
            'Perencanaan Perawatan',
            '18776-5',
            confirmed('carePlan'),
        ),
        ...section(
            'Farmasi',
            'TK000013',
            subsection('Obat Saat Kunjungan', '42346-7', confirmed('pharmacy')),
        ),
        ...subsection(
            'Kondisi Saat Meninggalkan Rumah Sakit',
            '10184-0',
            confirmed('prognosis', 'discharge'),
        ),
        ...subsection('Rencana Tindak Lanjut', '8653-8', confirmed('followUp')),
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
