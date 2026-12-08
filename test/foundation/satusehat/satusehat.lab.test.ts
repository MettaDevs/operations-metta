import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { Database } from '../../../src/platform/database/index.ts';
import { SatusehatClient } from '../../../src/foundation/satusehat/satusehat.client.ts';
import {
    publishSatusehatLab,
    satusehatLabOrderSchema,
} from '../../../src/foundation/satusehat/satusehat.lab.ts';

const id = () => Bun.randomUUIDv7();
const visitId = id();
const unitId = id();
const patientId = id();
const practitionerId = id();
const specimenId = id();
const itemId = id();
const resultId = id();
const timestamp = '2026-11-16T05:00:00Z';
const completed = '2026-11-16T05:15:00Z';

const order = satusehatLabOrderSchema.parse({
    id: id(),
    number: 'LAB-TEST-001',
    status: 'selesai',
    priority: 'routine',
    operating_unit_id: unitId,
    note: null,
    conclusion: null,
    requester_id: practitionerId,
    examiner_id: practitionerId,
    responsible_id: practitionerId,
    external: false,
    ordered_at: timestamp,
    completed_at: completed,
    items: [
        {
            id: itemId,
            name: 'Hemoglobin',
            code: '718-7',
            cancelled: false,
            results: [
                {
                    id: resultId,
                    code: '718-7',
                    name: 'Hemoglobin',
                    type: 'numerik',
                    value: '13.0',
                    numeric_value: 13,
                    unit: 'g/dL',
                    ucum: 'g/dL',
                    specimen_id: specimenId,
                    reference_text: null,
                    reference_low: 12,
                    reference_high: 16,
                    interpretation: 'normal',
                    note: null,
                    performer_id: practitionerId,
                    measured_at: completed,
                },
            ],
        },
    ],
    specimens: [
        {
            id: specimenId,
            number: 'SPEC-TEST-001',
            name: 'Darah vena',
            code: '122555007',
            status: 'available',
            deleted: false,
            quantity: 3,
            unit: 'mL',
            ucum: 'mL',
            collector_id: practitionerId,
            method: null,
            method_code: null,
            body_site: null,
            body_site_code: null,
            fasting_status: null,
            fasting_hours: null,
            condition: null,
            note: null,
            collected_at: timestamp,
            transported_at: timestamp,
            received_at: timestamp,
            receiver_id: practitionerId,
        },
    ],
});

function getCase() {
    const requests: {
        method: string;
        path: string;
        body: Record<string, unknown>;
    }[] = [];
    const results = new Map<
        string,
        { remote_id: string; payload_hash: string; create_pending: boolean }
    >();
    const db = {
        async rows() {
            return [...results.keys()].map((resource_key) => ({
                resource_key,
            }));
        },
        async one(_schema: unknown, _sql: string, binds: Array<string>) {
            return results.get(binds[3] ?? '');
        },
        async execute(_sql: string, binds: Array<string>) {
            const [, , , resourceKey, remoteId, payloadHash] = binds;
            if (resourceKey && remoteId && payloadHash)
                results.set(resourceKey, {
                    remote_id: remoteId,
                    payload_hash: payloadHash,
                    create_pending: false,
                });
            return 1;
        },
    } as unknown as Database;
    const transport: typeof fetch = Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(input instanceof Request ? input.url : input);
            if (url.pathname.endsWith('/accesstoken'))
                return Response.json({
                    access_token: 'synthetic',
                    expires_in: 900,
                });
            const path = url.pathname.replace('/fhir-r4/v1/', '');
            const method = init?.method ?? '';
            const body = z
                .record(z.string(), z.unknown())
                .parse(JSON.parse(String(init?.body)));
            requests.push({ method, path, body });
            return Response.json({
                ...body,
                id: path.split('/')[0]?.toLowerCase() + '-fixture',
            });
        },
        { preconnect: fetch.preconnect },
    );
    const context = {
        db,
        scope: { tenantId: id(), legalEntityId: id(), facilityId: unitId },
        visit: {
            id: visitId,
            number: 'REG-TEST-001',
            unit_id: null,
            patient_id: patientId,
            status: 'selesai' as const,
            registered_at: timestamp,
            finished_at: completed,
            cancelled_at: null,
            destinations: [],
            diagnoses: [],
            examinations: [],
        },
        organizationId: 'org-fixture',
        encounterId: 'encounter-fixture',
        patientIhs: 'patient-fixture',
        client: new SatusehatClient('sandbox-fixture', 'synthetic', transport),
        practitioner: async () => 'practitioner-fixture',
    };
    return { context, requests };
}

