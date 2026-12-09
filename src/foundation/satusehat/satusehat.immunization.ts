import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import { deliver, type ClinicalContext } from './satusehat.outpatient.ts';
import { facilityArgs, type Scope } from './satusehat.settings.ts';

const loinc = 'http://loinc.org';
const hl7 = 'http://terminology.hl7.org/CodeSystem/';
const kemkesReason =
    'http://terminology.kemkes.go.id/CodeSystem/immunization-reason';
const kemkesStatusReason =
    'http://terminology.kemkes.go.id/CodeSystem/immunization-statusReason';
const kfa = 'http://sys-ids.kemkes.go.id/kfa';
const cvx = 'http://hl7.org/fhir/sid/cvx';
const ucum = 'http://unitsofmeasure.org';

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

const routeMap: Record<string, { code: string; display: string }> = {
    IM: { code: 'IM', display: 'Injection, intramuscular' },
    PO: { code: 'PO', display: 'Swallow, oral' },
    SC: { code: 'SQ', display: 'Injection, subcutaneous' },
    SQ: { code: 'SQ', display: 'Injection, subcutaneous' },
    ID: { code: 'ID', display: 'Injection, intradermal' },
};

const actSiteMap: Record<string, string> = {
    LA: 'left arm',
    RA: 'right arm',
};

const statusReasonSystems: Record<string, { system: string; display: string }> =
    {
        IS000001: {
            system: kemkesStatusReason,
            display: 'Penundaan vaksinasi',
        },
        IS000002: { system: kemkesStatusReason, display: 'Tidak diberikan' },
        IMMUNE: { system: hl7 + 'v3-ActReason', display: 'Immunity' },
        MEDPREC: {
            system: hl7 + 'v3-ActReason',
            display: 'Medical precaution',
        },
        OSTOCK: {
            system: hl7 + 'v3-ActReason',
            display: 'Product out of stock',
        },
        PATOBJ: { system: hl7 + 'v3-ActReason', display: 'Patient objection' },
    };

export type RecordedImmunization = {
    id: string;
    examination_id: string;
    patient_id: string;
    vaccine_id: string | null;
    vaccine_code: string | null;
    vaccine_name: string;
    status: 'completed' | 'not-done';
    status_reason: string | null;
    primary_source: boolean;
    report_origin: 'provider' | 'record' | 'recall' | null;
    occurrence_at: string;
    recorded_at: string | null;
    dose_number: number | null;
    dose_quantity: number | null;
    dose_unit: string | null;
    route_code: string | null;
    site: string | null;
    lot_number: string | null;
    expiration_date: string | null;
    program_reason: string | null;
    kfa_code: string | null;
    cvx_group_code: string | null;
    cvx_code: string | null;
    section_id: string;
    room_id: string | null;
    performer_id: string | null;
    has_aefi: boolean;
    aefi_symptoms: string | null;
    aefi_at: string | null;
    notes: string | null;
};

export type ReadSatusehatImmunizations = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<RecordedImmunization[]>;

function mappingRequired(
    row: RecordedImmunization,
    field: string,
    code:
        | 'immunization_mapping_required'
        | 'location_mapping_required' = 'immunization_mapping_required',
) {
    const error = new SatusehatFailure(code, field);
    error.resourceKey = 'immunization-' + row.id;
    return error;
}

function vaccineCodings(row: RecordedImmunization): Coding[] {
    const codings: Coding[] = [];
    if (row.kfa_code && /^93\d{6}$/.test(row.kfa_code)) {
        codings.push(coding(kfa, row.kfa_code, row.vaccine_name));
    }
    if (row.cvx_code?.trim()) {
        codings.push(coding(cvx, row.cvx_code.trim(), row.vaccine_name));
    }
    if (!codings.length && row.cvx_group_code?.trim()) {
        codings.push(coding(kfa, row.cvx_group_code.trim()));
    }
    return codings;
}

const ucumDoseUnits: Record<string, { code: string; unit: string }> = {
    ml: { code: 'mL', unit: 'mL' },
    tetes: { code: '[drp]', unit: 'drop' },
    '{tetes}': { code: '[drp]', unit: 'drop' },
    drop: { code: '[drp]', unit: 'drop' },
    '[drp]': { code: '[drp]', unit: 'drop' },
    dosis: { code: '{dose}', unit: 'dose' },
    '{dosis}': { code: '{dose}', unit: 'dose' },
    dose: { code: '{dose}', unit: 'dose' },
    '{dose}': { code: '{dose}', unit: 'dose' },
    mg: { code: 'mg', unit: 'mg' },
    ug: { code: 'ug', unit: 'ug' },
    mcg: { code: 'ug', unit: 'ug' },
    iu: { code: '[IU]', unit: '[IU]' },
    '[iu]': { code: '[IU]', unit: '[IU]' },
    g: { code: 'g', unit: 'g' },
    l: { code: 'L', unit: 'L' },
};

