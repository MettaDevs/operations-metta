import { afterAll, describe, expect, test } from 'bun:test';
import { readSatusehatPrescriptions } from '../../../modules/healthcare/src/examination/medical-record/prescription.satusehat.ts';
import { readSatusehatVisit } from '../../../modules/healthcare/src/registration/visit/visit.satusehat.ts';
import {
    api as healthcare,
    createClinic,
    json,
} from '../../../modules/healthcare/test/support/examination-fixture.ts';
import { readSatusehatDispenses } from '../../../modules/pharmacy/src/dispensing/dispensing/dispensing.satusehat.ts';
import { readSatusehatPrescriptionReviews } from '../../../modules/pharmacy/src/dispensing/prescription-review/prescription-review.satusehat.ts';
import {
    api as pharmacy,
    inventoryApi,
    pharmacyDuties,
} from '../../../modules/pharmacy/test/support/pharmacy-fixture.ts';
import { NumberSequences } from '../../../src/foundation/number-sequence/index.ts';
import { SatusehatClient } from '../../../src/foundation/satusehat/satusehat.client.ts';
import { publishSatusehatPharmacy } from '../../../src/foundation/satusehat/satusehat.pharmacy.ts';
import { Database } from '../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../support/operations-app.ts';
import {
    createMember,
    entitle,
    grantAllOrganizations,
    recordInstallation,
} from '../../support/tenant-fixtures.ts';