test('mengirim order lab sebelum hasil, dan menyelesaikan rantai FHIR tanpa duplikat', async () => {
    const { context, requests } = getCase();
    await publishSatusehatLab(context, async () => [
        { ...order, status: 'diproses', completed_at: null },
    ]);
    expect(requests.map(({ method, path }) => [method, path])).toEqual([
        ['POST', 'ServiceRequest'],
        ['POST', 'Specimen'],
    ]);
    expect(requests[0]?.body).toMatchObject({
        status: 'active',
        encounter: { reference: 'Encounter/encounter-fixture' },
        requester: { reference: 'Practitioner/practitioner-fixture' },
        code: { coding: [{ system: 'http://loinc.org', code: '718-7' }] },
    });
    expect(requests[1]?.body).toMatchObject({
        type: {
            coding: [{ system: 'http://snomed.info/sct', code: '122555007' }],
        },
        request: [{ reference: 'ServiceRequest/servicerequest-fixture' }],
        collection: { quantity: { code: 'mL', value: 3 } },
        extension: [
            {
                url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/TransportedTime',
                valueDateTime: timestamp,
            },
            {
                url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/ReceivedPerson',
                valueReference: {
                    reference: 'Practitioner/practitioner-fixture',
                },
            },
        ],
    });
    expect(requests[1]?.body).not.toHaveProperty('encounter');

    await publishSatusehatLab(context, async () => [order]);
    expect(requests.slice(2).map(({ method, path }) => [method, path])).toEqual(
        [
            ['PUT', 'ServiceRequest/servicerequest-fixture'],
            ['POST', 'Observation'],
            ['POST', 'DiagnosticReport'],
        ],
    );
    expect(requests[3]?.body).toMatchObject({
        status: 'final',
        basedOn: [{ reference: 'ServiceRequest/servicerequest-fixture' }],
        specimen: { reference: 'Specimen/specimen-fixture' },
        valueQuantity: {
            value: 13,
            code: 'g/dL',
            system: 'http://unitsofmeasure.org',
        },
    });
    expect(requests[4]?.body).toMatchObject({
        status: 'final',
        identifier: [
            {
                system: 'http://sys-ids.kemkes.go.id/diagnostic/org-fixture/lab',
                value: 'LAB-TEST-001:' + itemId,
            },
        ],
        basedOn: [{ reference: 'ServiceRequest/servicerequest-fixture' }],
        specimen: [{ reference: 'Specimen/specimen-fixture' }],
        result: [{ reference: 'Observation/observation-fixture' }],
    });
    await publishSatusehatLab(context, async () => [order]);
    expect(requests).toHaveLength(5);
});

test('menahan laporan final ketika hasil belum dihubungkan ke spesimen', async () => {
    const { context, requests } = getCase();
    const withoutSpecimen = {
        ...order,
        items: order.items.map((item) => ({
            ...item,
            results: item.results.map((result) => ({
                ...result,
                specimen_id: null,
            })),
        })),
        specimens: [],
    };
    await expect(
        publishSatusehatLab(context, async () => [withoutSpecimen]),
    ).rejects.toMatchObject({
        code: 'lab_specimen_required',
        field: 'Observation.specimen',
    });
    expect(requests.map(({ path }) => path)).toEqual(['ServiceRequest']);
});

test('menahan order lab dari unit lain pada koneksi fasyankes kunjungan', async () => {
    const { context, requests } = getCase();
    await expect(
        publishSatusehatLab(context, async () => [
            { ...order, operating_unit_id: id() },
        ]),
    ).rejects.toMatchObject({
        code: 'lab_facility_mismatch',
        field: 'ServiceRequest.performer',
    });
    expect(requests).toHaveLength(0);
});