function doseQuantityPayload(quantity: number | null, unit: string | null) {
    if (quantity == null || quantity <= 0) return undefined;
    const rawUnit = (unit ?? 'mL').trim();
    const mapped = ucumDoseUnits[rawUnit.toLowerCase()];
    if (mapped) {
        return {
            value: quantity,
            unit: mapped.unit,
            system: ucum,
            code: mapped.code,
        };
    }
    return { value: quantity, unit: rawUnit };
}

function statusReasonPayload(reason: string | null) {
    const trimmed = reason?.trim() ?? '';
    if (!trimmed) return undefined;
    const upper = trimmed.toUpperCase();
    const known = statusReasonSystems[upper];
    if (known) {
        return concept(coding(known.system, upper, known.display));
    }
    return {
        coding: [
            coding(
                hl7 + 'v3-ActReason',
                'MEDPREC',
                statusReasonSystems.MEDPREC?.display,
            ),
        ],
        text: trimmed,
    };
}

function buildSitePayload(site: string | null) {
    const trimmed = site?.trim() ?? '';
    if (!trimmed) return undefined;
    const upper = trimmed.toUpperCase();
    const display = actSiteMap[upper];
    if (display) {
        return concept(coding(hl7 + 'v3-ActSite', upper, display));
    }
    return { text: trimmed };
}

async function resolveLocationId(
    db: Database,
    scope: Scope,
    sectionId: string,
    roomId: string | null,
): Promise<string | undefined> {
    const mappings = await db.rows(
        z.object({
            section_id: z.uuid(),
            room_id: z.uuid().nullable(),
            location_id: z.string(),
        }),
        'select section_id, room_id, location_id from satusehat_locations where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3',
        facilityArgs(scope),
    );
    const exact = mappings.find(
        (m) => m.section_id === sectionId && m.room_id === roomId,
    );
    if (exact) return exact.location_id;
    return mappings.find(
        (m) => m.section_id === sectionId && m.room_id === null,
    )?.location_id;
}

