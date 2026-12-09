import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import type { Scope } from './satusehat.settings.ts';

type Medication = {
    id: string;
    number: string;
    kfa: string | null;
};
type Unit = { name: string; system: string | null; code: string | null };
type PrescriptionLine = {
    lineId: string;
    number: string;
    order: number;
    compound: number | null;
    authoredAt: string | null;
    doctorId: string | null;
    pharmacistId: string | null;
    item: Medication | null;
    quantity: string | null;
    unit: Unit | null;
    dose: string | null;
    doseUnit: Unit | null;
    frequency: number | null;
    duration: number | null;
    route: { code: string; name: string } | null;
    timingEvent: string | null;
    instruction: string | null;
    signa: string | null;
    note: string | null;
    prescriptionNote: string | null;
};
type Batch = { number: string; expiry: string | null };
type DispenseLine = {
    lineId: string;
    item: Medication;
    quantity: string;
    unit: Unit;
    substituted: boolean;
    stockRecorded: boolean;
    batchCount: number;
    batch: Batch | null;
};
type Dispense = {
    id: string;
    receivedByPatient: boolean | null;
    recipientName: string | null;
    preparedAt: string | null;
    handedOverAt: string | null;
    lines: DispenseLine[];
};
export type ReadSatusehatPrescriptions = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<PrescriptionLine[]>;
export type ReadSatusehatDispenses = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<Dispense[]>;
const identifierRoot = 'http://sys-ids.kemkes.go.id';
const routeCodes = new Set([
    'O',
    'P',
    'R',
    'V',
    'N',
    'SL',
    'TD',
    'Inhal',
    'Instill',
    'Implant',
]);
const reference = (type: string, id: string) => ({
    reference: type + '/' + id,
});
const identifier = (type: string, organizationId: string, value: string) => ({
    system: `${identifierRoot}/${type}/${organizationId}`,
    use: 'official',
    value,
});

function blocked(key: string, code: string, field: string): never {
    const failure = new SatusehatFailure(code, field);
    failure.resourceKey = key;
    throw failure;
}

function quantity(
    value: string | null,
    unit: Unit | null,
    key: string,
    field: string,
) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0 || !unit?.system || !unit.code)
        blocked(key, 'medication_quantity_mapping_required', field);
    return {
        value: amount,
        unit: unit.name,
        system: unit.system,
        code: unit.code,
    };
}

function medication(
    item: Medication,
    context: ClinicalContext,
    key: string,
    usage: 'prescription' | 'dispense',
    batch?: Batch | null,
) {
    const availableCode = usage === 'dispense' ? /^93\d{6}$/ : /^9[23]\d{6}$/;
    if (!item.kfa || !availableCode.test(item.kfa))
        blocked(key, 'medication_kfa_required', 'Medication.code');
    return {
        resourceType: 'Medication',
        id: 'obat-' + item.id,
        identifier: [
            identifier('medication', context.organizationId, item.number),
        ],
        code: { coding: [{ system: identifierRoot + '/kfa', code: item.kfa }] },
        extension: [
            {
                url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
                valueCodeableConcept: {
                    coding: [
                        {
                            system: 'https://terminology.kemkes.go.id/CodeSystem/medication-type',
                            code: 'NC',
                        },
                    ],
                },
            },
        ],
        ...(batch
            ? {
                  batch: {
                      lotNumber: batch.number,
                      ...(batch.expiry ? { expirationDate: batch.expiry } : {}),
                  },
              }
            : {}),
    };
}

function dosage(line: PrescriptionLine, key: string) {
    if (!line.route || !routeCodes.has(line.route.code))
        blocked(
            key,
            'medication_route_mapping_required',
            'MedicationRequest.dosageInstruction.route',
        );
    if (!line.frequency || !line.duration)
        blocked(
            key,
            'medication_timing_required',
            'MedicationRequest.dosageInstruction.timing.repeat',
        );

    return {
        sequence: 1,
        ...(line.signa || line.instruction
            ? {
                  text: [line.signa, line.instruction]
                      .filter(Boolean)
                      .join(' · '),
              }
            : {}),
        timing: {
            repeat: {
                frequency: line.frequency,
                period: 1,
                periodUnit: 'd',
                ...(line.timingEvent ? { when: [line.timingEvent] } : {}),
            },
        },
        route: {
            coding: [
                {
                    system: 'http://www.whocc.no/atc',
                    code: line.route.code,
                    display: line.route.name,
                },
            ],
        },
        doseAndRate: [
            {
                doseQuantity: quantity(
                    line.dose,
                    line.doseUnit,
                    key,
                    'MedicationRequest.dosageInstruction.doseAndRate',
                ),
            },
        ],
    };
}

