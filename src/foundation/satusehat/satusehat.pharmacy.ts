import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import { facilityArgs, type Scope } from './satusehat.settings.ts';

type Medication = {
    id: string;
    number: string;
    kfa: string | null;
};
type Unit = { name: string; system: string | null; code: string | null };
type PrescriptionLine = {
    prescriptionId: string;
    lineId: string;
    number: string;
    order: number;
    compound: number | null;
    authoredAt: string | null;
    doctorId: string | null;
    pharmacistId: string | null;
    reviewerId: string | null;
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
type ReviewConformity = 'sesuai' | 'tidak_sesuai';
type PrescriptionReview = {
    id: string;
    prescriptionId: string;
    authoredAt: string;
    adminIdentitasPasien: ReviewConformity;
    adminIdentitasDokter: ReviewConformity;
    adminTanggalResep: ReviewConformity;
    adminUnitAsal: ReviewConformity;
    farmasetikSediaan: ReviewConformity;
    farmasetikDosisJumlah: ReviewConformity;
    farmasetikStabilitas: ReviewConformity;
    farmasetikAturanPakai: ReviewConformity;
    klinisTepatIndikasi: ReviewConformity;
    klinisDuplikasi: boolean;
    klinisAlergi: boolean;
    klinisKontraindikasi: boolean;
    klinisInteraksi: boolean;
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
export type ReadSatusehatPrescriptionReviews = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<PrescriptionReview[]>;
const identifierRoot = 'http://sys-ids.kemkes.go.id';
const clinicalTerm = 'http://terminology.kemkes.go.id/CodeSystem/clinical-term';
const q0007Url = 'https://fhir.kemkes.go.id/Questionnaire/Q0007';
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

function conformityCoding(value: ReviewConformity) {
    switch (value) {
        case 'sesuai':
            return {
                system: clinicalTerm,
                code: 'OV000052',
                display: 'Sesuai',
            };
        case 'tidak_sesuai':
            return {
                system: clinicalTerm,
                code: 'OV000053',
                display: 'Tidak Sesuai',
            };
        default: {
            const unknown: never = value;
            throw new Error(`Status kesesuaian tidak dikenal: ${unknown}`);
        }
    }
}

const conformityAnswer = (
    linkId: string,
    text: string,
    value: ReviewConformity,
) => ({
    linkId,
    text,
    answer: [{ valueCoding: conformityCoding(value) }],
});

const booleanAnswer = (linkId: string, text: string, value: boolean) => ({
    linkId,
    text,
    answer: [{ valueBoolean: value }],
});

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

function medicationKey(itemId: string, batch?: Batch | null): string {
    if (!batch) return itemId;
    const batchDigest = createHash('sha256')
        .update(JSON.stringify([batch.number, batch.expiry ?? null]))
        .digest('hex')
        .slice(0, 16);
    return `${itemId}:${batchDigest}`;
}

function medicationPayload(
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
        resourceType: 'Medication' as const,
        identifier: [
            identifier('medication', context.organizationId, item.number),
        ],
        code: { coding: [{ system: identifierRoot + '/kfa', code: item.kfa }] },
        status: 'active' as const,
        extension: [
            {
                url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
                valueCodeableConcept: {
                    coding: [
                        {
                            system: 'http://terminology.kemkes.go.id/CodeSystem/medication-type',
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

async function deliverMedication(
    context: ClinicalContext,
    key: string,
    item: Medication,
    usage: 'prescription' | 'dispense',
    batch?: Batch | null,
) {
    const payload = medicationPayload(item, context, key, usage, batch);
    const hash = createHash('sha256')
        .update(JSON.stringify(payload))
        .digest('hex');
    const storageKey = [
        ...facilityArgs(context.scope),
        medicationKey(item.id, batch),
    ];
    const existing = await context.db.one(
        z.object({
            remote_id: z.string().nullable(),
            payload_hash: z.string().nullable(),
            create_pending: z.boolean(),
        }),
        `select remote_id, payload_hash, create_pending from satusehat_medications
         where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3 and medication_key = $4`,
        storageKey,
    );
    const id = existing?.remote_id ?? undefined;
    if (id && existing?.payload_hash === hash) return id;
    if (existing?.create_pending && !id)
        blocked(
            key,
            'medication_reconciliation_required',
            'Medication.identifier',
        );
    if (!id) {
        await context.db.execute(
            `insert into satusehat_medications (tenant_id, legal_entity_id, facility_id, medication_key, create_pending)
             values ($1, $2, $3, $4, true)
             on conflict (tenant_id, legal_entity_id, facility_id, medication_key)
             do update set create_pending = satusehat_medications.remote_id is null`,
            storageKey,
        );
    }
    try {
        const sent = await context.client.write(
            'Medication',
            id ? { ...payload, id } : payload,
            id,
        );
        await context.db.execute(
            `update satusehat_medications set remote_id = $5, payload_hash = $6, create_pending = false
             where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3 and medication_key = $4`,
            [...storageKey, sent.id, hash],
        );
        return sent.id;
    } catch (error) {
        if (!id && error instanceof SatusehatFailure && !error.uncertain)
            await context.db.execute(
                `update satusehat_medications set create_pending = false
                 where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3 and medication_key = $4`,
                storageKey,
            );
        if (error instanceof SatusehatFailure) error.resourceKey ??= key;
        throw error;
    }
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
    readReviews?: ReadSatusehatPrescriptionReviews,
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
    // The healthcare snapshot, dispense, and review are committed with their event handlers. Read dispenses and
    // reviews first so a commit during this run can never appear without its practitioner snapshot.
    const dispenses = await readDispenses(db, scope, visit.id);
    const reviews = readReviews ? await readReviews(db, scope, visit.id) : [];
    const prescriptions = await readPrescriptions(db, scope, visit.id);
    const published: SummaryReference[] = [];
    const prescriptionRequests = new Map<
        string,
        { requestIds: string[]; reviewerId: string | null }
    >();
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
        const medicationId = await deliverMedication(
            context,
            key,
            line.item,
            'prescription',
        );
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
                medicationReference: reference('Medication', medicationId),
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
        const existingGroup = prescriptionRequests.get(line.prescriptionId);
        if (existingGroup) {
            existingGroup.requestIds.push(id);
            existingGroup.reviewerId ??= line.reviewerId;
        } else {
            prescriptionRequests.set(line.prescriptionId, {
                requestIds: [id],
                reviewerId: line.reviewerId,
            });
        }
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
            const medicationId = await deliverMedication(
                context,
                lineKey,
                line.item,
                'dispense',
                line.batch,
            );
            const id = await deliver(
                context,
                lineKey,
                {
                    resourceType: 'MedicationDispense',
                    status: 'completed',
                    medicationReference: reference('Medication', medicationId),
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

    for (const review of reviews) {
        const key = 'prescription-review-' + review.id;
        const prescriptionInfo = prescriptionRequests.get(
            review.prescriptionId,
        );
        if (!prescriptionInfo || !prescriptionInfo.requestIds.length)
            blocked(
                key,
                'review_prescription_required',
                'QuestionnaireResponse.item',
            );
        if (!prescriptionInfo.reviewerId)
            blocked(
                key,
                'review_reviewer_required',
                'QuestionnaireResponse.author',
            );
        const reviewer = reference(
            'Practitioner',
            await practitioner(prescriptionInfo.reviewerId),
        );
        await deliver(context, key, {
            resourceType: 'QuestionnaireResponse',
            questionnaire: q0007Url,
            status: 'completed',
            subject,
            encounter,
            authored: review.authoredAt,
            author: reviewer,
            source: reviewer,
            item: [
                {
                    linkId: '1',
                    text: 'Persyaratan Administrasi',
                    item: [
                        conformityAnswer(
                            '1.1',
                            'Apakah nama, umur, jenis kelamin, berat badan dan tinggi badan pasien sudah sesuai?',
                            review.adminIdentitasPasien,
                        ),
                        conformityAnswer(
                            '1.2',
                            'Apakah nama, nomor ijin, alamat dan paraf dokter sudah sesuai?',
                            review.adminIdentitasDokter,
                        ),
                        conformityAnswer(
                            '1.3',
                            'Apakah tanggal resep sudah sesuai?',
                            review.adminTanggalResep,
                        ),
                        conformityAnswer(
                            '1.4',
                            'Apakah ruangan/unit asal resep sudah sesuai?',
                            review.adminUnitAsal,
                        ),
                    ],
                },
                {
                    linkId: '2',
                    text: 'Persyaratan Farmasetik',
                    item: [
                        conformityAnswer(
                            '2.1',
                            'Apakah nama obat, bentuk dan kekuatan sediaan sudah sesuai?',
                            review.farmasetikSediaan,
                        ),
                        conformityAnswer(
                            '2.2',
                            'Apakah dosis dan jumlah obat sudah sesuai?',
                            review.farmasetikDosisJumlah,
                        ),
                        conformityAnswer(
                            '2.3',
                            'Apakah stabilitas obat sudah sesuai?',
                            review.farmasetikStabilitas,
                        ),
                        conformityAnswer(
                            '2.4',
                            'Apakah aturan dan cara penggunaan obat sudah sesuai?',
                            review.farmasetikAturanPakai,
                        ),
                    ],
                },
                {
                    linkId: '3',
                    text: 'Persyaratan Klinis',
                    item: [
                        conformityAnswer(
                            '3.1',
                            'Apakah ketepatan indikasi, dosis, dan waktu penggunaan obat sudah sesuai?',
                            review.klinisTepatIndikasi,
                        ),
                        booleanAnswer(
                            '3.2',
                            'Apakah terdapat duplikasi pengobatan?',
                            review.klinisDuplikasi,
                        ),
                        booleanAnswer(
                            '3.3',
                            'Apakah terdapat Alergi dan Reaksi Obat yang Tidak Dikehendaki (ROTD)?',
                            review.klinisAlergi,
                        ),
                        booleanAnswer(
                            '3.4',
                            'Apakah terdapat kontraindikasi pengobatan?',
                            review.klinisKontraindikasi,
                        ),
                        booleanAnswer(
                            '3.5',
                            'Apakah terdapat interaksi obat?',
                            review.klinisInteraksi,
                        ),
                    ],
                },
                {
                    linkId: '4',
                    text: 'Resep yang dilakukan pengkajian resep',
                    answer: prescriptionInfo.requestIds.map((id) => ({
                        valueReference: reference('MedicationRequest', id),
                    })),
                },
            ],
        });
    }
    return published;
}
