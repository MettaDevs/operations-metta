import { afterAll, describe, expect, test } from 'bun:test';
import { Database } from '@core/platform/database/index.ts';
import { readSatusehatImmunizations } from '../../../src/examination/immunization/immunization.satusehat.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    api,
    createClinic,
    json,
    refused,
    vitals,
} from '../../support/examination-fixture.ts';

function monthsAgo(todayIso: string, months: number): string {
    const base = new Date(`${todayIso}T00:00:00Z`);
    base.setUTCMonth(base.getUTCMonth() - months);
    return base.toISOString().slice(0, 10);
}

describe.skipIf(!process.env.DB_HOST)(
    'Immunization & KMS examination API',
    () => {
        if (!process.env.DB_HOST) return;
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('records child KMS birth profile, computes WHO Z-scores & KBM/N-T, links vaccine to drug+batch, and exposes SATUSEHAT rows', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Uji Imunisasi',
            );
            const { tenantId, legalEntityId } = clinic;

            const drug = (
                await json<{ data: { id: string } }>(
                    await clinic.admin.post(`${api}/drugs`, {
                        code: 'VAK-PENTA',
                        name: 'Pentabio 0.5 mL',
                        base_unit_id: clinic.unitTab,
                        dosage_form_id: null,
                        kfa_code: '93023101',
                        is_prescribable: false,
                    }),
                    201,
                )
            ).data;

            const batchId = Bun.randomUUIDv7();
            await pool`
            insert into gd_m_batch (id, tenant_id, legal_entity_id, barang_id, no_batch, kedaluwarsa, created_at)
            values (${batchId}, ${tenantId}, ${legalEntityId}, ${drug.id}, 'LOT-PENTA-01', '2028-12-31', now() at time zone 'utc')
        `;

            const patientTypes = await json<{ data: { id: string }[] }>(
                await clinic.admin.get(`${api}/patient-types`),
                200,
            );
            const patientTypeId = patientTypes.data[0]!.id;

            const child = (
                await json<{ data: { id: string } }>(
                    await clinic.admin.post(`${api}/patients`, {
                        name: 'Bayi Uji KMS',
                        nationality_country_code: 'AU',
                        passport_number: `B${Math.floor(Math.random() * 1e8)}`,
                        gender: 'male',
                        birth_date: monthsAgo(clinic.today, 2),
                        phone: '081200000099',
                        domicile_address: { street: 'Jl. Posyandu No. 2' },
                        payment_methods: [{ patient_type_id: patientTypeId }],
                    }),
                    201,
                )
            ).data;

            const visitReg = await json<{
                data: { id: string; destinations: { id: string }[] };
            }>(
                await clinic.admin.post(`${api}/visits`, {
                    patient_id: child.id,
                    patient_type_id: patientTypeId,
                    visit_condition: 'sehat',
                    section_id: clinic.general,
                }),
                201,
            );
            const visitId = visitReg.data.id;
            const destinationId = visitReg.data.destinations[0]!.id;

            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);
            await json(
                await clinic.save(destinationId, {
                    physical: {
                        ...vitals,
                        height: 58.4,
                        height_method: 'Telentang',
                        weight: 5.6,
                    },
                }),
                200,
            );

            const initial = await json<{
                data: {
                    age: { months: number; is_child: boolean };
                    vaccines: { id: string; code: string }[];
                    drugs: { id: string; batches: { id: string }[] }[];
                    growth: {
                        points: {
                            weight_kg: number | null;
                            kms_status: string | null;
                        }[];
                        curves: { bb_u: unknown[] } | null;
                    };
                };
            }>(
                await clinic.admin.get(
                    `${api}/examination/destinations/${destinationId}/immunizations`,
                ),
                200,
            );
            expect(initial.data.age.is_child).toBe(true);
            expect(initial.data.age.months).toBeGreaterThanOrEqual(1);
            expect(initial.data.growth.curves?.bb_u).toHaveLength(61);
            expect(
                initial.data.drugs.some(
                    (d) =>
                        d.id === drug.id &&
                        d.batches.some((b) => b.id === batchId),
                ),
            ).toBe(true);

            const penta = initial.data.vaccines.find(
                (v) => v.code === 'DPT_HB_HIB_1',
            );
            const td = initial.data.vaccines.find((v) => v.code === 'TD1');
            expect(penta).toBeDefined();
            expect(td).toBeDefined();

            const validationFail = await refused(
                await clinic.admin.put(
                    `${api}/examination/destinations/${destinationId}/immunizations`,
                    {
                        items: [
                            {
                                vaccine_id: penta!.id,
                                status: 'not-done',
                                performer_id: clinic.doctor,
                            },
                        ],
                    },
                ),
            );
            expect(validationFail['items.0.status_reason']).toBeDefined();

            const invalidDoseErrors = await refused(
                await clinic.admin.put(
                    `${api}/examination/destinations/${destinationId}/immunizations`,
                    {
                        items: [
                            {
                                vaccine_id: penta!.id,
                                status: 'completed',
                                primary_source: true,
                                occurrence_at: `${clinic.today}T09:00:00Z`,
                                dose_number: 1,
                                dose_quantity: 0.5,
                                dose_unit: 'sendok',
                                route_code: 'IM',
                                performer_id: clinic.nurse,
                            },
                        ],
                    },
                ),
            );
            expect(invalidDoseErrors['items.0.dose_unit']).toBeDefined();

            const saved = await json<{
                data: {
                    kms_profile: {
                        birth_weight_kg: number | null;
                        version: number;
                    } | null;
                    visit_kms: {
                        milestone: string | null;
                        version: number;
                    } | null;
                    items: {
                        id: string;
                        lot_number: string | null;
                        kfa_code: string | null;
                        status: string;
                    }[];
                    growth: {
                        current: {
                            month: number;
                            weight_kg: number | null;
                            kbm_grams: number | null;
                            weight_gain_grams: number | null;
                            kms_status: string | null;
                            bb_u: {
                                z_score: number | null;
                                status: string | null;
                            };
                            pb_tb_u: {
                                z_score: number | null;
                                status: string | null;
                            };
                        } | null;
                        points: { source: string }[];
                    };
                };
            }>(
                await clinic.admin.put(
                    `${api}/examination/destinations/${destinationId}/immunizations`,
                    {
                        kms_profile: {
                            birth_weight_kg: 3.3,
                            birth_length_cm: 49.9,
                            child_order: 1,
                            delivery_type: 'Normal',
                            birth_attendant: 'Bidan',
                            birth_place_type: 'Puskesmas',
                            exclusive_breastfeeding: 'ASI',
                            vit_a_6_months: false,
                        },
                        visit_kms: {
                            milestone: 'Tersenyum dan mengangkat kepala',
                            child_food: 'ASI eksklusif',
                            current_breastfeeding: 'asi_eksklusif',
                            advice: 'Lanjutkan ASI',
                        },
                        items: [
                            {
                                vaccine_id: penta!.id,
                                drug_id: drug.id,
                                batch_id: batchId,
                                status: 'completed',
                                primary_source: true,
                                occurrence_at: `${clinic.today}T09:00:00Z`,
                                dose_number: 1,
                                dose_quantity: 0.5,
                                dose_unit: 'mL',
                                route_code: 'IM',
                                site: 'Paha kiri',
                                program_reason: 'IM-Dasar',
                                performer_id: clinic.nurse,
                                has_aefi: true,
                                aefi_symptoms: 'Demam ringan',
                                aefi_at: `${clinic.today}T14:00:00Z`,
                            },
                            {
                                vaccine_id: td!.id,
                                status: 'not-done',
                                status_reason: 'PATOBJ',
                                primary_source: true,
                                occurrence_at: `${clinic.today}T09:10:00Z`,
                                performer_id: clinic.doctor,
                            },
                        ],
                    },
                ),
                200,
            );

            expect(saved.data.kms_profile?.birth_weight_kg).toBe(3.3);
            expect(saved.data.visit_kms?.milestone).toBe(
                'Tersenyum dan mengangkat kepala',
            );
            expect(saved.data.items).toHaveLength(2);
            expect(saved.data.items[0]?.lot_number).toBe('LOT-PENTA-01');
            expect(saved.data.items[0]?.kfa_code).toBe('93023101');
            expect(saved.data.growth.points[0]?.source).toBe('birth');
            expect(saved.data.growth.current?.bb_u.status).toBe(
                'Berat badan normal',
            );
            expect(saved.data.growth.current?.pb_tb_u.status).toBe('Normal');

            const conn = await pool.reserve();
            const db = new Database(conn, undefined, Bun.randomUUIDv7());
            try {
                const satusehatRows = await readSatusehatImmunizations(
                    db,
                    { tenantId, legalEntityId },
                    visitId,
                );
                expect(satusehatRows).toHaveLength(2);
                expect(satusehatRows[0]).toMatchObject({
                    kfa_code: '93023101',
                    lot_number: 'LOT-PENTA-01',
                    expiration_date: '2028-12-31',
                    dose_number: 1,
                    dose_quantity: 0.5,
                    dose_unit: 'mL',
                    route_code: 'IM',
                    program_reason: 'IM-Dasar',
                    has_aefi: true,
                    aefi_symptoms: 'Demam ringan',
                });
                expect(satusehatRows[1]?.status).toBe('not-done');
                expect(satusehatRows[1]?.status_reason).toBe('PATOBJ');
            } finally {
                conn.release();
            }
        });
    },
);