export async function publishSatusehatPharmacy(
    context: ClinicalContext,
    readPrescriptions: ReadSatusehatPrescriptions,
    readDispenses: ReadSatusehatDispenses,
) {
    const {
        db,
        scope,
        visit,
        organizationId,
        patientIhs,
        encounterId,
        practitioner,
    } = context;
    const subject = reference('Patient', patientIhs);
    const encounter = reference('Encounter', encounterId);
    // The healthcare snapshot and dispense are committed together. Read dispenses first so a handover
    // committed during this run can never appear without its pharmacist snapshot.
    const dispenses = await readDispenses(db, scope, visit.id);
    const prescriptions = await readPrescriptions(db, scope, visit.id);
    const published: SummaryReference[] = [];
    const requests = new Map<
        string,
        {
            id: string;
            itemId: string;
            pharmacistId: string | null;
            identifiers: [
                ReturnType<typeof identifier>,
                ReturnType<typeof identifier>,
            ];
        }
    >();
    for (const line of prescriptions) {
        const key = 'prescription-' + line.lineId;
        if (!line.item || line.compound !== null)
            blocked(
                key,
                'medication_compound_unsupported',
                'Medication.extension',
            );
        if (!line.authoredAt || !line.doctorId)
            blocked(
                key,
                'medication_prescriber_required',
                'MedicationRequest.requester',
            );
        const contained = medication(line.item, context, key, 'prescription');
        const identifiers: [
            ReturnType<typeof identifier>,
            ReturnType<typeof identifier>,
        ] = [
            identifier(
                'prescription-item',
                organizationId,
                `${line.number}-${line.order}`,
            ),
            identifier('prescription', organizationId, line.number),
        ];
        const instructions = dosage(line, key);
        const notes = [line.prescriptionNote, line.note]
            .filter((value): value is string => Boolean(value))
            .map((value) => ({ text: value }));
        const id = await deliver(
            context,
            key,
            {
                resourceType: 'MedicationRequest',
                status: 'active',
                intent: 'order',
                contained: [contained],
                medicationReference: { reference: '#' + contained.id },
                subject,
                encounter,
                authoredOn: line.authoredAt,
                requester: reference(
                    'Practitioner',
                    await practitioner(line.doctorId),
                ),
                dosageInstruction: [instructions],
                dispenseRequest: {
                    quantity: quantity(
                        line.quantity,
                        line.unit,
                        key,
                        'MedicationRequest.dispenseRequest.quantity',
                    ),
                    expectedSupplyDuration: {
                        value: line.duration,
                        system: 'http://unitsofmeasure.org',
                        code: 'd',
                    },
                },
                substitution: { allowedBoolean: false },
                ...(notes.length ? { note: notes } : {}),
            },
            identifiers,
        );
        requests.set(line.lineId, {
            id,
            itemId: line.item.id,
            pharmacistId: line.pharmacistId,
            identifiers,
        });
        published.push({
            section: 'pharmacy',
            reference: 'MedicationRequest/' + id,
        });
    }

    for (const dispense of dispenses) {
        const key = 'dispense-' + dispense.id;
        if (!dispense.preparedAt || !dispense.handedOverAt)
            blocked(
                key,
                'medication_handover_time_required',
                'MedicationDispense.whenHandedOver',
            );
        for (const line of dispense.lines) {
            const lineKey = `${key}-${line.lineId}`;
            const request = requests.get(line.lineId);
            if (!request)
                blocked(
                    lineKey,
                    'medication_prescription_required',
                    'MedicationDispense.authorizingPrescription',
                );
            if (!request.pharmacistId)
                blocked(
                    lineKey,
                    'medication_dispenser_required',
                    'MedicationDispense.performer',
                );
            const actor = reference(
                'Practitioner',
                await practitioner(request.pharmacistId),
            );
            if (line.substituted || line.item.id !== request.itemId)
                blocked(
                    lineKey,
                    'medication_substitution_unsupported',
                    'MedicationDispense.substitution',
                );
            if (!line.stockRecorded)
                blocked(
                    lineKey,
                    'medication_stock_required',
                    'MedicationDispense.quantity',
                );
            if (line.batchCount > 1)
                blocked(
                    lineKey,
                    'medication_multiple_batches_unsupported',
                    'Medication.batch',
                );
            const contained = medication(
                line.item,
                context,
                lineKey,
                'dispense',
                line.batch,
            );
            const id = await deliver(
                context,
                lineKey,
                {
                    resourceType: 'MedicationDispense',
                    status: 'completed',
                    contained: [contained],
                    medicationReference: { reference: '#' + contained.id },
                    subject,
                    context: encounter,
                    performer: [{ actor }],
                    authorizingPrescription: [
                        reference('MedicationRequest', request.id),
                    ],
                    quantity: quantity(
                        line.quantity,
                        line.unit,
                        lineKey,
                        'MedicationDispense.quantity',
                    ),
                    whenPrepared: dispense.preparedAt,
                    whenHandedOver: dispense.handedOverAt,
                    ...(dispense.receivedByPatient
                        ? { receiver: [subject] }
                        : dispense.recipientName
                          ? { receiver: [{ display: dispense.recipientName }] }
                          : {}),
                },
                request.identifiers,
            );
            published.push({
                section: 'pharmacy',
                reference: 'MedicationDispense/' + id,
            });
        }
    }
    return published;
}
