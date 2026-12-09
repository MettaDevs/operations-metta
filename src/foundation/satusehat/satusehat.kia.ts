import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import { facilityArgs, scopeArgs, type Scope } from './satusehat.settings.ts';

const loinc = 'http://loinc.org';
const ucum = 'http://unitsofmeasure.org';
const hl7ObsCategory =
    'http://terminology.hl7.org/CodeSystem/observation-category';
const episodeTypeSystem =
    'http://terminology.kemkes.go.id/CodeSystem/episodeofcare-type';
const whoAncCustom =
    'http://fhir.org/guides/who/anc-cds/CodeSystem/anc-custom-codes';
const kemkesAncCustom =
    'http://terminology.kemkes.go.id/CodeSystem/anc-custom-codes';
const ancQuestionnaireUrl = 'https://fhir.kemkes.go.id/Questionnaire/Q0002';

type Coding = { system: string; code: string; display?: string };
const coding = (system: string, code: string, display?: string): Coding => ({
    system,
    code,
    ...(display ? { display } : {}),
});
const concept = (...value: Coding[]) => ({ coding: value });
const reference = (type: string, id: string) => ({
    reference: type + '/' + id,
});
const toFhirDateTime = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+00:00` : value;

const kiaEpisodeSchema = z.object({
    id: z.uuid(),
    pregnancy_number: z.number().int().positive(),
    status: z.enum(['aktif', 'selesai', 'batal']),
    close_reason: z.string().nullable(),
    started_at: z.iso.date(),
    ended_at: z.iso.date().nullable(),
    delivery_date: z.iso.date().nullable(),
    hpht: z.iso.date().nullable(),
    hpl: z.iso.date().nullable(),
    gravida: z.number().int().nullable(),
    partus: z.number().int().nullable(),
    abortus: z.number().int().nullable(),
    pre_pregnancy_weight_kg: z.number().nullable(),
    kspr_score: z.number().int(),
    kspr_category: z.string(),
});

const kiaAncSchema = z.object({
    id: z.uuid(),
    occurred_at: z.iso.datetime(),
    visit_code: z.enum(['K1', 'K2', 'K3', 'K4', 'K5', 'K6']),
    trimester: z.number().int().nullable(),
    gestational_weeks: z.number().int().nullable(),
    gestational_days: z.number().int().nullable(),
    weight_kg: z.number().nullable(),
    height_cm: z.number().nullable(),
    lila_cm: z.number().nullable(),
    tfu_cm: z.number().nullable(),
    fhr_bpm: z.number().int().nullable(),
    estimated_fetal_weight_g: z.number().int().nullable(),
    presentation: z.string().nullable(),
    systolic: z.number().int().nullable(),
    diastolic: z.number().int().nullable(),
    map: z.number().nullable(),
    fe_given: z.boolean(),
    fe_count: z.number().int().nullable(),
    hemoglobin: z.number().nullable(),
    hbsag: z.string().nullable(),
    hiv: z.string().nullable(),
    syphilis: z.string().nullable(),
    proteinuria: z.string().nullable(),
    preeclampsia_risk: z.string().nullable(),
    usg_done: z.boolean(),
    usg_conclusion: z.string().nullable(),
    counseling_topics: z.array(z.string()),
    counseling_note: z.string().nullable(),
    next_visit_date: z.iso.date().nullable(),
    performer_id: z.uuid().nullable(),
});

const kiaPncSchema = z.object({
    id: z.uuid(),
    occurred_at: z.iso.datetime(),
    visit_code: z.enum(['KF1', 'KF2', 'KF3', 'KF4']),
    delivery_date: z.iso.date().nullable(),
    day_number: z.number().int().nullable(),
    systolic: z.number().int().nullable(),
    diastolic: z.number().int().nullable(),
    temperature: z.number().nullable(),
    tfu_nifas: z.string().nullable(),
    uterine_contraction: z.string().nullable(),
    lochia_color: z.string().nullable(),
    breastfeeding: z.string().nullable(),
    vitamin_a_given: z.boolean(),
    fe_given: z.boolean(),
    post_partum_kb: z.boolean(),
    kb_method: z.string().nullable(),
    complication_notes: z.array(z.string()),
    performer_id: z.uuid().nullable(),
});

export const kiaSatusehatSchema = z.object({
    episode: kiaEpisodeSchema.nullable(),
    anc: kiaAncSchema.nullable(),
    pnc: kiaPncSchema.nullable(),
});

export type KiaSatusehatSource = z.output<typeof kiaSatusehatSchema>;
export type ReadSatusehatKia = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<KiaSatusehatSource | null | undefined>;

const storedEpisodeSchema = z.object({
    remote_id: z.string().nullable(),
    status: z.enum(['active', 'finished', 'cancelled']),
    period_start: z.string(),
    period_end: z.string().nullable(),
    payload_hash: z.string().nullable(),
    create_pending: z.boolean(),
});

const remoteEpisodeStateSchema = z.looseObject({
    status: z.string().optional(),
    period: z
        .object({
            start: z.string().optional(),
            end: z.string().optional(),
        })
        .optional(),
    statusHistory: z
        .array(
            z.looseObject({
                status: z.string().optional(),
                period: z
                    .object({
                        start: z.string().optional(),
                        end: z.string().optional(),
                    })
                    .optional(),
            }),
        )
        .optional(),
});

type ProgramType = 'ANC' | 'PNC';

function episodeResourceKey(programType: ProgramType, localEpisodeId: string) {
    return `kia-episode-${programType.toLowerCase()}-${localEpisodeId}`;
}

function fallbackPerformerId(context: ClinicalContext): string | undefined {
    for (const exam of context.visit.examinations) {
        if (exam.doctor_id) return exam.doctor_id;
    }
    for (const destination of context.visit.destinations) {
        if (destination.doctor_id) return destination.doctor_id;
        if (destination.scheduled_id) return destination.scheduled_id;
        if (destination.nurse_id) return destination.nurse_id;
    }
    return undefined;
}

async function resolvePerformer(
    context: ClinicalContext,
    performerId: string | null,
) {
    const resolvedId = performerId ?? fallbackPerformerId(context);
    if (!resolvedId) {
        throw new SatusehatFailure(
            'kia_performer_required',
            'Observation.performer',
        );
    }
    return reference('Practitioner', await context.practitioner(resolvedId));
}

async function ensureEpisodeOfCare(
    context: ClinicalContext,
    input: {
        programType: ProgramType;
        localEpisodeId: string;
        periodStart: string;
        closeTarget: 'finished' | 'cancelled' | null;
        periodEnd: string | null;
    },
): Promise<string | undefined> {
    const { db, scope, visit, organizationId, patientIhs, client } = context;
    const { programType, localEpisodeId, periodStart, closeTarget, periodEnd } =
        input;
    const episodeKey = [...facilityArgs(scope), programType, localEpisodeId];

    const stored = await db.one(
        storedEpisodeSchema,
        `select remote_id, status, period_start::text, period_end::text, payload_hash, create_pending
         from satusehat_episodes_of_care
         where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
           and program_type = $4 and local_episode_id = $5`,
        episodeKey,
    );

    if (
        closeTarget === 'cancelled' &&
        !stored?.remote_id &&
        !stored?.create_pending
    ) {
        return undefined;
    }

    const fhirPeriodStart = toFhirDateTime(periodStart);
    const fhirPeriodEnd = periodEnd ? toFhirDateTime(periodEnd) : null;
    const createPayload = {
        resourceType: 'EpisodeOfCare',
        status: 'active',
        type: [
            concept(
                coding(
                    episodeTypeSystem,
                    programType,
                    programType === 'ANC' ? 'Antenatal care' : 'Postnatal care',
                ),
            ),
        ],
        patient: reference('Patient', patientIhs),
        managingOrganization: reference('Organization', organizationId),
        period: { start: fhirPeriodStart },
    };
    const payloadHash = createHash('sha256')
        .update(JSON.stringify(createPayload))
        .digest('hex');

    let remoteId = stored?.remote_id ?? undefined;
    let isOwnedByOrg = true;
    if (!remoteId) {
        const found = await client.search('EpisodeOfCare', {
            patient: patientIhs,
            type: programType,
            status: 'active',
        });
        const validPatientActive = found.resources.filter(
            (resource) =>
                (!resource.patient ||
                    resource.patient.reference === `Patient/${patientIhs}`) &&
                (!resource.status || resource.status === 'active'),
        );
        const ownMatches = validPatientActive.filter(
            (resource) =>
                resource.managingOrganization?.reference ===
                `Organization/${organizationId}`,
        );
        const [ownMatch, ownDuplicate] = ownMatches;
        const [sharedMatch] = ownMatches.length ? [] : validPatientActive;
        const match = ownMatch ?? sharedMatch;
        if (!ownMatch && sharedMatch) isOwnedByOrg = false;
        if (found.incomplete || ownDuplicate) {
            throw new SatusehatFailure(
                'episode_reconciliation_required',
                'EpisodeOfCare',
                undefined,
                undefined,
                undefined,
                true,
            );
        }
        if (match) {
            remoteId = match.id;
            await db.execute(
                `insert into satusehat_episodes_of_care
                    (tenant_id, legal_entity_id, facility_id, program_type, local_episode_id,
                     patient_id, remote_id, status, period_start, payload_hash, create_pending, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, false, now() at time zone 'utc')
                 on conflict (tenant_id, legal_entity_id, facility_id, program_type, local_episode_id)
                 do update set remote_id = $7, payload_hash = $9, create_pending = false,
                               updated_at = now() at time zone 'utc'`,
                [
                    ...episodeKey,
                    visit.patient_id,
                    remoteId,
                    periodStart,
                    payloadHash,
                ],
            );
        } else {
            if (stored?.create_pending) {
                throw new SatusehatFailure(
                    'episode_reconciliation_required',
                    'EpisodeOfCare',
                    undefined,
                    undefined,
                    undefined,
                    true,
                );
            }
            await db.execute(
                `insert into satusehat_episodes_of_care
                    (tenant_id, legal_entity_id, facility_id, program_type, local_episode_id,
                     patient_id, status, period_start, create_pending, updated_at)
                 values ($1, $2, $3, $4, $5, $6, 'active', $7, true, now() at time zone 'utc')
                 on conflict (tenant_id, legal_entity_id, facility_id, program_type, local_episode_id)
                 do update set create_pending = true, updated_at = now() at time zone 'utc'`,
                [...episodeKey, visit.patient_id, periodStart],
            );
            try {
                const created = await client.write(
                    'EpisodeOfCare',
                    createPayload,
                );
                remoteId = created.id;
            } catch (error) {
                if (error instanceof SatusehatFailure && !error.uncertain) {
                    await db.execute(
                        `update satusehat_episodes_of_care
                         set create_pending = false, updated_at = now() at time zone 'utc'
                         where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
                           and program_type = $4 and local_episode_id = $5`,
                        episodeKey,
                    );
                }
                throw error;
            }
            await db.execute(
                `update satusehat_episodes_of_care
                 set remote_id = $6, payload_hash = $7, create_pending = false,
                     updated_at = now() at time zone 'utc'
                 where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
                   and program_type = $4 and local_episode_id = $5`,
                [...episodeKey, remoteId, payloadHash],
            );
        }
    }

    await db.execute(
        `insert into satusehat_clinical_resources
            (tenant_id, legal_entity_id, visit_id, resource_key, remote_id, create_pending)
         values ($1, $2, $3, $4, $5, false)
         on conflict (tenant_id, legal_entity_id, visit_id, resource_key)
         do update set remote_id = $5, create_pending = false`,
        [
            ...scopeArgs(scope),
            visit.id,
            episodeResourceKey(programType, localEpisodeId),
            remoteId,
        ],
    );

    if (closeTarget && fhirPeriodEnd && stored?.status !== closeTarget) {
        const current = await client.read('EpisodeOfCare', remoteId);
        const currentOrgRef = current.managingOrganization?.reference;
        if (
            currentOrgRef &&
            currentOrgRef !== `Organization/${organizationId}`
        ) {
            isOwnedByOrg = false;
        }
        const parsed = remoteEpisodeStateSchema.safeParse(current);
        const remote = parsed.success ? parsed.data : {};
        if (remote.status !== closeTarget && isOwnedByOrg) {
            const ops: {
                op: 'add' | 'replace' | 'remove';
                path: string;
                value?: unknown;
            }[] = [
                {
                    op: remote.status !== undefined ? 'replace' : 'add',
                    path: '/status',
                    value: closeTarget,
                },
                remote.period
                    ? {
                          op:
                              remote.period.end !== undefined
                                  ? 'replace'
                                  : 'add',
                          path: '/period/end',
                          value: fhirPeriodEnd,
                      }
                    : {
                          op: 'add',
                          path: '/period',
                          value: { start: fhirPeriodStart, end: fhirPeriodEnd },
                      },
            ];
            const history = remote.statusHistory;
            if (history && history.length > 0) {
                const matchedIndex = history.findIndex(
                    (entry) => entry.status === 'active' && !entry.period?.end,
                );
                const activeIndex =
                    matchedIndex >= 0
                        ? matchedIndex
                        : history[0] && !history[0].period?.end
                          ? 0
                          : -1;
                if (activeIndex >= 0) {
                    const activeEntry = history[activeIndex];
                    ops.push(
                        activeEntry?.period
                            ? {
                                  op: 'add',
                                  path: `/statusHistory/${activeIndex}/period/end`,
                                  value: fhirPeriodEnd,
                              }
                            : {
                                  op: 'add',
                                  path: `/statusHistory/${activeIndex}/period`,
                                  value: {
                                      start: fhirPeriodStart,
                                      end: fhirPeriodEnd,
                                  },
                              },
                    );
                }
                ops.push({
                    op: 'add',
                    path: '/statusHistory/-',
                    value: {
                        status: closeTarget,
                        period: { start: fhirPeriodEnd },
                    },
                });
            } else {
                ops.push({
                    op: 'add',
                    path: '/statusHistory',
                    value: [
                        {
                            status: 'active',
                            period: {
                                start: fhirPeriodStart,
                                end: fhirPeriodEnd,
                            },
                        },
                        {
                            status: closeTarget,
                            period: { start: fhirPeriodEnd },
                        },
                    ],
                });
            }
            await client.patch('EpisodeOfCare', remoteId, ops);
        }
        await db.execute(
            `update satusehat_episodes_of_care
             set status = $6, period_end = $7, create_pending = false,
                 updated_at = now() at time zone 'utc'
             where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
               and program_type = $4 and local_episode_id = $5`,
            [...episodeKey, closeTarget, periodEnd],
        );
    }

    return remoteId;
}

async function deliverObservation(
    context: ClinicalContext,
    input: {
        key: string;
        categoryCode: 'exam' | 'survey' | 'laboratory';
        categoryDisplay: string;
        codings: readonly Coding[];
        occurredAt: string;
        performer: { reference: string };
        value: Record<string, unknown>;
    },
) {
    return deliver(context, input.key, {
        resourceType: 'Observation',
        status: 'final',
        category: [
            concept(
                coding(
                    hl7ObsCategory,
                    input.categoryCode,
                    input.categoryDisplay,
                ),
            ),
        ],
        code: concept(...input.codings),
        subject: reference('Patient', context.patientIhs),
        encounter: reference('Encounter', context.encounterId),
        effectiveDateTime: input.occurredAt,
        issued: input.occurredAt,
        performer: [input.performer],
        ...input.value,
    });
}

async function publishAnc(
    context: ClinicalContext,
    episode: KiaSatusehatSource['episode'],
    anc: NonNullable<KiaSatusehatSource['anc']>,
    references: SummaryReference[],
) {
    const performer = await resolvePerformer(context, anc.performer_id);
    const prefix = 'kia-anc-' + anc.id + '-';
    const delivered = new Map<string, string>();

    const sendObs = async (
        code: string,
        display: string,
        value: Record<string, unknown>,
        options: {
            extraCodings?: readonly Coding[];
            categoryCode?: 'exam' | 'survey' | 'laboratory';
            categoryDisplay?: string;
        } = {},
    ) => {
        const id = await deliverObservation(context, {
            key: prefix + code,
            categoryCode: options.categoryCode ?? 'exam',
            categoryDisplay: options.categoryDisplay ?? 'Exam',
            codings: [
                coding(loinc, code, display),
                ...(options.extraCodings ?? []),
            ],
            occurredAt: anc.occurred_at,
            performer,
            value,
        });
        delivered.set(code, id);
        return id;
    };

    if (anc.gestational_weeks !== null) {
        await sendObs(
            '18185-9',
            'Gestational age',
            {
                valueQuantity: {
                    value: anc.gestational_weeks,
                    unit: 'wk',
                    system: ucum,
                    code: 'wk',
                },
            },
            {
                extraCodings: [
                    coding(whoAncCustom, 'ANC.B6.DE17', 'Gestational age'),
                ],
            },
        );
    } else if (anc.gestational_days !== null) {
        await sendObs(
            '18185-9',
            'Gestational age',
            {
                valueQuantity: {
                    value: anc.gestational_days,
                    unit: 'd',
                    system: ucum,
                    code: 'd',
                },
            },
            {
                extraCodings: [
                    coding(whoAncCustom, 'ANC.B6.DE17', 'Gestational age'),
                ],
            },
        );
    }

    if (anc.trimester !== null) {
        await sendObs(
            '32418-6',
            'Obstetric trimester',
            { valueInteger: anc.trimester },
            {
                extraCodings: [
                    coding(kemkesAncCustom, 'ANC.SS.DE13', 'Trimester ke'),
                ],
            },
        );
    }

    if (episode?.gravida !== null && episode?.gravida !== undefined) {
        await sendObs('11996-6', '[#] Pregnancies', {
            valueInteger: episode.gravida,
        });
    }
    if (episode?.partus !== null && episode?.partus !== undefined) {
        await sendObs('11977-6', '[#] Births.term', {
            valueInteger: episode.partus,
        });
    }
    if (episode?.abortus !== null && episode?.abortus !== undefined) {
        await sendObs('69043-8', 'Other pregnancy outcomes [#]', {
            valueInteger: episode.abortus,
        });
    }
    if (episode?.hpht) {
        await sendObs('8665-2', 'Last menstrual period start date', {
            valueDateTime: toFhirDateTime(episode.hpht),
        });
    }
    if (episode?.hpl) {
        await sendObs('11778-8', 'Delivery date Estimated', {
            valueDateTime: toFhirDateTime(episode.hpl),
        });
    }
    if (anc.lila_cm !== null) {
        await sendObs('56072-2', 'Circumference Mid upper arm - right', {
            valueQuantity: {
                value: anc.lila_cm,
                unit: 'cm',
                system: ucum,
                code: 'cm',
            },
        });
    }
    if (anc.tfu_cm !== null) {
        await sendObs('11881-0', 'Uterus Fundal height Tape measure', {
            valueQuantity: {
                value: anc.tfu_cm,
                unit: 'cm',
                system: ucum,
                code: 'cm',
            },
        });
    }
    if (anc.fhr_bpm !== null) {
        await sendObs('55283-6', 'Fetal Heart rate', {
            valueQuantity: {
                value: anc.fhr_bpm,
                unit: 'beats/min',
                system: ucum,
                code: '/min',
            },
        });
    }
    if (anc.estimated_fetal_weight_g !== null) {
        await sendObs('11727-5', 'Fetal Body weight Estimated', {
            valueQuantity: {
                value: anc.estimated_fetal_weight_g,
                unit: 'g',
                system: ucum,
                code: 'g',
            },
        });
    }

    const labCandidates: {
        code: string;
        display: string;
        value: Record<string, unknown> | null;
    }[] = [
        {
            code: '718-7',
            display: 'Hemoglobin [Mass/volume] in Blood',
            value:
                anc.hemoglobin !== null
                    ? {
                          valueQuantity: {
                              value: anc.hemoglobin,
                              unit: 'g/dL',
                              system: ucum,
                              code: 'g/dL',
                          },
                      }
                    : null,
        },
        {
            code: '5196-1',
            display: 'Hepatitis B virus surface Ag [Presence] in Serum',
            value: anc.hbsag?.trim() ? { valueString: anc.hbsag.trim() } : null,
        },
        {
            code: '75622-1',
            display: 'HIV 1 and 2 tests - Meaningful Use set',
            value: anc.hiv?.trim() ? { valueString: anc.hiv.trim() } : null,
        },
        {
            code: '22587-0',
            display: 'Treponema pallidum Ab [Presence] in Serum',
            value: anc.syphilis?.trim()
                ? { valueString: anc.syphilis.trim() }
                : null,
        },
        {
            code: '2888-6',
            display: 'Protein [Mass/volume] in Urine',
            value: anc.proteinuria?.trim()
                ? { valueString: anc.proteinuria.trim() }
                : null,
        },
    ];
    for (const candidate of labCandidates) {
        if (!candidate.value) continue;
        const obsId = await sendObs(
            candidate.code,
            candidate.display,
            candidate.value,
            {
                categoryCode: 'laboratory',
                categoryDisplay: 'Laboratory',
            },
        );
        references.push({
            section: 'laboratory',
            reference: 'Observation/' + obsId,
        });
    }

    const gaObsId = delivered.get('18185-9');
    const trimesterObsId = delivered.get('32418-6');
    const lilaObsId = delivered.get('56072-2');
    const tfuObsId = delivered.get('11881-0');
    const fhrObsId = delivered.get('55283-6');
    const efwObsId = delivered.get('11727-5');

    await deliver(context, 'kia-anc-qr-' + anc.id, {
        resourceType: 'QuestionnaireResponse',
        questionnaire: ancQuestionnaireUrl,
        status: 'completed',
        subject: reference('Patient', context.patientIhs),
        encounter: reference('Encounter', context.encounterId),
        authored: anc.occurred_at,
        author: performer,
        source: performer,
        item: [
            {
                linkId: '1',
                text: 'Kunjungan ANC dan Status Obstetri',
                item: [
                    {
                        linkId: '1.1',
                        text: 'Jenis kunjungan ANC',
                        answer: [
                            {
                                valueString: anc.visit_code,
                            },
                        ],
                    },
                    ...(episode
                        ? [
                              {
                                  linkId: '1.2',
                                  text: 'Kategori skor KSPR',
                                  answer: [
                                      {
                                          valueString: `${episode.kspr_score} - ${episode.kspr_category}`,
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(gaObsId
                        ? [
                              {
                                  linkId: '1.3',
                                  text: 'Usia kehamilan',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              gaObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(trimesterObsId
                        ? [
                              {
                                  linkId: '1.4',
                                  text: 'Trimester kehamilan',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              trimesterObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                ],
            },
            {
                linkId: '2',
                text: 'Pelayanan Kehamilan (10T)',
                item: [
                    {
                        linkId: '2.1',
                        text: 'Pemberian tablet tambah darah (Fe)',
                        answer: [{ valueBoolean: anc.fe_given }],
                    },
                    {
                        linkId: '2.2',
                        text: 'Pemeriksaan USG dilakukan',
                        answer: [{ valueBoolean: anc.usg_done }],
                    },
                    {
                        linkId: '2.3',
                        text: 'Konseling atau temu wicara dilakukan',
                        answer: [
                            {
                                valueBoolean:
                                    anc.counseling_topics.length > 0 ||
                                    Boolean(anc.counseling_note?.trim()),
                            },
                        ],
                    },
                    ...(anc.preeclampsia_risk?.trim()
                        ? [
                              {
                                  linkId: '2.4',
                                  text: 'Risiko pre-eklampsia',
                                  answer: [
                                      {
                                          valueString:
                                              anc.preeclampsia_risk.trim(),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(lilaObsId
                        ? [
                              {
                                  linkId: '2.5',
                                  text: 'Lingkar lengan atas (LILA)',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              lilaObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(tfuObsId
                        ? [
                              {
                                  linkId: '2.6',
                                  text: 'Tinggi fundus uteri (TFU)',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              tfuObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(fhrObsId
                        ? [
                              {
                                  linkId: '2.7',
                                  text: 'Denyut jantung janin (DJJ)',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              fhrObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(efwObsId
                        ? [
                              {
                                  linkId: '2.8',
                                  text: 'Taksiran berat janin (TBJ)',
                                  answer: [
                                      {
                                          valueReference: reference(
                                              'Observation',
                                              efwObsId,
                                          ),
                                      },
                                  ],
                              },
                          ]
                        : []),
                ],
            },
        ],
    });
}

async function publishPnc(
    context: ClinicalContext,
    episode: KiaSatusehatSource['episode'],
    pnc: NonNullable<KiaSatusehatSource['pnc']>,
) {
    const performer = await resolvePerformer(context, pnc.performer_id);
    const prefix = 'kia-pnc-' + pnc.id + '-';
    const sendObs = (
        system: string,
        code: string,
        display: string,
        value: Record<string, unknown>,
    ) =>
        deliverObservation(context, {
            key: prefix + code,
            categoryCode: 'exam',
            categoryDisplay: 'Exam',
            codings: [coding(system, code, display)],
            occurredAt: pnc.occurred_at,
            performer,
            value,
        });

    const deliveryDate = pnc.delivery_date ?? episode?.delivery_date;
    if (deliveryDate) {
        await sendObs(loinc, '93857-1', 'Date and time of obstetric delivery', {
            valueDateTime: toFhirDateTime(deliveryDate),
        });
    }
    if (pnc.day_number !== null) {
        await sendObs(loinc, '75203-0', 'Postpartum day', {
            valueQuantity: {
                value: pnc.day_number,
                unit: 'd',
                system: ucum,
                code: 'd',
            },
        });
    }
    if (pnc.systolic !== null) {
        await sendObs(loinc, '8480-6', 'Systolic blood pressure', {
            valueQuantity: {
                value: pnc.systolic,
                unit: 'mmHg',
                system: ucum,
                code: 'mm[Hg]',
            },
        });
    }
    if (pnc.diastolic !== null) {
        await sendObs(loinc, '8462-4', 'Diastolic blood pressure', {
            valueQuantity: {
                value: pnc.diastolic,
                unit: 'mmHg',
                system: ucum,
                code: 'mm[Hg]',
            },
        });
    }
    if (pnc.temperature !== null) {
        await sendObs(loinc, '8310-5', 'Body temperature', {
            valueQuantity: {
                value: pnc.temperature,
                unit: 'C',
                system: ucum,
                code: 'Cel',
            },
        });
    }
    if (pnc.tfu_nifas?.trim()) {
        await sendObs(loinc, '32425-1', 'Uterus Fundus exam', {
            valueString: pnc.tfu_nifas.trim(),
        });
    }
    if (pnc.lochia_color?.trim()) {
        await sendObs(loinc, '32428-5', 'Lochia', {
            valueString: pnc.lochia_color.trim(),
        });
    }
    if (pnc.post_partum_kb && pnc.kb_method?.trim()) {
        await sendObs(loinc, '8659-5', 'Contraceptive method', {
            valueString: pnc.kb_method.trim(),
        });
    }

    await deliver(context, 'kia-pnc-qr-' + pnc.id, {
        resourceType: 'QuestionnaireResponse',
        questionnaire: 'https://fhir.kemkes.go.id/Questionnaire/Q0003',
        status: 'completed',
        subject: reference('Patient', context.patientIhs),
        encounter: reference('Encounter', context.encounterId),
        authored: pnc.occurred_at,
        author: performer,
        source: performer,
        item: [
            {
                linkId: '1',
                text: 'Kunjungan Nifas (PNC)',
                item: [
                    {
                        linkId: '1.1',
                        text: 'Jenis kunjungan nifas',
                        answer: [{ valueString: pnc.visit_code }],
                    },
                    ...(pnc.uterine_contraction?.trim()
                        ? [
                              {
                                  linkId: '1.2',
                                  text: 'Kontraksi uterus',
                                  answer: [
                                      {
                                          valueString:
                                              pnc.uterine_contraction.trim(),
                                      },
                                  ],
                              },
                          ]
                        : []),
                    ...(pnc.breastfeeding?.trim()
                        ? [
                              {
                                  linkId: '1.3',
                                  text: 'Status menyusui / ASI',
                                  answer: [
                                      { valueString: pnc.breastfeeding.trim() },
                                  ],
                              },
                          ]
                        : []),
                    {
                        linkId: '1.4',
                        text: 'Pemberian Vitamin A nifas',
                        answer: [{ valueBoolean: pnc.vitamin_a_given }],
                    },
                    {
                        linkId: '1.5',
                        text: 'Pemberian Tablet tambah darah (Fe)',
                        answer: [{ valueBoolean: pnc.fe_given }],
                    },
                    ...(pnc.complication_notes.length > 0
                        ? [
                              {
                                  linkId: '1.6',
                                  text: 'Komplikasi masa nifas',
                                  answer: [
                                      {
                                          valueString:
                                              pnc.complication_notes.join('; '),
                                      },
                                  ],
                              },
                          ]
                        : []),
                ],
            },
        ],
    });
}

export async function publishSatusehatKia(
    context: ClinicalContext,
    read: ReadSatusehatKia,
): Promise<{ episodeIds: string[]; references: SummaryReference[] }> {
    const source = await read(context.db, context.scope, context.visit.id);
    if (!source || (!source.anc && !source.pnc)) {
        return { episodeIds: [], references: [] };
    }

    const { episode, anc, pnc } = source;
    const episodeIds: string[] = [];
    const references: SummaryReference[] = [];

    if (anc) {
        const localEpisodeId = episode?.id ?? anc.id;
        const periodStart =
            episode?.hpht ??
            episode?.started_at ??
            anc.occurred_at.slice(0, 10);
        const closeTarget =
            episode?.status === 'batal'
                ? 'cancelled'
                : episode?.status === 'selesai' ||
                    episode?.close_reason === 'melahirkan' ||
                    episode?.close_reason === 'abortus'
                  ? 'finished'
                  : null;
        const periodEnd = closeTarget
            ? (episode?.delivery_date ??
              episode?.ended_at ??
              anc.occurred_at.slice(0, 10))
            : null;
        const ancEpisodeId = await ensureEpisodeOfCare(context, {
            programType: 'ANC',
            localEpisodeId,
            periodStart,
            closeTarget,
            periodEnd,
        });
        if (ancEpisodeId) episodeIds.push(ancEpisodeId);
        await publishAnc(context, episode, anc, references);
    }

    if (pnc) {
        const localEpisodeId = episode?.id ?? pnc.id;
        const periodStart =
            pnc.delivery_date ??
            episode?.delivery_date ??
            pnc.occurred_at.slice(0, 10);
        const closeTarget =
            episode?.status === 'batal'
                ? 'cancelled'
                : pnc.visit_code === 'KF4' ||
                    (pnc.day_number !== null && pnc.day_number >= 42) ||
                    episode?.close_reason === 'selesai_nifas'
                  ? 'finished'
                  : null;
        const periodEnd = closeTarget
            ? (episode?.ended_at ?? pnc.occurred_at.slice(0, 10))
            : null;
        const pncEpisodeId = await ensureEpisodeOfCare(context, {
            programType: 'PNC',
            localEpisodeId,
            periodStart,
            closeTarget,
            periodEnd,
        });
        if (pncEpisodeId) episodeIds.push(pncEpisodeId);
        await publishPnc(context, episode, pnc);
    }

    return {
        episodeIds: [...new Set(episodeIds)],
        references,
    };
}

export async function readVisitEpisodeOfCareIds(
    db: Database,
    scope: Scope,
    visitId: string,
    read?: ReadSatusehatKia,
): Promise<string[]> {
    const rowSchema = z.object({ remote_id: z.string() });
    if (read) {
        const source = await read(db, scope, visitId);
        if (!source) return [];
        const localIds = [
            ...new Set(
                [source.episode?.id, source.anc?.id, source.pnc?.id].filter(
                    (value): value is string => typeof value === 'string',
                ),
            ),
        ];
        if (!localIds.length) return [];
        const placeholders = localIds
            .map((_, index) => `$${index + 4}`)
            .join(', ');
        const rows = await db.rows(
            rowSchema,
            `select distinct remote_id
             from satusehat_episodes_of_care
             where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
               and local_episode_id in (${placeholders})
               and remote_id is not null
             order by remote_id`,
            [...facilityArgs(scope), ...localIds],
        );
        return rows.map((row) => row.remote_id);
    }

    const rows = await db.rows(
        rowSchema,
        `select distinct e.remote_id
         from satusehat_episodes_of_care e
         join satusehat_clinical_resources r
           on r.tenant_id = e.tenant_id
          and r.legal_entity_id = e.legal_entity_id
          and r.visit_id = $4
          and r.resource_key = 'kia-episode-' || lower(e.program_type) || '-' || e.local_episode_id::text
         where e.tenant_id = $1
           and e.legal_entity_id = $2
           and e.facility_id = $3
           and e.remote_id is not null
         order by e.remote_id`,
        [...facilityArgs(scope), visitId],
    );
    return rows.map((row) => row.remote_id);
}
