import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import { scopeArgs, type Scope } from './satusehat.settings.ts';

const text = z.string().nullable();
const number = z.number().nullable();
const id = z.uuid();
const specimenSchema = z.object({
    id,
    number: z.string(),
    name: z.string(),
    code: text,
    status: z.enum([
        'available',
        'unavailable',
        'unsatisfactory',
        'entered-in-error',
    ]),
    deleted: z.boolean(),
    quantity: number,
    unit: text,
    ucum: text,
    collector_id: id.nullable(),
    method: text,
    method_code: text,
    body_site: text,
    body_site_code: text,
    fasting_status: z.enum(['F', 'NF', 'FNA']).nullable(),
    fasting_hours: number,
    condition: text,
    note: text,
    collected_at: z.iso.datetime(),
    transported_at: z.iso.datetime().nullable(),
    received_at: z.iso.datetime().nullable(),
    receiver_id: id.nullable(),
});
const resultSchema = z.object({
    id,
    code: text,
    name: z.string(),
    type: z.enum(['numerik', 'teks']),
    value: text,
    numeric_value: number,
    unit: text,
    ucum: text,
    specimen_id: id.nullable(),
    reference_text: text,
    reference_low: number,
    reference_high: number,
    interpretation: z.enum(['normal', 'tidak_normal', 'kritis']).nullable(),
    note: text,
    performer_id: id.nullable(),
    measured_at: z.iso.datetime().nullable(),
});
const itemSchema = z.object({
    id,
    name: z.string(),
    code: text,
    cancelled: z.boolean(),
    results: z.array(resultSchema),
});
export const satusehatLabOrderSchema = z.object({
    id,
    number: z.string(),
    status: z.enum(['menunggu', 'diproses', 'selesai', 'batal']),
    priority: z.enum(['routine', 'stat']),
    operating_unit_id: id,
    note: text,
    conclusion: text,
    requester_id: id.nullable(),
    examiner_id: id.nullable(),
    responsible_id: id.nullable(),
    external: z.boolean(),
    ordered_at: z.iso.datetime(),
    completed_at: z.iso.datetime().nullable(),
    items: z.array(itemSchema),
    specimens: z.array(specimenSchema),
});
export type ReadSatusehatLab = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<z.output<typeof satusehatLabOrderSchema>[]>;

type LabOrder = z.output<typeof satusehatLabOrderSchema>;
type LabItem = z.output<typeof itemSchema>;
type LabResult = z.output<typeof resultSchema>;
type LabSpecimen = z.output<typeof specimenSchema>;
const loinc = 'http://loinc.org';
const snomed = 'http://snomed.info/sct';
const hl7 = 'http://terminology.hl7.org/CodeSystem/';
const ucum = 'http://unitsofmeasure.org';
const kemkesExtension = 'https://fhir.kemkes.go.id/r4/StructureDefinition/';
const interpretationCodes = {
    normal: 'N',
    tidak_normal: 'A',
    kritis: 'AA',
} as const;

function reference(type: string, id: string) {
    return { reference: type + '/' + id };
}

function coded(system: string, code: string, text?: string | null) {
    return { coding: [{ system, code }], ...(text ? { text } : {}) };
}

function official(
    context: ClinicalContext,
    type: string,
    value: string,
    suffix = '',
) {
    return [
        {
            use: 'official',
            system:
                'http://sys-ids.kemkes.go.id/' +
                type +
                '/' +
                context.organizationId +
                suffix,
            value,
        },
    ] as const;
}

function required(value: string | null, field: string, key: string): string {
    if (value?.trim()) return value.trim();
    throw needsLabFact('lab_mapping_required', field, key);
}

function needsLabFact(code: string, field: string, key: string) {
    const failure = new SatusehatFailure(code, field);
    failure.resourceKey = key;
    return failure;
}

async function person(context: ClinicalContext, id: string) {
    return reference('Practitioner', await context.practitioner(id));
}

function quantity(value: number, code: string, unit?: string | null) {
    return { value, unit: unit ?? code, system: ucum, code };
}

