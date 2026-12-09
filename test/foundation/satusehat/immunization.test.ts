import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
    SatusehatClient,
    SatusehatFailure,
} from '../../../src/foundation/satusehat/satusehat.client.ts';
import {
    publishSatusehatImmunizations,
    type RecordedImmunization,
} from '../../../src/foundation/satusehat/satusehat.immunization.ts';
import type { Database } from '../../../src/platform/database/index.ts';

const id = () => Bun.randomUUIDv7();
const tenantId = id();
const legalEntityId = id();
const facilityId = id();
const visitId = id();
const examinationId = id();
const patientId = id();
const vaccineId = id();
const sectionId = id();
const practitionerId = id();
const organizationId = 'org-fixture';
const patientIhs = 'patient-fixture';
const encounterId = 'encounter-fixture';
const locationId = 'loc-fixture';
const timestamp = '2026-11-16T02:20:00Z';

function baseRow(
    overrides: Partial<RecordedImmunization> = {},
): RecordedImmunization {
    return {
        id: id(),
        examination_id: examinationId,
        patient_id: patientId,
        vaccine_id: vaccineId,
        vaccine_code: 'PENTA',
        vaccine_name: 'Pentabio (DPT-HB-Hib)',
        status: 'completed',
        status_reason: null,
        primary_source: true,
        report_origin: null,
        occurrence_at: timestamp,
        recorded_at: timestamp,
        dose_number: 1,
        dose_quantity: 0.5,
        dose_unit: 'mL',
        route_code: 'IM',
        site: 'LA',
        lot_number: 'LOT-PENTA-01',
        expiration_date: '2028-12-31',
        program_reason: 'IM-Dasar',
        kfa_code: '93023101',
        cvx_group_code: 'VG17',
        cvx_code: '198',
        section_id: sectionId,
        room_id: null,
        performer_id: practitionerId,
        has_aefi: false,
        aefi_symptoms: null,
        aefi_at: null,
        notes: null,
        ...overrides,
    };
}

function createHarness(
    options: { dropFirstImmunizationResponse?: boolean } = {},
) {
    const requests: {
        method: string;
        path: string;
        query: string;
        body?: Record<string, unknown>;
    }[] = [];
    const clinical = new Map<
        string,
        {
            remote_id: string | null;
            payload_hash: string | null;
            create_pending: boolean;
        }
    >();
    const remoteStore: Record<string, unknown>[] = [];
    let droppedOnce = false;

    const db = {
        async rows(_schema: unknown, sql: string) {
            if (sql.includes('satusehat_locations')) {
                return [
                    {
                        section_id: sectionId,
                        room_id: null,
                        location_id: locationId,
                    },
                ];
            }
            return [];
        },
        async one(_schema: unknown, _sql: string, binds: Array<string>) {
            return clinical.get(binds[3] ?? '');
        },
        async execute(sql: string, binds: Array<string>) {
            const key = binds[3] ?? '';
            if (sql.startsWith('insert into satusehat_clinical_resources')) {
                const existing = clinical.get(key);
                clinical.set(key, {
                    remote_id: existing?.remote_id ?? null,
                    payload_hash: existing?.payload_hash ?? null,
                    create_pending: true,
                });
                return 1;
            }
            if (sql.includes('create_pending = false')) {
                const existing = clinical.get(key);
                const hasId = binds.length >= 5;
                const hasHash = binds.length >= 6;
                clinical.set(key, {
                    remote_id: hasId
                        ? (binds[4] ?? null)
                        : (existing?.remote_id ?? null),
                    payload_hash: hasHash
                        ? (binds[5] ?? null)
                        : (existing?.payload_hash ?? null),
                    create_pending: false,
                });
            }
            return 1;
        },
    } as unknown as Database;

    const transport: typeof fetch = Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(input instanceof Request ? input.url : input);
            if (url.pathname.endsWith('/accesstoken')) {
                return Response.json({
                    access_token: 'synthetic',
                    expires_in: 900,
                });
            }
            const path = url.pathname.replace('/fhir-r4/v1/', '');
            const method = init?.method ?? 'GET';
            if (method === 'GET') {
                requests.push({ method, path, query: url.search });
                return Response.json({
                    resourceType: 'Bundle',
                    type: 'searchset',
                    total: remoteStore.length,
                    entry: remoteStore.map((resource) => ({ resource })),
                });
            }
            const body = z
                .record(z.string(), z.unknown())
                .parse(JSON.parse(String(init?.body)));
            requests.push({ method, path, query: url.search, body });
            const existingId =
                method === 'PUT' ? path.split('/')[1] : undefined;
            const assignedId =
                existingId ??
                `${path.split('/')[0]?.toLowerCase()}-${remoteStore.length + 1}`;
            const saved = { ...body, id: assignedId };
            if (!existingId) remoteStore.push(saved);
            if (
                options.dropFirstImmunizationResponse &&
                path === 'Immunization' &&
                method === 'POST' &&
                !droppedOnce
            ) {
                droppedOnce = true;
                return new Response('upstream timeout', { status: 504 });
            }
            return Response.json(saved, {
                status: method === 'POST' ? 201 : 200,
            });
        },
        { preconnect: fetch.preconnect },
    );

    const context = {
        db,
        scope: { tenantId, legalEntityId, facilityId },
        visit: {
            id: visitId,
            number: 'REG-IM-001',
            unit_id: null,
            patient_id: patientId,
            status: 'selesai' as const,
            registered_at: timestamp,
            finished_at: timestamp,
            cancelled_at: null,
            destinations: [],
            diagnoses: [],
            examinations: [],
        },
        organizationId,
        encounterId,
        patientIhs,
        client: new SatusehatClient('sandbox-fixture', 'synthetic', transport),
        practitioner: async () => 'practitioner-ihs-1',
    };

    return { context, requests, clinical, remoteStore };
}

