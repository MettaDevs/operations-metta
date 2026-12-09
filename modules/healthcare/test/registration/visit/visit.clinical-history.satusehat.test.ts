import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { SatusehatClient } from '../../../../../src/foundation/satusehat/satusehat.client.ts';
import { publishSatusehatClinicalHistory } from '../../../../../src/foundation/satusehat/satusehat.clinical-history.ts';
import type { ClinicalContext } from '../../../../../src/foundation/satusehat/satusehat.outpatient.ts';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import { readSatusehatClinicalHistory } from '../../../src/registration/visit/visit.clinical-history.satusehat.ts';
import { readSatusehatVisit } from '../../../src/registration/visit/visit.satusehat.ts';
import { createClinic, json } from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)(
    'data klinis saat selesai periksa',
    () => {
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('prognosis, keadaan pulang, dan tanggal kontrol tersimpan dan dikirim sesuai catatan', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Prognosis Uji',
            );
            const scope = {
                tenantId: clinic.tenantId,
                legalEntityId: clinic.legalEntityId,
                facilityId: clinic.unit,
            };
            const organizationId = 'organizations-fixture-history';
            await pool`insert into satusehat_connections
            (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
            values (${scope.tenantId}, ${scope.legalEntityId}, ${scope.facilityId},
                ${organizationId}, 'unused-fixture', 'unused-fixture')`;

            const { visitId, destinationId } = await clinic.visit();
            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);
            const [master] = await pool<
                {
                    prognosis: string | null;
                    discharge_status: string | null;
                    discharge_condition: string | null;
                }[]
            >`select
            (select id from sim_m_prognosa where tenant_id = ${scope.tenantId} and kode = '02') as prognosis,
            (select id from sim_m_status_pulang where tenant_id = ${scope.tenantId} and perilaku = 'rawat_jalan') as discharge_status,
            (select id from sim_m_keadaan_pulang where tenant_id = ${scope.tenantId} and kode = 'Stabil') as discharge_condition`;
            if (
                !master?.prognosis ||
                !master.discharge_status ||
                !master.discharge_condition
            )
                throw new Error('Data acuan klinis tidak ditemukan.');

            const plannedDate = new Date(clinic.today + 'T00:00:00Z');
            plannedDate.setUTCDate(plannedDate.getUTCDate() + 7);
            const followUpDate = plannedDate.toISOString().slice(0, 10);
            const current = await clinic.show(destinationId);
            await json(
                await clinic.save(destinationId, {
                    prognosis_id: master.prognosis,
                    discharge: {
                        ...z
                            .record(z.string(), z.unknown())
                            .parse(current.data.discharge),
                        status_id: master.discharge_status,
                        condition_id: master.discharge_condition,
                        follow_up: true,
                        follow_up_date: followUpDate,
                    },
                }),
                200,
            );
            await json(await clinic.finish(destinationId), 200);

            const connection = await pool.reserve();
            try {
                const db = new Database(
                    connection,
                    undefined,
                    Bun.randomUUIDv7(),
                );
                const visit = await readSatusehatVisit(db, scope, visitId);
                if (!visit) throw new Error('Kunjungan uji tidak ditemukan.');
                const captured: {
                    method: string;
                    body: Record<string, unknown>;
                }[] = [];
                const transport = Object.assign(
                    async (input: RequestInfo | URL, init?: RequestInit) => {
                        const url = new URL(
                            input instanceof Request ? input.url : input,
                        );
                        if (url.pathname.endsWith('/accesstoken'))
                            return Response.json({
                                access_token: 'synthetic',
                                expires_in: 900,
                            });
                        const body = z
                            .record(z.string(), z.unknown())
                            .parse(JSON.parse(String(init?.body)));
                        captured.push({ method: init?.method ?? '', body });
                        return Response.json({
                            ...body,
                            id: String(body.resourceType) + '-fixture',
                        });
                    },
                    { preconnect: fetch.preconnect },
                );
                const context: ClinicalContext = {
                    db,
                    scope,
                    visit,
                    encounterId: 'encounter-fixture',
                    organizationId,
                    patientIhs: 'patient-fixture',
                    client: new SatusehatClient(
                        'synthetic',
                        'synthetic',
                        transport,
                    ),
                    practitioner: async (doctorId) => {
                        expect(doctorId).toBe(clinic.doctor);
                        return 'practitioner-fixture';
                    },
                };
                const publish = () =>
                    publishSatusehatClinicalHistory(
                        context,
                        readSatusehatClinicalHistory,
                    );
                expect(await publish()).toEqual([
                    {
                        section: 'prognosis',
                        reference:
                            'ClinicalImpression/ClinicalImpression-fixture',
                    },
                    {
                        section: 'discharge',
                        reference: 'Condition/Condition-fixture',
                    },
                    {
                        section: 'followUp',
                        reference: 'ServiceRequest/ServiceRequest-fixture',
                    },
                ]);
                expect(captured).toMatchObject([
                    {
                        method: 'POST',
                        body: {
                            resourceType: 'ClinicalImpression',
                            assessor: {
                                reference: 'Practitioner/practitioner-fixture',
                            },
                            prognosisCodeableConcept: [
                                { coding: [{ code: '170968001' }] },
                            ],
                        },
                    },
                    {
                        method: 'POST',
                        body: {
                            resourceType: 'Condition',
                            code: { coding: [{ code: '359746009' }] },
                        },
                    },
                    {
                        method: 'POST',
                        body: {
                            resourceType: 'ServiceRequest',
                            code: { coding: [{ code: '185389009' }] },
                            occurrenceDateTime: `${followUpDate}T00:00:00Z`,
                            requester: {
                                reference: 'Practitioner/practitioner-fixture',
                            },
                            performer: [
                                {
                                    reference:
                                        'Practitioner/practitioner-fixture',
                                },
                            ],
                        },
                    },
                ]);
                expect(await publish()).toHaveLength(3);
                expect(captured).toHaveLength(3);
                const clinical = await readSatusehatClinicalHistory(
                    db,
                    scope,
                    visitId,
                );
                plannedDate.setUTCDate(plannedDate.getUTCDate() + 1);
                const correctedDate = plannedDate.toISOString().slice(0, 10);
                expect(
                    await publishSatusehatClinicalHistory(context, async () =>
                        clinical.map((row) => ({
                            ...row,
                            follow_up_date: correctedDate,
                        })),
                    ),
                ).toContainEqual({
                    section: 'followUp',
                    reference: 'ServiceRequest/ServiceRequest-fixture',
                });
                expect(captured.at(-1)).toMatchObject({
                    method: 'PUT',
                    body: {
                        id: 'ServiceRequest-fixture',
                        occurrenceDateTime: `${correctedDate}T00:00:00Z`,
                    },
                });
                expect(captured).toHaveLength(4);
                expect(
                    await readSatusehatClinicalHistory(
                        db,
                        { ...scope, legalEntityId: Bun.randomUUIDv7() },
                        visitId,
                    ),
                ).toEqual([]);
            } finally {
                connection.release();
            }
        });

        test('riwayat penyakit pribadi dan rujukan eksternal dikirim sesuai catatan klinis', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Riwayat dan Rujuk Eksternal',
            );
            const scope = {
                tenantId: clinic.tenantId,
                legalEntityId: clinic.legalEntityId,
                facilityId: clinic.unit,
            };
            const organizationId = 'organizations-fixture-referral';
            await pool`insert into satusehat_connections
            (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
            values (${scope.tenantId}, ${scope.legalEntityId}, ${scope.facilityId},
                ${organizationId}, 'unused-fixture', 'unused-fixture')`;

            const { visitId, destinationId } = await clinic.visit();
            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);

            const [referralStatus] = await pool<{ id: string }[]>`
                select id from sim_m_status_pulang
                where tenant_id = ${scope.tenantId} and perilaku = 'rujuk_eksternal'`;
            if (!referralStatus)
                throw new Error('Status rujuk eksternal tidak ditemukan.');

            const current = await clinic.show(destinationId);
            await json(
                await clinic.save(destinationId, {
                    history: {
                        none: false,
                        past: 'Diabetes melitus, hipertensi disangkal',
                        present: 'Batuk berdahak sejak 3 hari',
                        family: '',
                    },
                    discharge: {
                        ...z
                            .record(z.string(), z.unknown())
                            .parse(current.data.discharge),
                        status_id: referralStatus.id,
                        referral_destination: 'RSUD Bali Mandara',
                        referral_specialty: 'Poli Paru',
                        referral_reason: 'Evaluasi lanjutan tuberkulosis',
                    },
                }),
                200,
            );
            await pool`
                insert into sim_tr_pemeriksaan_domain_snomed
                (tenant_id, pemeriksaan_id, domain, source_field, sort_order, source_span,
                 term_id, assertion, status, snomed_code, snomed_display, method)
                select e.tenant_id, e.id, 'personal_history', v.source_field, v.sort_order,
                       v.source_span, v.term_id, v.assertion, 'matched', v.snomed_code,
                       v.snomed_display, v.method
                from sim_tr_pemeriksaan e
                cross join (values
                    ('history_past', 1, 'Diabetes melitus', 'Diabetes melitus', 'present', '73211009', 'Diabetes mellitus', 'manual_clinician'),
                    ('history_past', 2, 'hipertensi disangkal', 'Hipertensi', 'absent', '38341003', 'Hypertensive disorder', 'exact_term_gate'),
                    ('history_present', 3, 'Batuk berdahak', 'Batuk berdahak', 'present', '28743005', 'Productive cough', 'exact_term_gate')
                ) as v(source_field, sort_order, source_span, term_id, assertion, snomed_code, snomed_display, method)
                where e.tenant_id = ${scope.tenantId} and e.tujuan_id = ${destinationId} and e.deleted_at is null`;
            await json(await clinic.finish(destinationId), 200);

            const connection = await pool.reserve();
            try {
                const db = new Database(
                    connection,
                    undefined,
                    Bun.randomUUIDv7(),
                );
                const visit = await readSatusehatVisit(db, scope, visitId);
                if (!visit) throw new Error('Kunjungan uji tidak ditemukan.');
                const captured: Record<string, unknown>[] = [];
                let seq = 0;
                const transport = Object.assign(
                    async (input: RequestInfo | URL, init?: RequestInit) => {
                        const url = new URL(
                            input instanceof Request ? input.url : input,
                        );
                        if (url.pathname.endsWith('/accesstoken'))
                            return Response.json({
                                access_token: 'synthetic',
                                expires_in: 900,
                            });
                        const body = z
                            .record(z.string(), z.unknown())
                            .parse(JSON.parse(String(init?.body)));
                        captured.push(body);
                        return Response.json({
                            ...body,
                            id: `${String(body.resourceType)}-${++seq}`,
                        });
                    },
                    { preconnect: fetch.preconnect },
                );
                const context: ClinicalContext = {
                    db,
                    scope,
                    visit,
                    encounterId: 'encounter-referral',
                    organizationId,
                    patientIhs: 'patient-referral',
                    client: new SatusehatClient(
                        'synthetic',
                        'synthetic',
                        transport,
                    ),
                    practitioner: async () => 'practitioner-referral',
                };
                const refs = await publishSatusehatClinicalHistory(
                    context,
                    readSatusehatClinicalHistory,
                );
                expect(refs).toEqual([
                    {
                        section: 'pastIllness',
                        reference: 'Condition/Condition-1',
                    },
                    {
                        section: 'presentIllness',
                        reference: 'Condition/Condition-2',
                    },
                    {
                        section: 'followUp',
                        reference: 'ServiceRequest/ServiceRequest-3',
                    },
                ]);
                expect(captured).toMatchObject([
                    {
                        resourceType: 'Condition',
                        clinicalStatus: { coding: [{ code: 'inactive' }] },
                        category: [{ coding: [{ code: 'problem-list-item' }] }],
                        code: {
                            coding: [{ code: '73211009' }],
                            text: 'Diabetes melitus',
                        },
                    },
                    {
                        resourceType: 'Condition',
                        clinicalStatus: { coding: [{ code: 'active' }] },
                        code: {
                            coding: [{ code: '28743005' }],
                            text: 'Batuk berdahak',
                        },
                    },
                    {
                        resourceType: 'ServiceRequest',
                        status: 'active',
                        intent: 'original-order',
                        category: [{ coding: [{ code: '3457005' }] }],
                        code: { coding: [{ code: '737492002' }] },
                        requester: {
                            reference: 'Practitioner/practitioner-referral',
                        },
                        performer: [
                            { display: 'RSUD Bali Mandara (Poli Paru)' },
                        ],
                        reasonCode: [
                            { text: 'Evaluasi lanjutan tuberkulosis' },
                        ],
                        patientInstruction: 'RSUD Bali Mandara (Poli Paru)',
                    },
                ]);
                await pool`
                    update sim_tr_pemeriksaan_riwayat_penyakit rp
                    set tidak_ada = true
                    from sim_tr_pemeriksaan e
                    where rp.tenant_id = e.tenant_id and rp.pemeriksaan_id = e.id
                      and e.tenant_id = ${scope.tenantId} and e.tujuan_id = ${destinationId}`;
                const afterNone = await readSatusehatClinicalHistory(
                    db,
                    scope,
                    visitId,
                );
                expect(afterNone[0]?.illnesses).toEqual([]);
            } finally {
                connection.release();
            }
        });
    },
);