function observationValue(result: LabResult, key: string) {
    if (result.type === 'numerik') {
        if (result.numeric_value === null)
            throw needsLabFact(
                'lab_result_required',
                'Observation.valueQuantity.value',
                key,
            );
        const code = required(
            result.ucum,
            'Observation.valueQuantity.code',
            key,
        );
        return {
            valueQuantity: quantity(result.numeric_value, code, result.unit),
        };
    }
    return {
        valueString: required(result.value, 'Observation.valueString', key),
    };
}

function referenceRange(result: LabResult) {
    const hasText = Boolean(result.reference_text);
    const code = result.ucum;
    if (
        !hasText &&
        (!code ||
            (result.reference_low === null && result.reference_high === null))
    )
        return {};
    return {
        referenceRange: [
            {
                ...(hasText ? { text: result.reference_text } : {}),
                ...(code && result.reference_low !== null
                    ? { low: quantity(result.reference_low, code, result.unit) }
                    : {}),
                ...(code && result.reference_high !== null
                    ? {
                          high: quantity(
                              result.reference_high,
                              code,
                              result.unit,
                          ),
                      }
                    : {}),
            },
        ],
    };
}

async function sendRequest(
    context: ClinicalContext,
    order: LabOrder,
    item: LabItem,
    cancelled: boolean,
) {
    const key = 'lab-request-' + item.id;
    const requester = required(
        order.requester_id,
        'ServiceRequest.requester',
        key,
    );
    return deliver(
        context,
        key,
        {
            resourceType: 'ServiceRequest',
            status: cancelled
                ? 'revoked'
                : order.status === 'selesai'
                  ? 'completed'
                  : 'active',
            intent: 'order',
            category: [coded(snomed, '108252007', 'Laboratory procedure')],
            priority: order.priority,
            code: coded(
                loinc,
                required(item.code, 'ServiceRequest.code', key),
                item.name,
            ),
            subject: reference('Patient', context.patientIhs),
            encounter: reference('Encounter', context.encounterId),
            authoredOn: order.ordered_at,
            requester: await person(context, requester),
            performer: [reference('Organization', context.organizationId)],
            ...(order.note ? { note: [{ text: order.note }] } : {}),
        },
        official(context, 'servicerequest', order.number + ':' + item.id),
    );
}

async function sendSpecimen(
    context: ClinicalContext,
    specimen: LabSpecimen,
    requests: string[],
) {
    const key = 'lab-specimen-' + specimen.id;
    const code = required(specimen.code, 'Specimen.type', key);
    const collector = specimen.collector_id
        ? await person(context, specimen.collector_id)
        : undefined;
    const measure =
        specimen.quantity !== null && specimen.ucum
            ? {
                  quantity: quantity(
                      specimen.quantity,
                      specimen.ucum,
                      specimen.unit,
                  ),
              }
            : {};
    const fasting =
        specimen.fasting_hours !== null
            ? { fastingStatusDuration: quantity(specimen.fasting_hours, 'h') }
            : specimen.fasting_status
              ? {
                    fastingStatusCodeableConcept: coded(
                        hl7 + 'v2-0916',
                        specimen.fasting_status,
                    ),
                }
              : {};
    const extension = [
        ...(specimen.transported_at
            ? [
                  {
                      url: kemkesExtension + 'TransportedTime',
                      valueDateTime: specimen.transported_at,
                  },
              ]
            : []),
        ...(specimen.receiver_id
            ? [
                  {
                      url: kemkesExtension + 'ReceivedPerson',
                      valueReference: await person(
                          context,
                          specimen.receiver_id,
                      ),
                  },
              ]
            : []),
    ];
    return deliver(
        context,
        key,
        {
            resourceType: 'Specimen',
            ...(extension.length ? { extension } : {}),
            status: specimen.deleted ? 'entered-in-error' : specimen.status,
            type: coded(snomed, code, specimen.name),
            subject: reference('Patient', context.patientIhs),
            ...(requests.length
                ? {
                      request: requests.map((id) =>
                          reference('ServiceRequest', id),
                      ),
                  }
                : {}),
            ...(specimen.received_at
                ? { receivedTime: specimen.received_at }
                : {}),
            collection: {
                ...(collector ? { collector } : {}),
                collectedDateTime: specimen.collected_at,
                ...measure,
                ...fasting,
                ...(specimen.method_code
                    ? {
                          method: coded(
                              snomed,
                              specimen.method_code,
                              specimen.method,
                          ),
                      }
                    : {}),
                ...(specimen.body_site_code
                    ? {
                          bodySite: coded(
                              snomed,
                              specimen.body_site_code,
                              specimen.body_site,
                          ),
                      }
                    : {}),
            },
            ...(specimen.condition
                ? { condition: [{ text: specimen.condition }] }
                : {}),
            ...(specimen.note ? { note: [{ text: specimen.note }] } : {}),
        },
        official(context, 'specimen', specimen.number),
    );
}

