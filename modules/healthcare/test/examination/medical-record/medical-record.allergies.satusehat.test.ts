import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { SatusehatClient } from '../../../../../src/foundation/satusehat/satusehat.client.ts';
import { publishSatusehatAllergies } from '../../../../../src/foundation/satusehat/satusehat.allergy.ts';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import { readSatusehatAllergies } from '../../../src/examination/medical-record/medical-record.allergies.satusehat.ts';
import { readSatusehatVisit } from '../../../src/registration/visit/visit.satusehat.ts';
import { api, createClinic, json } from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)('SATUSEHAT alergi pasien', () => {
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    test('mengirim alergi dari kunjungan asal dan memakai ID yang sama saat status dikoreksi di kunjungan lain', async () => {
        const clinic = await createClinic(pool, browser, 'Klinik Alergi Uji');
        const { admin, tenantId, legalEntityId, unit } = clinic;
        const shell = await json<{ auth: { user: { id: string } } }>(
            await admin.get('/api/v1/shell'),
            200,
        );
        await pool`update sim_m_nakes set user_id = ${shell.auth.user.id}
            where tenant_id = ${tenantId} and id = ${clinic.doctor}`;
        const drug = await json<{ data: { id: string } }>(
            await admin.post(api + '/drugs', {
                code: 'OBAT-ALERGI-UJI',
                name: 'Obat Uji',
                base_unit_id: clinic.unitTab,
                dosage_form_id: null,
                is_prescribable: true,
            }),
            201,
        );
        await pool`update gd_m_barang set kode_kfa = '93000001'
            where tenant_id = ${tenantId} and id = ${drug.data.id}`;
        const [food] = await pool<{ id: string }[]>`select id from sim_m_alergi
            where tenant_id = ${tenantId} and jenis = 'makanan' and kode = '01'`;
        if (!food) throw new Error('Daftar alergi makanan uji tidak tersedia.');
        await pool`insert into satusehat_connections (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
            values (${tenantId}, ${legalEntityId}, ${unit}, 'org-allergy-fixture', 'client-uji', 'fixture')`;

        const first = await clinic.visit();
        await json(await clinic.start(first.destinationId), 200);
        const saved = await json<{
            data: {
                allergy: {
                    items: {
                        id: string;
                        version: number;
                        drug_id: string | null;
                    }[];
                };
            };
        }>(
            await clinic.save(first.destinationId, {
                allergy: {
                    none: false,
                    items: [
                        {
                            category: 'obat',
                            drug_id: drug.data.id,
                            status: 'aktif',
                            reaction: 'Gatal',
                        },
                        {
                            category: 'makanan',
                            allergen_id: food.id,
                            status: 'aktif',
                        },
                    ],
                },
            }),
            200,
        );
        const allergy = saved.data.allergy.items.find(
            (row) => row.drug_id === drug.data.id,
        );
        if (!allergy) throw new Error('Alergi uji tidak tersimpan.');
        const [before] = await pool`select revision from satusehat_encounters
            where tenant_id = ${tenantId} and visit_id = ${first.visitId}`;
        const writes: { method: string; path: string; payload: object }[] = [];
        const bodySchema = z.record(z.string(), z.unknown());
        const transport = Object.assign(
            async (input: RequestInfo | URL, request?: RequestInit) => {
                const url = new URL(
                    input instanceof Request ? input.url : input,
                );
                if (url.pathname.endsWith('/accesstoken'))
                    return Response.json({
                        access_token: 'fixture',
                        expires_in: 900,
                    });
                const payload = bodySchema.parse(
                    JSON.parse(String(request?.body)),
                );
                writes.push({
                    method: request?.method ?? '',
                    path: url.pathname,
                    payload,
                });
                return Response.json({
                    ...payload,
                    id: 'allergy-remote-fixture',
                });
            },
            { preconnect: fetch.preconnect },
        );
        const connection = await pool.reserve();
        try {
            const db = new Database(connection, undefined, 'fixture-allergy');
            const scope = { tenantId, legalEntityId, facilityId: unit };
            const visit = await readSatusehatVisit(db, scope, first.visitId);
            if (!visit) throw new Error('Kunjungan uji tidak tersimpan.');
            const context = {
                db,
                scope,
                visit,
                organizationId: 'org-allergy-fixture',
                encounterId: 'encounter-asal',
                patientIhs: 'patient-uji',
                client: new SatusehatClient('client-uji', 'fixture', transport),
                practitioner: async (id: string) => {
                    expect(id).toBe(clinic.doctor);
                    return 'practitioner-uji';
                },
            };
            const publish = () =>
                publishSatusehatAllergies(context, readSatusehatAllergies);
            expect(await publish()).toEqual(['allergy-remote-fixture']);
            expect(writes).toMatchObject([
                {
                    method: 'POST',
                    path: '/fhir-r4/v1/AllergyIntolerance',
                    payload: {
                        identifier: [
                            {
                                system: 'http://sys-ids.kemkes.go.id/allergy/org-allergy-fixture',
                                value: allergy.id,
                            },
                        ],
                        clinicalStatus: { coding: [{ code: 'active' }] },
                        code: {
                            coding: [
                                {
                                    system: 'http://sys-ids.kemkes.go.id/kfa',
                                    code: '93000001',
                                },
                            ],
                        },
                        patient: { reference: 'Patient/patient-uji' },
                        encounter: { reference: 'Encounter/encounter-asal' },
                        recorder: {
                            reference: 'Practitioner/practitioner-uji',
                        },
                        recordedDate: expect.any(String),
                        note: [{ text: 'Gatal' }],
                    },
                },
            ]);
            expect(writes[0]?.payload).not.toHaveProperty('reaction');
            expect(await publish()).toEqual(['allergy-remote-fixture']);
            expect(writes).toHaveLength(1);

            const second = await clinic.visit();
            await json(await clinic.start(second.destinationId), 200);
            await json(
                await clinic.save(second.destinationId, {
                    allergy: {
                        none: false,
                        items: [
                            {
                                ...allergy,
                                status: 'tidak_aktif',
                                reaction: 'Gatal',
                            },
                        ],
                    },
                }),
                200,
            );
            const [after] = await pool`select revision from satusehat_encounters
                where tenant_id = ${tenantId} and visit_id = ${first.visitId}`;
            expect(before?.revision).toBeNumber();
            expect(after?.revision).toBe(before!.revision + 1);
            expect(
                await readSatusehatAllergies(db, scope, second.visitId),
            ).toEqual([]);
            expect(
                await readSatusehatAllergies(
                    db,
                    { ...scope, legalEntityId: Bun.randomUUIDv7() },
                    first.visitId,
                ),
            ).toEqual([]);
            expect(await publish()).toEqual(['allergy-remote-fixture']);
            expect(writes).toHaveLength(2);
            expect(writes[1]).toMatchObject({
                method: 'PUT',
                path: '/fhir-r4/v1/AllergyIntolerance/allergy-remote-fixture',
                payload: { clinicalStatus: { coding: [{ code: 'inactive' }] } },
            });
            await pool`insert into sim_tr_pemeriksaan_domain_snomed
                (tenant_id, pemeriksaan_id, domain, source_field, sort_order, source_span,
                 term_id, assertion, status, snomed_code, snomed_display, method)
                select tenant_id, id, 'allergy_reaction', 'allergy_reaction', 1,
                       'Gatal', 'Gatal', 'present', 'matched', '418363000', 'Itching', 'manual_clinician'
                from sim_tr_pemeriksaan where tenant_id = ${tenantId} and tujuan_id = ${first.destinationId} and deleted_at is null`;
            expect(await publish()).toEqual(['allergy-remote-fixture']);
            expect(writes[2]).toMatchObject({
                method: 'PUT',
                path: '/fhir-r4/v1/AllergyIntolerance/allergy-remote-fixture',
                payload: {
                    reaction: [
                        {
                            manifestation: [{ text: 'Itching' }],
                            description: 'Gatal',
                        },
                    ],
                },
            });
            await pool`update gd_m_barang set kode_kfa = null
                where tenant_id = ${tenantId} and id = ${drug.data.id}`;
            await expect(publish()).rejects.toMatchObject({
                code: 'allergy_mapping_required',
                field: 'AllergyIntolerance.code',
            });
            expect(writes).toHaveLength(3);
        } finally {
            connection.release();
        }
    });
});