describe('SATUSEHAT immunization publisher', () => {
    test('sends completed primary immunization with KFA, lot, KIPI Observation, and is idempotent', async () => {
        const { context, requests } = createHarness();
        const row = baseRow({
            has_aefi: true,
            aefi_symptoms: 'Demam ringan dan bengkak lokal',
            aefi_at: '2026-11-16T07:00:00Z',
        });

        const ids = await publishSatusehatImmunizations(context, async () => [
            row,
        ]);
        expect(ids).toHaveLength(1);
        expect(requests).toHaveLength(2);

        const obsReq = requests[0]!;
        expect(obsReq.path).toBe('Observation');
        expect(obsReq.body?.code).toEqual({
            coding: [
                {
                    system: 'http://loinc.org',
                    code: '31044-1',
                    display: 'Immunization reaction',
                },
            ],
        });
        expect(obsReq.body?.valueString).toBe('Demam ringan dan bengkak lokal');

        const imReq = requests[1]!;
        expect(imReq.path).toBe('Immunization');
        expect(imReq.body).toMatchObject({
            resourceType: 'Immunization',
            status: 'completed',
            primarySource: true,
            lotNumber: 'LOT-PENTA-01',
            expirationDate: '2028-12-31',
            location: { reference: 'Location/' + locationId },
            protocolApplied: [{ doseNumberPositiveInt: 1 }],
            performer: [
                {
                    function: {
                        coding: [
                            {
                                system: 'http://terminology.hl7.org/CodeSystem/v2-0443',
                                code: 'AP',
                            },
                        ],
                    },
                    actor: { reference: 'Practitioner/practitioner-ihs-1' },
                },
            ],
            reaction: [
                {
                    date: '2026-11-16T07:00:00Z',
                    detail: { reference: 'Observation/observation-1' },
                    reported: true,
                },
            ],
        });

        await publishSatusehatImmunizations(context, async () => [row]);
        expect(requests).toHaveLength(2);
    });

    test('reconciles uncertain Immunization POST via patient search without duplicate create', async () => {
        const { context, requests, remoteStore } = createHarness({
            dropFirstImmunizationResponse: true,
        });
        const row = baseRow();

        await expect(
            publishSatusehatImmunizations(context, async () => [row]),
        ).rejects.toBeInstanceOf(SatusehatFailure);
        expect(remoteStore).toHaveLength(1);

        const ids = await publishSatusehatImmunizations(context, async () => [
            row,
        ]);
        expect(ids).toEqual(['immunization-1']);
        expect(remoteStore).toHaveLength(1);
        const searchReq = requests.find((r) => r.method === 'GET');
        expect(searchReq?.query).toContain('patient=' + patientIhs);
    });

    test('sends not-done with OP performer and historical recall with EP Organization', async () => {
        const { context, requests } = createHarness();
        const notDone = baseRow({
            status: 'not-done',
            status_reason: 'PATOBJ',
            kfa_code: null,
            lot_number: null,
            expiration_date: null,
            dose_number: null,
        });
        const historical = baseRow({
            status: 'completed',
            primary_source: false,
            report_origin: 'recall',
            kfa_code: null,
            cvx_group_code: null,
            lot_number: null,
            expiration_date: null,
            performer_id: null,
        });

        const ids = await publishSatusehatImmunizations(context, async () => [
            notDone,
            historical,
        ]);
        expect(ids).toHaveLength(2);
        expect(requests[0]?.body).toMatchObject({
            status: 'not-done',
            statusReason: {
                coding: [
                    {
                        system: 'http://terminology.hl7.org/CodeSystem/v3-ActReason',
                        code: 'PATOBJ',
                    },
                ],
            },
            performer: [
                {
                    function: { coding: [{ code: 'OP' }] },
                },
            ],
        });
        expect(requests[1]?.body).toMatchObject({
            status: 'completed',
            primarySource: false,
            reportOrigin: {
                coding: [
                    {
                        system: 'http://terminology.hl7.org/CodeSystem/immunization-origin',
                        code: 'recall',
                    },
                ],
            },
            performer: [
                {
                    function: { coding: [{ code: 'EP' }] },
                    actor: { reference: 'Organization/' + organizationId },
                },
            ],
        });
    });

    test('rejects primary completed immunization missing KFA 93xxxxxx or lotNumber', async () => {
        const { context } = createHarness();
        const missingKfa = baseRow({ kfa_code: null });
        await expect(
            publishSatusehatImmunizations(context, async () => [missingKfa]),
        ).rejects.toMatchObject({
            code: 'immunization_mapping_required',
            field: 'Immunization.vaccineCode',
        });

        const missingLot = baseRow({ lot_number: null });
        await expect(
            publishSatusehatImmunizations(context, async () => [missingLot]),
        ).rejects.toMatchObject({
            code: 'immunization_mapping_required',
            field: 'Immunization.lotNumber',
        });
    });
});