async function sendResult(
    context: ClinicalContext,
    order: LabOrder,
    result: LabResult,
    requestId: string,
    specimenId: string | undefined,
    cancelled: boolean,
) {
    const key = 'lab-result-' + result.id;
    if (!cancelled && !specimenId)
        throw needsLabFact(
            'lab_specimen_required',
            'Observation.specimen',
            key,
        );
    const performerId = required(
        result.performer_id ?? order.examiner_id,
        'Observation.performer',
        key,
    );
    const measured = required(
        result.measured_at,
        'Observation.effectiveDateTime',
        key,
    );
    return deliver(
        context,
        key,
        {
            resourceType: 'Observation',
            status: cancelled ? 'cancelled' : 'final',
            category: [
                coded(hl7 + 'observation-category', 'laboratory', 'Laboratory'),
            ],
            code: coded(
                loinc,
                required(result.code, 'Observation.code', key),
                result.name,
            ),
            subject: reference('Patient', context.patientIhs),
            encounter: reference('Encounter', context.encounterId),
            basedOn: [reference('ServiceRequest', requestId)],
            ...(specimenId
                ? { specimen: reference('Specimen', specimenId) }
                : {}),
            effectiveDateTime: measured,
            ...(order.completed_at ? { issued: order.completed_at } : {}),
            performer: [
                await person(context, performerId),
                reference('Organization', context.organizationId),
            ],
            ...(cancelled ? {} : observationValue(result, key)),
            ...referenceRange(result),
            ...(result.interpretation
                ? {
                      interpretation: [
                          coded(
                              hl7 + 'v3-ObservationInterpretation',
                              interpretationCodes[result.interpretation],
                          ),
                      ],
                  }
                : {}),
            ...(result.note ? { note: [{ text: result.note }] } : {}),
        },
        official(context, 'observation', order.number + ':' + result.id),
    );
}

async function sendReport(
    context: ClinicalContext,
    order: LabOrder,
    item: LabItem,
    requestId: string,
    results: string[],
    specimens: string[],
    cancelled: boolean,
) {
    const key = 'lab-report-' + item.id;
    if (!cancelled && !results.length)
        throw needsLabFact(
            'lab_result_required',
            'DiagnosticReport.result',
            key,
        );
    const completed = required(
        order.completed_at,
        'DiagnosticReport.issued',
        key,
    );
    const analyst = order.responsible_id
        ? await person(context, order.responsible_id)
        : undefined;
    return deliver(
        context,
        key,
        {
            resourceType: 'DiagnosticReport',
            status: cancelled ? 'cancelled' : 'final',
            category: [coded(hl7 + 'v2-0074', 'LAB', 'Laboratory')],
            code: coded(
                loinc,
                required(item.code, 'DiagnosticReport.code', key),
                item.name,
            ),
            subject: reference('Patient', context.patientIhs),
            encounter: reference('Encounter', context.encounterId),
            basedOn: [reference('ServiceRequest', requestId)],
            ...(specimens.length
                ? { specimen: specimens.map((id) => reference('Specimen', id)) }
                : {}),
            ...(results.length
                ? { result: results.map((id) => reference('Observation', id)) }
                : {}),
            effectiveDateTime: completed,
            issued: completed,
            performer: [reference('Organization', context.organizationId)],
            ...(analyst ? { resultInterpreter: [analyst] } : {}),
            ...(order.conclusion ? { conclusion: order.conclusion } : {}),
        },
        official(context, 'diagnostic', order.number + ':' + item.id, '/lab'),
    );
}

