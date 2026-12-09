import { afterAll, describe, expect, test } from 'bun:test';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import { readSatusehatLab } from '../../../src/laboratory/order/lab-order.satusehat.ts';
import {
    api,
    createClinic,
    fullDuties,
    json,
    login,
} from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)(
    'order laboratorium untuk SATUSEHAT',
    () => {
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('simpan dan selesaikan hasil lab berspesimen di PostgreSQL, serta terbitkan event dalam transaksi', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Lab SATUSEHAT Uji',
            );
            const lab = await login(
                pool,
                browser,
                clinic.tenantId,
                [...fullDuties, 'healthcare.laboratory.manage'],
                { legalEntityId: clinic.legalEntityId, unitId: clinic.unit },
            );
            const [section] = await pool`select id from sim_m_section
            where tenant_id = ${clinic.tenantId} and operating_unit_id = ${clinic.unit}
              and jenis = 'laboratorium' and deleted_at is null`;
            expect(section?.id).toBeDefined();
            const service = await json<{ data: { id: string } }>(
                await lab.post(`${api}/procedures`, {
                    code: 'LABHB-UJI',
                    name: 'Hemoglobin',
                    loinc_code: '718-7',
                    section_ids: [section?.id],
                    lab_parameters: [
                        {
                            code: 'HB',
                            name: 'Hemoglobin',
                            result_type: 'numerik',
                            loinc_code: '718-7',
                            unit: 'g/dL',
                            ucum_code: 'g/dL',
                        },
                    ],
                }),
                201,
            );
            const [specimenType] =
                await pool`select id from sim_m_lab_jenis_spesimen
            where tenant_id = ${clinic.tenantId} and kode_snomed = '122555007'`;
            expect(specimenType?.id).toBeDefined();
            await pool`insert into satusehat_connections
            (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext, enabled_since)
            values (${clinic.tenantId}, ${clinic.legalEntityId}, ${clinic.unit},
                'sandbox-lab-fixture', 'client-fixture', 'unused-by-test', now() - interval '1 minute')`;
            const visit = await clinic.visit();
            const base = `${api}/laboratory/orders`;
            type LabOrder = {
                data: {
                    id: string;
                    version: number;
                    status: string;
                    results: { id: string }[];
                    specimens: { id: string }[];
                };
            };
            const order = await json<LabOrder>(
                await lab.post(base, {
                    visit_id: visit.visitId,
                    section_id: section?.id,
                    source: 'poli',
                    source_destination_id: visit.destinationId,
                    requester_practitioner_id: clinic.doctor,
                    procedure_ids: [service.data.id],
                }),
                201,
            );
            const path = base + '/' + order.data.id;
            const withSpecimen = await json<LabOrder>(
                await lab.post(path + '/specimens', {
                    specimen_type_id: specimenType?.id,
                    collector_practitioner_id: clinic.doctor,
                }),
                201,
            );
            const resultId = order.data.results[0]?.id;
            const specimenId = withSpecimen.data.specimens[0]?.id;
            expect(resultId).toBeDefined();
            expect(specimenId).toBeDefined();
            const payload = {
                results: [
                    { id: resultId, value: '13.0', specimen_id: specimenId },
                ],
                examiner_practitioner_id: clinic.doctor,
            };
            const saved = await json<LabOrder>(
                await lab.put(path + '/results', {
                    ...payload,
                    version: withSpecimen.data.version,
                }),
                200,
            );
            expect(saved.data.status).toBe('diproses');
            const completed = await json<LabOrder>(
                await lab.post(path + '/complete', {
                    ...payload,
                    version: saved.data.version,
                }),
                200,
            );
            expect(completed.data.status).toBe('selesai');

            const connection = await pool.reserve();
            try {
                const db = new Database(
                    connection,
                    undefined,
                    Bun.randomUUIDv7(),
                );
                const scope = {
                    tenantId: clinic.tenantId,
                    legalEntityId: clinic.legalEntityId,
                };
                const orders = await readSatusehatLab(db, scope, visit.visitId);
                expect(orders).toMatchObject([
                    {
                        status: 'selesai',
                        requester_id: clinic.doctor,
                        items: [
                            {
                                code: '718-7',
                                results: [
                                    {
                                        id: resultId,
                                        numeric_value: 13,
                                        ucum: 'g/dL',
                                        specimen_id: specimenId,
                                    },
                                ],
                            },
                        ],
                        specimens: [{ id: specimenId, code: '122555007' }],
                    },
                ]);
                expect(
                    await readSatusehatLab(
                        db,
                        { ...scope, legalEntityId: Bun.randomUUIDv7() },
                        visit.visitId,
                    ),
                ).toEqual([]);
            } finally {
                connection.release();
            }

            const events =
                await pool`select org_unit_id, payload from outbox_events
            where tenant_id = ${clinic.tenantId} and legal_entity_id = ${clinic.legalEntityId}
              and type = 'healthcare.lab.changed.v1' order by id`;
            const [job] =
                await pool`select revision, facility_id, state from satusehat_encounters
            where tenant_id = ${clinic.tenantId} and legal_entity_id = ${clinic.legalEntityId} and visit_id = ${visit.visitId}`;
            await pool`update satusehat_connections set enabled_since = null
                where tenant_id = ${clinic.tenantId} and legal_entity_id = ${clinic.legalEntityId} and facility_id = ${clinic.unit}`;
            expect(job).toMatchObject({
                revision: 5,
                facility_id: clinic.unit,
                state: 'queued',
            });
            expect(events).toHaveLength(4);
            for (const event of events)
                expect(event).toEqual({
                    org_unit_id: clinic.unit,
                    payload: { visit_id: visit.visitId },
                });
        });
    },
);