describe.skipIf(!process.env.DB_HOST)('SATUSEHAT pharmacy delivery', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    test('handover sends once with its real stock batch, even when the first response is lost', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'Klinik Uji Resep FHIR',
        );
        const { tenantId, legalEntityId } = clinic;
        await entitle(pool, tenantId, 'pharmacy');
        await recordInstallation(pool, tenantId, 'pharmacy');
        const operator = await createMember(pool, tenantId, [
            ...pharmacyDuties,
            'core.vendor.manage',
            'core.purchase-receipt.manage',
            'pharmacy.dispensing.manage',
        ]);
        await grantAllOrganizations(pool, tenantId, operator.membershipId);
        const admin = browser();
        await admin.login(operator.email, operator.password);
        const created = async (
            path: string,
            body: Record<string, unknown>,
            session = admin,
        ) =>
            (
                await json<{ data: { id: string; version: number } }>(
                    await session.post(path, body),
                    201,
                )
            ).data;

        const connection = await pool.reserve();
        const db = new Database(connection, undefined, Bun.randomUUIDv7());
        try {
            await new NumberSequences(
                db,
                tenantId,
                operator.userId,
            ).createUnitDefaults(clinic.unit);
            await pool`update sim_m_nakes set user_id = ${operator.userId}
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
            const unitSystem =
                'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm';
            await pool`update gd_m_satuan set kode_satusehat = 'TAB', sistem_kode_satusehat = ${unitSystem}
                where tenant_id = ${tenantId} and id = ${clinic.unitTab}`;
            const location = await created(inventoryApi + '/locations', {
                code: 'FARMASI',
                name: 'Farmasi Uji',
                operating_unit_id: clinic.unit,
            });
            await created(pharmacy + '/service-locations', {
                operating_unit_id: clinic.unit,
                section_id: null,
                location_id: location.id,
            });
            const tracking = await created(
                inventoryApi + '/item-tracking-codes',
                {
                    code: 'OBAT',
                    name: 'Obat berbatch',
                    batch_required: true,
                    expiry_required: true,
                },
            );
            const item = await created(
                healthcare + '/drugs',
                {
                    code: 'OBAT-UJI',
                    name: 'Obat Uji',
                    base_unit_id: clinic.unitTab,
                    dosage_form_id: null,
                    is_prescribable: true,
                },
                clinic.admin,
            );
            const kfa = '93000001';
            await pool`update gd_m_barang set kode_kfa = ${kfa}, profil_pelacakan_id = ${tracking.id}
                where tenant_id = ${tenantId} and id = ${item.id}`;
            const vendor = await created('/api/v1/purchasing/vendors', {
                name: 'PBF Uji',
                tax_number: '01.234.567.8-901.000',
            });
            const receipt = await created('/api/v1/purchasing/receipts', {
                vendor_id: vendor.id,
                location_id: location.id,
                posting_date: clinic.today,
                lines: [
                    {
                        item_id: item.id,
                        unit_id: clinic.unitTab,
                        quantity: 10,
                        unit_cost: 500,
                        batch_number: 'SAT-RX-01',
                        expiry_date: '2099-01-01',
                    },
                ],
            });
            await json(
                await admin.post(
                    '/api/v1/purchasing/receipts/' + receipt.id + '/post',
                    { version: receipt.version },
                ),
                200,
            );

            const { visitId, destinationId } = await clinic.visit();
            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);
            const metadata = await json<{
                usage_instructions: { id: string }[];
            }>(
                await clinic.admin.get(
                    healthcare + '/examination/medical-record/metadata',
                ),
                200,
            );
            await json(
                await clinic.save(destinationId, {
                    prescriptions: [
                        {
                            id: null,
                            notes: null,
                            lines: [
                                {
                                    drug_id: item.id,
                                    compound: null,
                                    quantity: 4,
                                    signa: '3x1',
                                    usage_instruction_id:
                                        metadata.usage_instructions[0]?.id,
                                    ...clinic.dosage,
                                    notes: null,
                                },
                            ],
                        },
                    ],
                }),
                200,
            );
            const record = await clinic.show(destinationId);
            await json(
                await clinic.admin.post(
                    healthcare +
                        '/examination/destinations/' +
                        destinationId +
                        '/prescriptions/send',
                    {
                        version: record.data.version,
                        prescriptions: record.data.prescriptions,
                        doctor_id: clinic.doctor,
                    },
                ),
                200,
            );
            const [queued] = await pool<
                { id: string }[]
            >`select id from far_tr_resep
                where tenant_id = ${tenantId} and kunjungan_id = ${visitId}`;
            expect(queued).toBeDefined();
            if (!queued) throw new Error('Resep belum masuk antrean farmasi.');
            const path =
                pharmacy + '/prescriptions/' + queued.id + '/dispensing';
            const prep = await json<{
                data: { dispensing: { version: number } };
            }>(await admin.post(path + '/prepare'), 200);

            const scope = { tenantId, legalEntityId };
            const visit = await readSatusehatVisit(db, scope, visitId);
            expect(visit).toBeDefined();
            if (!visit) throw new Error('Kunjungan uji tidak ditemukan.');
            const organizationId = 'org-test';
            await pool`insert into satusehat_connections
                (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
                values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${organizationId}, 'simulated', 'simulated')`;
            await pool`insert into satusehat_encounters
                (tenant_id, legal_entity_id, facility_id, visit_id, registration_number, correlation_id)
                values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${visitId}, ${visit.number}, ${Bun.randomUUIDv7()})`;

            const writes: Record<string, unknown>[] = [];
            let storedDispense: Record<string, unknown> | undefined;
            let recognizeDispense = false;
            const fetchFixture: typeof fetch = Object.assign(
                async (
                    input: Parameters<typeof fetch>[0],
                    init?: Parameters<typeof fetch>[1],
                ) => {
                    const url = new URL(
                        input instanceof Request ? input.url : input,
                    );
                    if (url.pathname.endsWith('/accesstoken'))
                        return Response.json({
                            access_token: 'simulated',
                            expires_in: 60,
                        });
                    if (init?.method === 'GET') {
                        expect(
                            url.pathname.endsWith('/MedicationDispense'),
                        ).toBe(true);
                        expect(url.searchParams.get('subject')).toBe(
                            'patient-test',
                        );
                        expect(url.searchParams.get('context')).toBe(
                            'encounter-test',
                        );
                        const resource = recognizeDispense
                            ? storedDispense
                            : undefined;
                        return Response.json({
                            resourceType: 'Bundle',
                            type: 'searchset',
                            total: resource ? 1 : 0,
                            entry: resource ? [{ resource }] : [],
                        });
                    }
                    if (typeof init?.body !== 'string')
                        throw new Error('Payload FHIR harus JSON.');
                    const body = JSON.parse(init.body) as Record<
                        string,
                        unknown
                    >;
                    const saved = {
                        ...body,
                        id:
                            'mock-' +
                            body.resourceType +
                            (body.batch ? '-batched' : ''),
                    };
                    if (init.method === 'PUT') {
                        expect(
                            url.pathname.endsWith(
                                '/MedicationDispense/' + saved.id,
                            ),
                        ).toBe(true);
                        return Response.json(saved);
                    }
                    expect(init.method).toBe('POST');
                    writes.push(body);
                    if (body.resourceType === 'MedicationDispense') {
                        storedDispense = saved;
                        throw new Error(
                            'Koneksi putus setelah server menyimpan penyerahan.',
                        );
                    }
                    return Response.json(saved, { status: 201 });
                },
                { preconnect: fetch.preconnect },
            );
            const send = () =>
                publishSatusehatPharmacy(
                    {
                        db,
                        scope,
                        visit,
                        organizationId,
                        patientIhs: 'patient-test',
                        encounterId: 'encounter-test',
                        client: new SatusehatClient(
                            'simulated',
                            'simulated',
                            fetchFixture,
                        ),
                        practitioner: async (id) => {
                            expect(id).toBe(clinic.doctor);
                            return 'practitioner-test';
                        },
                    },
                    readSatusehatPrescriptions,
                    readSatusehatDispenses,
                );

            await send();
            expect(writes.map((body) => body.resourceType)).toEqual([
                'Medication',
                'MedicationRequest',
            ]);
            expect(writes[0]).toMatchObject({
                resourceType: 'Medication',
                status: 'active',
                code: { coding: [{ code: kfa }] },
                extension: [
                    {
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
            });
            expect(writes[1]).toMatchObject({
                subject: { reference: 'Patient/patient-test' },
                encounter: { reference: 'Encounter/encounter-test' },
                medicationReference: {
                    reference: 'Medication/mock-Medication',
                },
                dosageInstruction: [
                    {
                        doseAndRate: [
                            { doseQuantity: { value: 1, code: 'TAB' } },
                        ],
                    },
                ],
                dispenseRequest: { quantity: { value: 4, code: 'TAB' } },
            });
            expect('contained' in writes[1]!).toBe(false);
            await json(
                await admin.post(path + '/hand-over', {
                    received_by_patient: true,
                    version: prep.data.dispensing.version,
                }),
                200,
            );
            await pool`update sim_m_nakes set user_id = null
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
            await expect(send()).rejects.toMatchObject({ uncertain: true });
            expect(writes.map((body) => body.resourceType)).toEqual([
                'Medication',
                'MedicationRequest',
                'Medication',
                'MedicationDispense',
            ]);
            expect(writes[2]).toMatchObject({
                resourceType: 'Medication',
                batch: { lotNumber: 'SAT-RX-01' },
            });
            expect(writes[3]).toMatchObject({
                status: 'completed',
                context: { reference: 'Encounter/encounter-test' },
                medicationReference: {
                    reference: 'Medication/mock-Medication-batched',
                },
                authorizingPrescription: [
                    { reference: 'MedicationRequest/mock-MedicationRequest' },
                ],
                performer: [
                    { actor: { reference: 'Practitioner/practitioner-test' } },
                ],
                receiver: [{ reference: 'Patient/patient-test' }],
                quantity: { value: 4, code: 'TAB' },
            });
            expect('contained' in writes[3]!).toBe(false);
            await expect(send()).rejects.toMatchObject({
                code: 'clinical_reconciliation_required',
            });
            recognizeDispense = true;
            await send();
            await send();
            expect(writes).toHaveLength(4);
        } finally {
            connection.release();
        }
    }, 30_000);

    test('prescription review sends QuestionnaireResponse Q0007 without identifier, reconciles, and updates on change', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'Klinik Uji Kaji FHIR',
        );
        const { tenantId, legalEntityId } = clinic;
        await entitle(pool, tenantId, 'pharmacy');
        await recordInstallation(pool, tenantId, 'pharmacy');
        const operator = await createMember(pool, tenantId, [
            ...pharmacyDuties,
            'pharmacy.dispensing.manage',
        ]);
        await grantAllOrganizations(pool, tenantId, operator.membershipId);
        const admin = browser();
        await admin.login(operator.email, operator.password);
        const created = async (
            path: string,
            body: Record<string, unknown>,
            session = admin,
        ) =>
            (
                await json<{ data: { id: string; version: number } }>(
                    await session.post(path, body),
                    201,
                )
            ).data;

        const connection = await pool.reserve();
        const db = new Database(connection, undefined, Bun.randomUUIDv7());
        try {
            await pool`update sim_m_nakes set user_id = ${operator.userId}
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
            const unitSystem =
                'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm';
            await pool`update gd_m_satuan set kode_satusehat = 'TAB', sistem_kode_satusehat = ${unitSystem}
                where tenant_id = ${tenantId} and id = ${clinic.unitTab}`;
            const item = await created(
                healthcare + '/drugs',
                {
                    code: 'OBAT-Q0007',
                    name: 'Obat Q0007',
                    base_unit_id: clinic.unitTab,
                    dosage_form_id: null,
                    is_prescribable: true,
                },
                clinic.admin,
            );
            const kfa = '93000002';
            await pool`update gd_m_barang set kode_kfa = ${kfa}
                where tenant_id = ${tenantId} and id = ${item.id}`;

            const { visitId, destinationId } = await clinic.visit();
            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);
            const metadata = await json<{
                usage_instructions: { id: string }[];
            }>(
                await clinic.admin.get(
                    healthcare + '/examination/medical-record/metadata',
                ),
                200,
            );
            await json(
                await clinic.save(destinationId, {
                    prescriptions: [
                        {
                            id: null,
                            notes: null,
                            lines: [
                                {
                                    drug_id: item.id,
                                    compound: null,
                                    quantity: 4,
                                    signa: '3x1',
                                    usage_instruction_id:
                                        metadata.usage_instructions[0]?.id,
                                    ...clinic.dosage,
                                    notes: null,
                                },
                            ],
                        },
                    ],
                }),
                200,
            );
            const record = await clinic.show(destinationId);
            await json(
                await clinic.admin.post(
                    healthcare +
                        '/examination/destinations/' +
                        destinationId +
                        '/prescriptions/send',
                    {
                        version: record.data.version,
                        prescriptions: record.data.prescriptions,
                        doctor_id: clinic.doctor,
                    },
                ),
                200,
            );
            const [queued] = await pool<
                { id: string }[]
            >`select id from far_tr_resep
                where tenant_id = ${tenantId} and kunjungan_id = ${visitId}`;
            expect(queued).toBeDefined();
            const reviewPath =
                pharmacy + '/prescriptions/' + queued!.id + '/review';
            const reviewPayload = {
                admin_identitas_pasien: 'sesuai',
                admin_identitas_dokter: 'sesuai',
                admin_tanggal_resep: 'sesuai',
                admin_unit_asal: 'sesuai',
                farmasetik_sediaan: 'sesuai',
                farmasetik_dosis_jumlah: 'sesuai',
                farmasetik_stabilitas: 'sesuai',
                farmasetik_aturan_pakai: 'sesuai',
                klinis_tepat_indikasi: 'sesuai',
                klinis_duplikasi: false,
                klinis_alergi: false,
                klinis_kontraindikasi: false,
                klinis_interaksi: false,
                notes: null,
            };
            const firstReview = await json<{
                data: { version: number };
            }>(await admin.put(reviewPath, reviewPayload), 200);

            const scope = { tenantId, legalEntityId };
            const visit = await readSatusehatVisit(db, scope, visitId);
            expect(visit).toBeDefined();
            const organizationId = 'org-test';
            await pool`insert into satusehat_connections
                (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
                values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${organizationId}, 'simulated', 'simulated')`;
            await pool`insert into satusehat_encounters
                (tenant_id, legal_entity_id, facility_id, visit_id, registration_number, correlation_id)
                values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${visitId}, ${visit!.number}, ${Bun.randomUUIDv7()})`;

            const posts: Record<string, unknown>[] = [];
            const puts: Record<string, unknown>[] = [];
            let storedReview: Record<string, unknown> | undefined;
            let recognizeReview = false;
            let failFirstReviewPost = true;
            const fetchFixture: typeof fetch = Object.assign(
                async (
                    input: Parameters<typeof fetch>[0],
                    init?: Parameters<typeof fetch>[1],
                ) => {
                    const url = new URL(
                        input instanceof Request ? input.url : input,
                    );
                    if (url.pathname.endsWith('/accesstoken'))
                        return Response.json({
                            access_token: 'simulated',
                            expires_in: 60,
                        });
                    if (init?.method === 'GET') {
                        expect(
                            url.pathname.endsWith('/QuestionnaireResponse'),
                        ).toBe(true);
                        expect(url.searchParams.get('subject')).toBe(
                            'patient-test',
                        );
                        expect(url.searchParams.get('encounter')).toBe(
                            'encounter-test',
                        );
                        const resource = recognizeReview
                            ? storedReview
                            : undefined;
                        return Response.json({
                            resourceType: 'Bundle',
                            type: 'searchset',
                            total: resource ? 1 : 0,
                            entry: resource ? [{ resource }] : [],
                        });
                    }
                    if (typeof init?.body !== 'string')
                        throw new Error('Payload FHIR harus JSON.');
                    const body = JSON.parse(init.body) as Record<
                        string,
                        unknown
                    >;
                    const saved = {
                        ...body,
                        id:
                            'mock-' +
                            body.resourceType +
                            (body.batch ? '-batched' : ''),
                    };
                    if (init.method === 'PUT') {
                        expect(
                            url.pathname.endsWith(
                                '/QuestionnaireResponse/' + saved.id,
                            ),
                        ).toBe(true);
                        puts.push(body);
                        return Response.json(saved);
                    }
                    expect(init.method).toBe('POST');
                    posts.push(body);
                    if (
                        body.resourceType === 'QuestionnaireResponse' &&
                        failFirstReviewPost
                    ) {
                        failFirstReviewPost = false;
                        storedReview = saved;
                        throw new Error(
                            'Koneksi putus setelah server menyimpan QuestionnaireResponse.',
                        );
                    }
                    return Response.json(saved, { status: 201 });
                },
                { preconnect: fetch.preconnect },
            );

            const send = () =>
                publishSatusehatPharmacy(
                    {
                        db,
                        scope,
                        visit: visit!,
                        organizationId,
                        patientIhs: 'patient-test',
                        encounterId: 'encounter-test',
                        client: new SatusehatClient(
                            'simulated',
                            'simulated',
                            fetchFixture,
                        ),
                        practitioner: async () => 'practitioner-test',
                    },
                    readSatusehatPrescriptions,
                    readSatusehatDispenses,
                    readSatusehatPrescriptionReviews,
                );

            await expect(send()).rejects.toMatchObject({ uncertain: true });
            expect(posts.map((body) => body.resourceType)).toEqual([
                'Medication',
                'MedicationRequest',
                'QuestionnaireResponse',
            ]);
            const postedQr = posts[2]!;
            expect('identifier' in postedQr).toBe(false);
            expect(postedQr).toMatchObject({
                resourceType: 'QuestionnaireResponse',
                questionnaire: 'https://fhir.kemkes.go.id/Questionnaire/Q0007',
                status: 'completed',
                subject: { reference: 'Patient/patient-test' },
                encounter: { reference: 'Encounter/encounter-test' },
                author: { reference: 'Practitioner/practitioner-test' },
                source: { reference: 'Practitioner/practitioner-test' },
                item: [
                    {
                        linkId: '1',
                        text: 'Persyaratan Administrasi',
                        item: [
                            {
                                linkId: '1.1',
                                answer: [
                                    {
                                        valueCoding: {
                                            system: 'http://terminology.kemkes.go.id/CodeSystem/clinical-term',
                                            code: 'OV000052',
                                            display: 'Sesuai',
                                        },
                                    },
                                ],
                            },
                            { linkId: '1.2' },
                            { linkId: '1.3' },
                            { linkId: '1.4' },
                        ],
                    },
                    { linkId: '2', text: 'Persyaratan Farmasetik' },
                    {
                        linkId: '3',
                        text: 'Persyaratan Klinis',
                        item: [
                            { linkId: '3.1' },
                            {
                                linkId: '3.2',
                                answer: [{ valueBoolean: false }],
                            },
                            {
                                linkId: '3.3',
                                answer: [{ valueBoolean: false }],
                            },
                            {
                                linkId: '3.4',
                                answer: [{ valueBoolean: false }],
                            },
                            {
                                linkId: '3.5',
                                answer: [{ valueBoolean: false }],
                            },
                        ],
                    },
                    {
                        linkId: '4',
                        text: 'Resep yang dilakukan pengkajian resep',
                        answer: [
                            {
                                valueReference: {
                                    reference:
                                        'MedicationRequest/mock-MedicationRequest',
                                },
                            },
                        ],
                    },
                ],
            });

            await expect(send()).rejects.toMatchObject({
                code: 'clinical_reconciliation_required',
            });
            recognizeReview = true;
            const summaryRefs = await send();
            expect(
                summaryRefs.every(
                    (ref) =>
                        !ref.reference.startsWith('QuestionnaireResponse/'),
                ),
            ).toBe(true);
            expect(puts).toHaveLength(1);
            await send();
            expect(posts).toHaveLength(3);
            expect(puts).toHaveLength(1);

            const thirdReview = await json<{ data: { version: number } }>(
                await admin.put(reviewPath, {
                    ...reviewPayload,
                    admin_unit_asal: 'tidak_sesuai',
                    klinis_interaksi: true,
                    version: firstReview.data.version,
                }),
                200,
            );
            await send();
            expect(puts).toHaveLength(2);
            expect(puts[1]).toMatchObject({
                id: 'mock-QuestionnaireResponse',
                item: [
                    {
                        linkId: '1',
                        item: [
                            { linkId: '1.1' },
                            { linkId: '1.2' },
                            { linkId: '1.3' },
                            {
                                linkId: '1.4',
                                answer: [
                                    {
                                        valueCoding: {
                                            code: 'OV000053',
                                            display: 'Tidak Sesuai',
                                        },
                                    },
                                ],
                            },
                        ],
                    },
                    { linkId: '2' },
                    {
                        linkId: '3',
                        item: [
                            { linkId: '3.1' },
                            { linkId: '3.2' },
                            { linkId: '3.3' },
                            { linkId: '3.4' },
                            {
                                linkId: '3.5',
                                answer: [{ valueBoolean: true }],
                            },
                        ],
                    },
                    { linkId: '4' },
                ],
            });

            await pool`update sim_m_nakes set user_id = null
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
            await json(
                await admin.put(reviewPath, {
                    ...reviewPayload,
                    version: thirdReview.data.version,
                }),
                200,
            );
            await expect(send()).rejects.toMatchObject({
                code: 'review_reviewer_required',
                field: 'QuestionnaireResponse.author',
            });
        } finally {
            connection.release();
        }
    }, 30_000);

    test('standalone Medication is reused across visits in the same facility and guards uncertain creates', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'Klinik Uji Medication FHIR',
        );
        const { tenantId, legalEntityId } = clinic;
        await entitle(pool, tenantId, 'pharmacy');
        await recordInstallation(pool, tenantId, 'pharmacy');
        const operator = await createMember(pool, tenantId, pharmacyDuties);
        await grantAllOrganizations(pool, tenantId, operator.membershipId);
        const admin = browser();
        await admin.login(operator.email, operator.password);

        const connection = await pool.reserve();
        const db = new Database(connection, undefined, Bun.randomUUIDv7());
        try {
            await pool`update sim_m_nakes set user_id = ${operator.userId}
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
            const unitSystem =
                'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm';
            await pool`update gd_m_satuan set kode_satusehat = 'TAB', sistem_kode_satusehat = ${unitSystem}
                where tenant_id = ${tenantId} and id = ${clinic.unitTab}`;
            const item = (
                await json<{ data: { id: string } }>(
                    await clinic.admin.post(healthcare + '/drugs', {
                        code: 'OBAT-REUSE',
                        name: 'Obat Reuse',
                        base_unit_id: clinic.unitTab,
                        dosage_form_id: null,
                        is_prescribable: true,
                    }),
                    201,
                )
            ).data;
            await pool`update gd_m_barang set kode_kfa = '93001019'
                where tenant_id = ${tenantId} and id = ${item.id}`;

            const metadata = await json<{
                usage_instructions: { id: string }[];
            }>(
                await clinic.admin.get(
                    healthcare + '/examination/medical-record/metadata',
                ),
                200,
            );
            const createVisitWithPrescription = async () => {
                const { visitId, destinationId } = await clinic.visit();
                await json(await clinic.start(destinationId), 200);
                await json(await clinic.examineBy(destinationId), 200);
                await json(
                    await clinic.save(destinationId, {
                        prescriptions: [
                            {
                                id: null,
                                notes: null,
                                lines: [
                                    {
                                        drug_id: item.id,
                                        compound: null,
                                        quantity: 2,
                                        signa: '2x1',
                                        usage_instruction_id:
                                            metadata.usage_instructions[0]?.id,
                                        ...clinic.dosage,
                                        notes: null,
                                    },
                                ],
                            },
                        ],
                    }),
                    200,
                );
                const record = await clinic.show(destinationId);
                await json(
                    await clinic.admin.post(
                        healthcare +
                            '/examination/destinations/' +
                            destinationId +
                            '/prescriptions/send',
                        {
                            version: record.data.version,
                            prescriptions: record.data.prescriptions,
                            doctor_id: clinic.doctor,
                        },
                    ),
                    200,
                );
                const visit = await readSatusehatVisit(
                    db,
                    { tenantId, legalEntityId },
                    visitId,
                );
                if (!visit) throw new Error('Visit not found');
                return visit;
            };

            const organizationId = 'org-test';
            const visit1 = await createVisitWithPrescription();
            const visit2 = await createVisitWithPrescription();
            await pool`insert into satusehat_connections
                (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
                values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${organizationId}, 'simulated', 'simulated')`;
            for (const visit of [visit1, visit2]) {
                await pool`insert into satusehat_encounters
                    (tenant_id, legal_entity_id, facility_id, visit_id, registration_number, correlation_id)
                    values (${tenantId}, ${legalEntityId}, ${legalEntityId}, ${visit.id}, ${visit.number}, ${Bun.randomUUIDv7()})`;
            }

            const posts: Record<string, unknown>[] = [];
            let failMedicationOnce = true;
            const fetchFixture: typeof fetch = Object.assign(
                async (
                    input: Parameters<typeof fetch>[0],
                    init?: Parameters<typeof fetch>[1],
                ) => {
                    const url = new URL(
                        input instanceof Request ? input.url : input,
                    );
                    if (url.pathname.endsWith('/accesstoken'))
                        return Response.json({
                            access_token: 'simulated',
                            expires_in: 60,
                        });
                    if (typeof init?.body !== 'string')
                        throw new Error('Payload FHIR harus JSON.');
                    const body = JSON.parse(init.body) as Record<
                        string,
                        unknown
                    >;
                    posts.push(body);
                    if (
                        body.resourceType === 'Medication' &&
                        failMedicationOnce
                    ) {
                        failMedicationOnce = false;
                        throw new Error('Koneksi putus saat buat Medication.');
                    }
                    return Response.json(
                        { ...body, id: `mock-${body.resourceType}` },
                        { status: 201 },
                    );
                },
                { preconnect: fetch.preconnect },
            );

            const sendVisit = (visit: typeof visit1) =>
                publishSatusehatPharmacy(
                    {
                        db,
                        scope: { tenantId, legalEntityId },
                        visit,
                        organizationId,
                        patientIhs: 'patient-test',
                        encounterId: 'encounter-' + visit.id,
                        client: new SatusehatClient(
                            'simulated',
                            'simulated',
                            fetchFixture,
                        ),
                        practitioner: async () => 'practitioner-test',
                    },
                    readSatusehatPrescriptions,
                    readSatusehatDispenses,
                );

            await expect(sendVisit(visit1)).rejects.toMatchObject({
                uncertain: true,
            });
            await expect(sendVisit(visit1)).rejects.toMatchObject({
                code: 'medication_reconciliation_required',
                uncertain: false,
            });
            expect(posts).toHaveLength(1);

            await pool`delete from satusehat_medications
                where tenant_id = ${tenantId} and legal_entity_id = ${legalEntityId}`;
            await sendVisit(visit1);
            await sendVisit(visit2);
            expect(posts.map((p) => p.resourceType)).toEqual([
                'Medication',
                'Medication',
                'MedicationRequest',
                'MedicationRequest',
            ]);
            expect(posts[3]).toMatchObject({
                resourceType: 'MedicationRequest',
                medicationReference: {
                    reference: 'Medication/mock-Medication',
                },
            });
        } finally {
            connection.release();
        }
    }, 30_000);
});