export async function publishSatusehatImmunizations(
    context: ClinicalContext,
    read: ReadSatusehatImmunizations,
): Promise<string[]> {
    const {
        db,
        scope,
        visit,
        encounterId,
        patientIhs,
        organizationId,
        practitioner,
    } = context;
    const rows = await read(db, scope, visit.id);
    if (!rows.length) return [];

    const ids: string[] = [];
    let blocked: SatusehatFailure | undefined;

    for (const row of rows) {
        const codings = vaccineCodings(row);
        if (!codings.length) {
            blocked ??= mappingRequired(row, 'Immunization.vaccineCode');
            continue;
        }
        const reasonCode = [
            concept(
                coding(kemkesReason, row.program_reason?.trim() || 'IM-Dasar'),
            ),
        ];
        const locationId = await resolveLocationId(
            db,
            scope,
            row.section_id,
            row.room_id,
        );

        if (row.status === 'not-done') {
            const sr = statusReasonPayload(row.status_reason);
            if (!sr) {
                blocked ??= mappingRequired(row, 'Immunization.statusReason');
                continue;
            }
            const performerIhs = row.performer_id
                ? await practitioner(row.performer_id)
                : undefined;
            ids.push(
                await deliver(
                    context,
                    'immunization-' + row.id,
                    {
                        resourceType: 'Immunization',
                        status: 'not-done',
                        statusReason: sr,
                        vaccineCode: { coding: codings },
                        patient: reference('Patient', patientIhs),
                        encounter: reference('Encounter', encounterId),
                        occurrenceDateTime: row.occurrence_at,
                        ...(row.recorded_at
                            ? { recorded: row.recorded_at }
                            : {}),
                        primarySource: true,
                        ...(locationId
                            ? { location: reference('Location', locationId) }
                            : {}),
                        performer: [
                            {
                                function: concept(
                                    coding(hl7 + 'v2-0443', 'OP'),
                                ),
                                actor: performerIhs
                                    ? reference('Practitioner', performerIhs)
                                    : reference('Organization', organizationId),
                            },
                        ],
                        reasonCode,
                        protocolApplied: [
                            { doseNumberPositiveInt: row.dose_number ?? 1 },
                        ],
                        ...(row.notes?.trim()
                            ? { note: [{ text: row.notes.trim() }] }
                            : {}),
                    },
                    [
                        {
                            system: `http://sys-ids.kemkes.go.id/immunization/${organizationId}`,
                            value: row.id,
                        },
                    ],
                ),
            );
            continue;
        }

        if (!row.primary_source) {
            const originCode = row.report_origin ?? 'recall';
            ids.push(
                await deliver(
                    context,
                    'immunization-' + row.id,
                    {
                        resourceType: 'Immunization',
                        status: 'completed',
                        vaccineCode: { coding: codings },
                        patient: reference('Patient', patientIhs),
                        encounter: reference('Encounter', encounterId),
                        occurrenceDateTime: row.occurrence_at,
                        ...(row.recorded_at
                            ? { recorded: row.recorded_at }
                            : {}),
                        primarySource: false,
                        reportOrigin: concept(
                            coding(hl7 + 'immunization-origin', originCode),
                        ),
                        performer: [
                            {
                                function: concept(
                                    coding(hl7 + 'v2-0443', 'EP'),
                                ),
                                actor: reference(
                                    'Organization',
                                    organizationId,
                                ),
                            },
                        ],
                        reasonCode,
                        protocolApplied: [
                            { doseNumberPositiveInt: row.dose_number ?? 1 },
                        ],
                        ...(row.notes?.trim()
                            ? { note: [{ text: row.notes.trim() }] }
                            : {}),
                    },
                    [
                        {
                            system: `http://sys-ids.kemkes.go.id/immunization/${organizationId}`,
                            value: row.id,
                        },
                    ],
                ),
            );
            continue;
        }

        if (!row.kfa_code || !/^93\d{6}$/.test(row.kfa_code)) {
            blocked ??= mappingRequired(row, 'Immunization.vaccineCode');
            continue;
        }
        if (!row.lot_number?.trim()) {
            blocked ??= mappingRequired(row, 'Immunization.lotNumber');
            continue;
        }
        const expirationDate = row.expiration_date?.slice(0, 10);
        if (!expirationDate) {
            blocked ??= mappingRequired(row, 'Immunization.expirationDate');
            continue;
        }
        if (!row.performer_id) {
            blocked ??= mappingRequired(row, 'Immunization.performer');
            continue;
        }
        if (!locationId) {
            blocked ??= mappingRequired(
                row,
                'Immunization.location',
                'location_mapping_required',
            );
            continue;
        }

        const performerIhs = await practitioner(row.performer_id);
        let aefiObservationId: string | undefined;
        if (row.has_aefi) {
            aefiObservationId = await deliver(
                context,
                'immunization-kipi-' + row.id,
                {
                    resourceType: 'Observation',
                    status: 'final',
                    category: [
                        concept(
                            coding(
                                hl7 + 'observation-category',
                                'exam',
                                'Exam',
                            ),
                        ),
                    ],
                    code: concept(
                        coding(loinc, '31044-1', 'Immunization reaction'),
                    ),
                    subject: reference('Patient', patientIhs),
                    encounter: reference('Encounter', encounterId),
                    effectiveDateTime: row.aefi_at ?? row.occurrence_at,
                    issued: row.recorded_at ?? row.occurrence_at,
                    performer: [reference('Practitioner', performerIhs)],
                    valueString:
                        row.aefi_symptoms?.trim() ||
                        row.notes?.trim() ||
                        'KIPI',
                },
                [
                    {
                        system: `http://sys-ids.kemkes.go.id/observation/${organizationId}`,
                        value: 'immunization-kipi-' + row.id,
                    },
                ],
            );
        }

        const route = row.route_code ? routeMap[row.route_code] : undefined;
        const doseQuantity = doseQuantityPayload(
            row.dose_quantity,
            row.dose_unit,
        );
        const site = buildSitePayload(row.site);

        ids.push(
            await deliver(
                context,
                'immunization-' + row.id,
                {
                    resourceType: 'Immunization',
                    status: 'completed',
                    vaccineCode: { coding: codings },
                    patient: reference('Patient', patientIhs),
                    encounter: reference('Encounter', encounterId),
                    occurrenceDateTime: row.occurrence_at,
                    ...(row.recorded_at ? { recorded: row.recorded_at } : {}),
                    primarySource: true,
                    location: reference('Location', locationId),
                    lotNumber: row.lot_number.trim(),
                    expirationDate,
                    ...(site ? { site } : {}),
                    ...(route
                        ? {
                              route: concept(
                                  coding(
                                      hl7 + 'v3-RouteOfAdministration',
                                      route.code,
                                      route.display,
                                  ),
                              ),
                          }
                        : {}),
                    ...(doseQuantity ? { doseQuantity } : {}),
                    performer: [
                        {
                            function: concept(coding(hl7 + 'v2-0443', 'AP')),
                            actor: reference('Practitioner', performerIhs),
                        },
                    ],
                    reasonCode,
                    protocolApplied: [
                        { doseNumberPositiveInt: row.dose_number ?? 1 },
                    ],
                    ...(aefiObservationId
                        ? {
                              reaction: [
                                  {
                                      date: row.aefi_at ?? row.occurrence_at,
                                      detail: reference(
                                          'Observation',
                                          aefiObservationId,
                                      ),
                                      reported: true,
                                  },
                              ],
                          }
                        : {}),
                    ...(row.notes?.trim()
                        ? { note: [{ text: row.notes.trim() }] }
                        : {}),
                },
                [
                    {
                        system: `http://sys-ids.kemkes.go.id/immunization/${organizationId}`,
                        value: row.id,
                    },
                ],
            ),
        );
    }

    if (blocked) throw blocked;
    return ids;
}