async function publishOrder(
    context: ClinicalContext,
    order: LabOrder,
    sent: ReadonlySet<string>,
    published: SummaryReference[],
) {
    const { facilityId, legalEntityId } = context.scope;
    if (
        facilityId &&
        facilityId !== legalEntityId &&
        facilityId !== order.operating_unit_id
    )
        throw needsLabFact(
            'lab_facility_mismatch',
            'ServiceRequest.performer',
            'lab-order-' + order.id,
        );
    if (order.external && order.status !== 'batal')
        throw needsLabFact(
            'lab_external_referral_unsupported',
            'ServiceRequest.performer',
            'lab-order-' + order.id,
        );
    const activeItems = order.items.filter(
        (item) => !item.cancelled && order.status !== 'batal',
    );
    const requestIds = new Map<string, string>();
    for (const item of order.items) {
        const cancelled = item.cancelled || order.status === 'batal';
        if (cancelled && !sent.has('lab-request-' + item.id)) continue;
        const id = await sendRequest(context, order, item, cancelled);
        requestIds.set(item.id, id);
        if (!cancelled)
            published.push({
                section: 'laboratory',
                reference: 'ServiceRequest/' + id,
            });
    }
    const specimenIds = new Map<string, string>();
    for (const specimen of order.specimens) {
        const linkedItems = order.items.filter((item) =>
            item.results.some((result) => result.specimen_id === specimen.id),
        );
        const items = linkedItems.length
            ? linkedItems
            : activeItems.length === 1
              ? activeItems
              : [];
        const requests = items.flatMap((item) => {
            const request = requestIds.get(item.id);
            return request ? [request] : [];
        });
        if (
            !sent.has('lab-specimen-' + specimen.id) &&
            (specimen.deleted || !requests.length)
        )
            continue;
        const id = await sendSpecimen(context, specimen, requests);
        specimenIds.set(specimen.id, id);
        if (
            !specimen.deleted &&
            specimen.status !== 'entered-in-error' &&
            order.status !== 'batal' &&
            items.some((item) => !item.cancelled && requestIds.has(item.id))
        )
            published.push({
                section: 'laboratory',
                reference: 'Specimen/' + id,
            });
    }
    for (const item of order.items) {
        const requestId = requestIds.get(item.id);
        if (!requestId) continue;
        const cancelled = item.cancelled || order.status === 'batal';
        if (!cancelled && order.status !== 'selesai') continue;
        const results: string[] = [];
        const specimens = new Set<string>();
        for (const result of item.results) {
            if (cancelled && !sent.has('lab-result-' + result.id)) continue;
            const specimenId = result.specimen_id
                ? specimenIds.get(result.specimen_id)
                : undefined;
            const id = await sendResult(
                context,
                order,
                result,
                requestId,
                specimenId,
                cancelled,
            );
            results.push(id);
            if (!cancelled)
                published.push({
                    section: 'laboratory',
                    reference: 'Observation/' + id,
                });
            if (specimenId) specimens.add(specimenId);
        }
        if (!cancelled || sent.has('lab-report-' + item.id)) {
            const id = await sendReport(
                context,
                order,
                item,
                requestId,
                results,
                [...specimens],
                cancelled,
            );
            if (!cancelled)
                published.push({
                    section: 'laboratory',
                    reference: 'DiagnosticReport/' + id,
                });
        }
    }
}

export async function publishSatusehatLab(
    context: ClinicalContext,
    read: ReadSatusehatLab,
): Promise<SummaryReference[]> {
    const { db, scope, visit } = context;
    const orders = await read(db, scope, visit.id);
    if (!orders.length) return [];
    const submitted = await db.rows(
        z.object({ resource_key: z.string() }),
        "select resource_key from satusehat_clinical_resources where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and resource_key like 'lab-%' and (remote_id is not null or create_pending)",
        [...scopeArgs(scope), visit.id],
    );
    const sent = new Set(submitted.map((entry) => entry.resource_key));
    const published: SummaryReference[] = [];
    for (const order of orders)
        await publishOrder(context, order, sent, published);
    return published;
}
