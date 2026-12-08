import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import PizZip from 'pizzip';
import {
    Database,
    type JsonObject,
} from '../../../../../src/platform/database/index.ts';
import { publishEvent } from '../../../../../src/platform/events/index.ts';
import {
    HttpFailure,
    type Context,
} from '../../../../../src/platform/http/index.ts';
import { Session } from '../../../../../src/platform/identity/index.ts';
import { RealtimeHub } from '../../../../../src/platform/realtime/index.ts';
import {
    reportCatalog,
    reportingRoutes,
} from '../../../../../src/platform/reporting/index.ts';
import { createUrlTokenCodec } from '../../../../../src/platform/url-token/index.ts';
import {
    eventContract,
    outboxEnvelopes,
} from '../../../../../test/support/event-contracts.ts';
import {
    operationsTestApp,
    type Browser,
} from '../../../../../test/support/operations-app.ts';
import { cpptHistoryReport } from '../../../src/examination/cppt/cppt-history.report.ts';
import { cpptEntryReport } from '../../../src/examination/cppt/cppt.report.ts';
import {
    api,
    createClinic,
    json,
    login,
    type Clinic,
} from '../../support/examination-fixture.ts';

type Reference = { id: string; code: string };
type HistoryRow = {
    id: string;
    date: string;
    section_name: string;
    examination_number: string;
    doctor_name: string | null;
    diagnoses: string | null;
};

// CPPT halaman pemeriksaan: S/O/A/P disusun dari rekam medis terstruktur seperti collection_history_cppt sistem lama,
// dan Riwayat kunjungan pasien dengan batas yang sama dengan Riwayat diagnosa. Butuh PostgreSQL yang sudah dimigrasi;
// dilewati bila DB_HOST kosong.
describe.skipIf(!process.env.DB_HOST)('examination CPPT', () => {
    if (!process.env.DB_HOST) return;
    const { config, pool, browser, close } = operationsTestApp();
    afterAll(close);

    let clinic: Clinic;
    let current: string;
    let earlier: string;
    let elsewhere: string;

    const cppt = (id: string, as = clinic.admin) =>
        as.get(`${api}/examination/destinations/${id}/cppt`);
    const history = (id: string, as = clinic.admin) =>
        as.get(
            `${api}/examination/destinations/${id}/visit-history?per_page=100`,
        );

    beforeAll(async () => {
        clinic = await createClinic(pool, browser, 'Klinik Uji CPPT');
        const created = async (path: string, body: Record<string, unknown>) =>
            (
                await json<{ data: { id: string } }>(
                    await clinic.admin.post(path, body),
                    201,
                )
            ).data.id;
        const icd = await created(`${api}/icd10`, {
            code: 'J06.9',
            name: 'Infeksi saluran napas atas akut',
        });
        const procedure = await created(`${api}/procedures`, {
            code: 'T01',
            name: 'Nebulisasi',
        });
        const drug = await created(`${api}/drugs`, {
            code: 'PCT500',
            name: 'Parasetamol 500 mg',
            base_unit_id: clinic.unitTab,
            dosage_form_id: null,
            is_prescribable: true,
        });
        const metadata = await json<{
            diagnosis_types: Reference[];
            diagnosis_cases: Reference[];
            usage_instructions: Reference[];
        }>(
            await clinic.admin.get(
                `${api}/examination/medical-record/metadata`,
            ),
            200,
        );

        // Kunjungan sebelumnya di unit lain, lalu kunjungan sebelumnya di unit yang sama, lalu kunjungan sekarang.
        elsewhere = (await clinic.visit(clinic.otherSection)).destinationId;
        await json(
            await clinic.start(elsewhere, clinic.admin, clinic.otherRoom),
            200,
        );
        await json(await clinic.save(elsewhere, {}), 200);
        earlier = (await clinic.visit()).destinationId;
        await json(await clinic.start(earlier), 200);
        await json(
            await clinic.save(earlier, {
                diagnoses: [
                    {
                        icd10_id: icd,
                        type_id: metadata.diagnosis_types[0]!.id,
                        case_id: metadata.diagnosis_cases[0]!.id,
                        doctor_id: clinic.doctor,
                        nurse_id: null,
                    },
                ],
            }),
            200,
        );
        await json(await clinic.examineBy(earlier), 200);
        await json(await clinic.finish(earlier), 200);

        current = (await clinic.visit()).destinationId;
        await json(await clinic.start(current), 200);
        const record = (await clinic.show(current)).data;
        const opened = (panel: string) =>
            record[panel] as Record<string, unknown>;
        await json(
            await clinic.save(current, {
                anamnesis: {
                    ...opened('anamnesis'),
                    doctor_id: clinic.doctor,
                    nurse_id: clinic.nurse,
                    chief_complaint: 'Demam tiga hari',
                    additional_complaint: 'Batuk',
                },
                history: {
                    ...opened('history'),
                    none: false,
                    present: 'Demam naik turun',
                    past: 'Asma',
                    family: null,
                },
                pain: { ...opened('pain'), has_pain: true, scale: 4 },
                fall_risk: { unsteady_gait: true, uses_support: false },
                other: {
                    ...opened('other'),
                    drug_therapy: 'Antipiretik',
                    non_drug_therapy: 'Kompres hangat',
                },
                diagnoses: [
                    {
                        icd10_id: icd,
                        type_id: metadata.diagnosis_types[0]!.id,
                        case_id: metadata.diagnosis_cases[1]!.id,
                        doctor_id: clinic.doctor,
                        nurse_id: clinic.nurse,
                    },
                ],
                procedures: [
                    {
                        procedure_id: procedure,
                        quantity: 2,
                        doctor_id: clinic.doctor,
                    },
                ],
                prescriptions: [
                    {
                        id: null,
                        notes: null,
                        lines: [
                            {
                                drug_id: drug,
                                compound: null,
                                quantity: 10,
                                signa: '3x1',
                                usage_instruction_id:
                                    metadata.usage_instructions[1]!.id,
                                ...clinic.dosage,
                                notes: null,
                            },
                        ],
                    },
                ],
            }),
            200,
        );
    }, 180_000);

    test('S/O/A/P are assembled from the structured record', async () => {
        const { data } = await json<{ data: Record<string, unknown> }>(
            await cppt(current),
            200,
        );
        expect(data).toMatchObject({
            destination_id: current,
            section_name: 'Poli Umum',
            date: clinic.today,
            status: 'diperiksa',
            doctor_name: 'Dokter Umum',
            nurse_name: 'Perawat Jaga',
            subjective: {
                chief_complaint: 'Demam tiga hari',
                additional_complaint: 'Batuk',
                history_none: false,
                present_history: 'Demam naik turun',
                past_history: 'Asma',
                family_history: null,
            },
            objective: {
                consciousness: 'COMPOS MENTIS',
                systolic: 120,
                diastolic: 80,
                height: 158,
                weight: 52,
                waist_circumference: 71,
                pulse_rate: 88,
                respiratory_rate: 20,
                pain_scale: 4,
                unsteady_gait: true,
                uses_support: false,
                dental: null,
            },
            assessment: [
                {
                    icd10_code: 'J06.9',
                    icd10_name: 'Infeksi saluran napas atas akut',
                    type_name: 'Primer',
                    case_name: 'Lama',
                },
            ],
            plan: {
                drug_therapy: 'Antipiretik',
                non_drug_therapy: 'Kompres hangat',
                procedures: [{ name: 'Nebulisasi', quantity: 2 }],
                prescriptions: [
                    {
                        number: null,
                        status: 'draf',
                        handed_over: false,
                        lines: [
                            {
                                compound: null,
                                drug_name: 'Parasetamol 500 mg',
                                quantity: '10 TAB',
                                signa: '3x1',
                                usage_instruction: 'Setelah Makan',
                            },
                        ],
                    },
                ],
            },
        });
    });

    test('a visit that has not been examined has an empty CPPT', async () => {
        const { destinationId } = await clinic.visit(clinic.lab);
        const { data } = await json<{
            data: {
                subjective: { chief_complaint: string | null };
                assessment: unknown[];
                plan: { prescriptions: unknown[] };
            };
        }>(await cppt(destinationId), 200);
        expect(data.subjective.chief_complaint).toBeNull();
        expect(data.assessment).toEqual([]);
        expect(data.plan.prescriptions).toEqual([]);
    });

    test('Riwayat kunjungan lists the other examinations the user may see, newest first', async () => {
        const all = await json<{ data: HistoryRow[] }>(
            await history(current),
            200,
        );
        expect(all.data.map((row) => row.id).sort()).toEqual(
            [earlier, elsewhere].sort(),
        );
        expect(all.data.find((row) => row.id === earlier)).toMatchObject({
            section_name: 'Poli Umum',
            date: clinic.today,
            diagnoses: 'J06.9',
        });

        const onlyMain = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.examination.inquire'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.unit },
        );
        const seen = await json<{ data: HistoryRow[] }>(
            await history(current, onlyMain),
            200,
        );
        expect(seen.data.map((row) => row.id)).toEqual([earlier]);
        expect((await cppt(elsewhere, onlyMain)).status).toBe(404);
        expect((await cppt(earlier, onlyMain)).status).toBe(200);
    });

    test('another tenant and a user without examination access cannot read it', async () => {
        const other = await createClinic(pool, browser, 'Klinik Uji CPPT Lain');
        expect((await cppt(current, other.admin)).status).toBe(404);
        expect((await history(current, other.admin)).status).toBe(404);
        const outsider = await login(pool, browser, clinic.tenantId, []);
        expect((await cppt(current, outsider)).status).toBe(403);
        expect((await history(current, outsider)).status).toBe(403);
    });

    test('P writes the prescription until the pharmacy hands it over, then what the patient kept, in the written unit when it comes out whole, naming the substitute', async () => {
        const stockKeeper = await login(pool, browser, clinic.tenantId, [
            'core.inventory-item.manage',
        ]);
        const strip = (
            await json<{ data: { id: string } }>(
                await clinic.admin.post('/api/v1/inventory/units-of-measure', {
                    code: 'STRIP',
                    name: 'Strip',
                }),
                201,
            )
        ).data.id;
        const drug = async (code: string) =>
            (
                await json<{
                    data: {
                        id: string;
                        code: string;
                        name: string;
                        version: number;
                    };
                }>(
                    await clinic.admin.post(`${api}/drugs`, {
                        code,
                        name: `Obat ${code}`,
                        base_unit_id: clinic.unitTab,
                        dosage_form_id: null,
                        is_prescribable: true,
                    }),
                    201,
                )
            ).data;
        const antacid = await drug('ANT');
        await json(
            await stockKeeper.post('/api/v1/inventory/item-units', {
                item_id: antacid.id,
                unit_id: strip,
                quantity_per_unit: 10,
            }),
            201,
        );
        await json(
            await stockKeeper.patch(`/api/v1/inventory/items/${antacid.id}`, {
                code: antacid.code,
                name: antacid.name,
                base_unit_id: clinic.unitTab,
                category_id: null,
                version: antacid.version,
                sales_unit_id: strip,
            }),
            200,
        );
        const kept = await drug('SIMPAN');
        const back = await drug('KEMBALI');
        const generic = await drug('GENERIK');
        const { destinationId } = await clinic.visit();
        await json(await clinic.start(destinationId), 200);
        const line = (drugId: string, quantity: number) => ({
            drug_id: drugId,
            compound: null,
            quantity,
            signa: '3x1',
            usage_instruction_id: null,
            ...clinic.dosage,
            notes: null,
        });
        await json(
            await clinic.save(destinationId, {
                prescriptions: [
                    {
                        id: null,
                        notes: null,
                        lines: [
                            line(antacid.id, 2),
                            line(kept.id, 10),
                            line(back.id, 5),
                        ],
                    },
                ],
            }),
            200,
        );
        type Plan = {
            status: string;
            handed_over: boolean;
            lines: {
                drug_name: string | null;
                substitute_name: string | null;
                quantity: string | null;
            }[];
        }[];
        const plan = async () =>
            (
                await json<{ data: { plan: { prescriptions: Plan } } }>(
                    await cppt(destinationId),
                    200,
                )
            ).data.plan.prescriptions;
        const eResep = async () =>
            (
                (await clinic.show(destinationId)).data.prescriptions as {
                    lines: {
                        dispensed_quantity: string | null;
                        returned_quantity: string | null;
                    }[];
                }[]
            )[0]?.lines.map((row) => [
                row.dispensed_quantity,
                row.returned_quantity,
            ]);
        const written = [
            {
                drug_name: 'Obat ANT',
                substitute_name: null,
                quantity: '2 STRIP',
            },
            {
                drug_name: 'Obat SIMPAN',
                substitute_name: null,
                quantity: '10 TAB',
            },
            {
                drug_name: 'Obat KEMBALI',
                substitute_name: null,
                quantity: '5 TAB',
            },
        ];
        const handedOver = [
            written[0],
            { ...written[1], substitute_name: 'Obat GENERIK' },
            written[2],
        ];
        expect(await plan()).toMatchObject([
            { status: 'draf', handed_over: false, lines: written },
        ]);
        const record = await clinic.show(destinationId);
        await json(
            await clinic.admin.post(
                `${api}/examination/destinations/${destinationId}/prescriptions/send`,
                {
                    version: record.data.version,
                    prescriptions: record.data.prescriptions,
                },
            ),
            200,
        );
        expect(await plan()).toMatchObject([
            { status: 'dikirim', handed_over: false, lines: written },
        ]);

        const [sent] = await pool.unsafe<{ id: string; number: string }[]>(
            `select r.id, r.nomor as number from sim_tr_resep r
             join sim_tr_pemeriksaan p on p.id = r.pemeriksaan_id
             where p.tujuan_id = $1 and r.deleted_at is null`,
            [destinationId],
        );
        const lineIds = (
            await pool.unsafe<{ id: string }[]>(
                'select id from sim_tr_resep_detail where resep_id = $1 and deleted_at is null order by urutan',
                [sent?.id ?? ''],
            )
        ).map((row) => row.id);
        const tablet = { id: clinic.unitTab, code: 'TAB', name: 'Tablet' };
        const inStrips = { id: strip, code: 'STRIP', name: 'Strip' };
        const publish = async (
            type:
                | 'pharmacy.prescription.dispensed.v1'
                | 'pharmacy.return.posted.v1',
            data: JsonObject,
        ) => {
            const connection = await pool.reserve();
            try {
                const db = new Database(
                    connection,
                    undefined,
                    Bun.randomUUIDv7(),
                );
                const envelope = await db.transaction(() =>
                    publishEvent(db, {
                        type,
                        tenantId: clinic.tenantId,
                        legalEntityId: clinic.legalEntityId,
                        orgUnitId: clinic.unit,
                        data,
                    }),
                );
                (await eventContract(type)).parse(envelope);
            } finally {
                connection.release();
            }
        };
        const header = {
            dispensing_id: Bun.randomUUIDv7(),
            dispensing_number: 'U1-FAR-00000009',
            prescription_id: sent?.id ?? '',
            prescription_number: sent?.number ?? '',
            location: {
                id: Bun.randomUUIDv7(),
                code: 'FARMASI',
                name: 'Farmasi',
            },
        };
        const item = (drugId: string, name = 'Obat') => ({
            id: drugId,
            code: 'X',
            name,
        });
        await publish('pharmacy.prescription.dispensed.v1', {
            ...header,
            dispensed_at: '2026-11-13T05:00:00Z',
            pharmacist: null,
            assistant: null,
            lines: [
                [antacid.id, inStrips, '2', '10', '20'] as const,
                [kept.id, tablet, '10', '1', '10'] as const,
                [back.id, tablet, '5', '1', '5'] as const,
            ].map(([drugId, unit, quantity, isi, base], index) => ({
                prescription_line_id: lineIds[index] ?? '',
                item:
                    drugId === kept.id
                        ? item(generic.id, generic.name)
                        : item(drugId),
                unit,
                quantity_per_unit: isi,
                base_unit: tablet,
                base_quantity: base,
                prescribed_unit: unit,
                prescribed_quantity: quantity,
                quantity,
                reason: null,
                batches: [],
                substitution:
                    drugId === kept.id
                        ? {
                              prescribed_item: item(kept.id),
                              consent: 'pasien',
                              reason: 'Stok obat resep habis',
                              substituted_at: '2026-11-13T04:50:00Z',
                              substituted_by: {
                                  id: Bun.randomUUIDv7(),
                                  name: 'Apoteker Uji',
                              },
                          }
                        : null,
            })),
        });
        expect(await plan()).toMatchObject([
            { status: 'dikirim', handed_over: true, lines: handedOver },
        ]);
        expect(await eResep()).toEqual([
            ['2 STRIP', null],
            ['10 TAB', null],
            ['5 TAB', null],
        ]);

        await publish('pharmacy.return.posted.v1', {
            ...header,
            return_id: Bun.randomUUIDv7(),
            return_number: 'U1-RTF-00000001',
            return_date: '2026-11-13',
            reason: 'Pasien sembuh',
            posted_at: '2026-11-13T06:00:00Z',
            lines: [
                { at: 0, drugId: antacid.id },
                { at: 2, drugId: back.id },
            ].map(({ at, drugId }) => ({
                prescription_line_id: lineIds[at] ?? '',
                item: item(drugId),
                unit: tablet,
                quantity: '5',
                base_unit: tablet,
                base_quantity: '5',
                returned_base_quantity: '5',
                batches: [
                    { batch_number: null, expiry_date: null, quantity: '5' },
                ],
            })),
        });
        expect(await plan()).toMatchObject([
            {
                status: 'dikirim',
                handed_over: true,
                lines: [
                    {
                        drug_name: 'Obat ANT',
                        substitute_name: null,
                        quantity: '15 TAB',
                    },
                    {
                        drug_name: 'Obat SIMPAN',
                        substitute_name: 'Obat GENERIK',
                        quantity: '10 TAB',
                    },
                ],
            },
        ]);
        expect(await eResep()).toEqual([
            ['15 TAB', '5 TAB'],
            ['10 TAB', null],
            ['0 TAB', '5 TAB'],
        ]);
    });
    test('a visit whose destinations are all finished reaches the cashier list in the shape of its contract', async () => {
        const [visit] = await pool.unsafe<{ id: string }[]>(
            'select registrasi_id as id from sim_tr_registrasi_tujuan where id = $1',
            [earlier],
        );
        const contract = await eventContract('healthcare.visit.completed.v1');
        const sent = (
            await outboxEnvelopes(
                pool,
                clinic.tenantId,
                'healthcare.visit.completed.v1',
            )
        ).filter((envelope) => envelope.data.visit_id === visit?.id);
        expect(sent).toHaveLength(1);
        expect(contract.safeParse(sent[0]).error).toBeUndefined();
        const [cashier] = await pool.unsafe<
            { status: string; pasien_nrm: string }[]
        >(
            'select status, pasien_nrm from tagihan_kasir where tenant_id = $1 and sumber_dokumen_id = $2',
            [clinic.tenantId, visit!.id],
        );
        expect(cashier?.status).toBe('selesai');
        expect(cashier?.pasien_nrm).toBe(
            (sent[0]?.data.patient as { medical_record_number: string })
                .medical_record_number,
        );
    });

    test('visit-history defaults to per_page 4 when omitted', async () => {
        const createdIds: string[] = [];
        for (let i = 0; i < 4; i++) {
            const v = await clinic.visit();
            await json(await clinic.start(v.destinationId), 200);
            await json(await clinic.save(v.destinationId, {}), 200);
            createdIds.push(v.destinationId);
        }
        const defaultHistory = await json<{
            data: HistoryRow[];
            next_cursor: string | null;
        }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${current}/visit-history`,
            ),
            200,
        );
        expect(defaultHistory.data).toHaveLength(4);
        expect(defaultHistory.next_cursor).not.toBeNull();
    });

    test('cppt/entries combines SIMPUS examinations and external RME history, supports search, pagination, rm_ token, and visibility', async () => {
        const externalId1 = Bun.randomUUIDv7();
        const externalId2 = Bun.randomUUIDv7();
        await pool.unsafe(
            `insert into sim_tr_cppt_riwayat_eksternal
             (id, tenant_id, pasien_id, sumber, referensi_eksternal, unit_nama, no_registrasi, tanggal_waktu,
              ppa_nama, dokter_nama, keluhan_utama, kesadaran, sistole, diastole, suhu, skala_nyeri,
              asesmen, terapi_obat, terapi_non_obat, created_at, updated_at)
             values
             ($1, $2, $3, 'RME LAMA', 'RME-001', 'Poli Penyakit Dalam', 'REG-LAMA-001', '2025-05-01 09:30:00',
              'Ns. RME Lama', 'dr. RME Lama', 'Nyeri ulu hati kronis', 'COMPOS MENTIS', 130, 85, 36.8, 3,
              'Gastritis kronis (K29.5)', 'Omeprazole 20 mg', 'Diet lunak', now(), now()),
             ($4, $2, $3, 'RME LAMA', 'RME-002', 'Poli Umum', 'REG-LAMA-002', '2025-02-10 08:00:00',
              'Ns. Arsip', 'dr. Arsip', 'Kontrol rutin', 'COMPOS MENTIS', 120, 80, 36.5, 0,
              'Sehat', null, 'Edukasi olahraga', now(), now())`,
            [externalId1, clinic.tenantId, clinic.patientId, externalId2],
        );

        const detail = await json<{ data: { url_token: string } }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${current}`,
            ),
            200,
        );
        const token = detail.data.url_token;

        const entriesRes = await json<{
            data: {
                id: string;
                source: string;
                source_kind: 'simpus' | 'external';
                unit_name: string;
                registration_number: string;
                examination_number: string | null;
                date_time: string;
                ppa_name: string | null;
                doctor_name: string | null;
                subjective: { chief_complaint: string | null };
                objective: {
                    consciousness: string | null;
                    systolic: number | null;
                    pain_scale: number | null;
                };
                assessment: {
                    text: string | null;
                    diagnoses: { icd10_code: string }[];
                };
                plan: {
                    drug_therapy: string | null;
                    non_drug_therapy: string | null;
                };
            }[];
            total: number;
            page: number;
            per_page: number;
            total_pages: number;
        }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${token}/cppt/entries`,
            ),
            200,
        );

        expect(entriesRes.page).toBe(1);
        expect(entriesRes.per_page).toBe(15);
        expect(
            entriesRes.data.some((row) => row.source_kind === 'simpus'),
        ).toBeTrue();
        expect(
            entriesRes.data.some(
                (row) =>
                    row.id === externalId1 &&
                    row.source === 'RME LAMA' &&
                    row.source_kind === 'external' &&
                    row.unit_name === 'Poli Penyakit Dalam' &&
                    row.subjective.chief_complaint ===
                        'Nyeri ulu hati kronis' &&
                    row.objective.systolic === 130 &&
                    row.assessment.text === 'Gastritis kronis (K29.5)' &&
                    row.plan.drug_therapy === 'Omeprazole 20 mg',
            ),
        ).toBeTrue();

        // Ordered date_time DESC: external 2025 entries should appear after current 2026+ SIMPUS entries
        const simpusIdx = entriesRes.data.findIndex(
            (row) => row.source_kind === 'simpus',
        );
        const externalIdx1 = entriesRes.data.findIndex(
            (row) => row.id === externalId1,
        );
        const externalIdx2 = entriesRes.data.findIndex(
            (row) => row.id === externalId2,
        );
        expect(simpusIdx).toBeGreaterThanOrEqual(0);
        expect(externalIdx1).toBeGreaterThan(simpusIdx);
        expect(externalIdx2).toBeGreaterThan(externalIdx1);

        // Search q filters both external and SIMPUS entries
        const filteredExternal = await json<{
            data: { id: string; source: string }[];
            total: number;
        }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${current}/cppt/entries?q=Gastritis`,
            ),
            200,
        );
        expect(filteredExternal.total).toBe(1);
        expect(filteredExternal.data[0]?.id).toBe(externalId1);

        const filteredSimpus = await json<{
            data: { destination_id: string | null; source: string }[];
            total: number;
        }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${current}/cppt/entries?q=Demam+tiga+hari`,
            ),
            200,
        );
        expect(filteredSimpus.total).toBe(1);
        expect(filteredSimpus.data[0]).toMatchObject({
            destination_id: current,
            source: 'SIMPUS',
        });

        // per_page clamped max 50 & unit visibility enforced
        const clamped = await json<{ per_page: number }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${current}/cppt/entries?per_page=99`,
            ),
            200,
        );
        expect(clamped.per_page).toBe(50);

        const onlyMain = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.examination.inquire'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.unit },
        );
        const visibleOnlyMain = await json<{
            data: { destination_id: string | null }[];
        }>(
            await onlyMain.get(
                `${api}/examination/destinations/${current}/cppt/entries?per_page=50`,
            ),
            200,
        );
        expect(
            visibleOnlyMain.data.some(
                (row) => row.destination_id === elsewhere,
            ),
        ).toBeFalse();
        expect(
            (
                await onlyMain.get(
                    `${api}/examination/destinations/rm_invalid/cppt/entries`,
                )
            ).status,
        ).toBe(404);
    });

    test('cppt-entry and cppt-history reports pass reportCatalog validation and render docx cleanly with permission and tenant checks', async () => {
        const localCatalog = reportCatalog([
            cpptEntryReport,
            cpptHistoryReport,
        ]);
        const handler = new OpenAPIHandler(reportingRoutes(localCatalog), {
            customErrorResponseBodyEncoder: (error): unknown =>
                error.data ?? { message: error.message },
        });
        const callReport = async (
            sessionBrowser: Browser,
            path: string,
        ): Promise<Response> => {
            const cookieHeader = [...sessionBrowser.cookies]
                .map(([name, value]) => `${name}=${value}`)
                .join('; ');
            const request = new Request(`http://localhost${path}`, {
                method: 'GET',
                headers: {
                    accept: 'application/json',
                    ...(cookieHeader ? { cookie: cookieHeader } : {}),
                },
            });
            const connection = await pool.reserve();
            const db = new Database(connection, undefined, Bun.randomUUIDv7());
            let released = false;
            const releaseDb = async () => {
                if (released) return;
                released = true;
                try {
                    await db.actor(null);
                } finally {
                    connection.release();
                }
            };
            try {
                const session = await Session.open(
                    db,
                    config,
                    request,
                    '127.0.0.1',
                    null,
                    null,
                );
                const context: Context = {
                    db,
                    referenceDb: db,
                    session,
                    sso: null,
                    renderer: config.renderer,
                    releaseDb,
                    urlToken: createUrlTokenCodec(config.key),
                    realtime: new RealtimeHub(pool),
                    request,
                    errorHeaders: {},
                };
                const result = await handler.handle(request, { context });
                await session.save();
                return (
                    result.response ??
                    Response.json({ message: 'Not Found' }, { status: 404 })
                );
            } catch (error) {
                if (error instanceof HttpFailure) {
                    return Response.json(error.body, {
                        status: error.status,
                        headers: error.headers,
                    });
                }
                throw error;
            } finally {
                await releaseDb();
            }
        };
        const documentText = (docx: Uint8Array): string => {
            const xml =
                new PizZip(docx).file('word/document.xml')?.asText() ?? '';
            return xml
                .replaceAll(/<\/w:p>/g, '\n')
                .replaceAll(/<[^>]+>/g, '')
                .replaceAll(/[ \t]+/g, ' ');
        };

        const entryDoc = await callReport(
            clinic.admin,
            `/api/v1/reports/healthcare.cppt-entry/records/${current}?format=docx`,
        );
        expect(entryDoc.status).toBe(200);
        const entryText = documentText(
            new Uint8Array(await entryDoc.arrayBuffer()),
        );
        expect(entryText).toContain('Demam tiga hari');
        expect(entryText).toContain('J06.9');
        expect(entryText).toContain('Nebulisasi');
        expect(entryText).not.toContain('{');

        const historyDoc = await callReport(
            clinic.admin,
            `/api/v1/reports/healthcare.cppt-history/records/${current}?format=docx`,
        );
        expect(historyDoc.status).toBe(200);
        const historyText = documentText(
            new Uint8Array(await historyDoc.arrayBuffer()),
        );
        expect(historyText).toContain('Demam tiga hari');
        expect(historyText).toContain('RME LAMA');
        expect(historyText).toContain('Nyeri ulu hati kronis');
        expect(historyText).not.toContain('{');

        // Permission & tenant isolation
        const outsider = await login(pool, browser, clinic.tenantId, []);
        expect(
            (
                await callReport(
                    outsider,
                    `/api/v1/reports/healthcare.cppt-entry/records/${current}?format=docx`,
                )
            ).status,
        ).toBe(403);
        expect(
            (
                await callReport(
                    outsider,
                    `/api/v1/reports/healthcare.cppt-history/records/${current}?format=docx`,
                )
            ).status,
        ).toBe(403);

        const other = await createClinic(
            pool,
            browser,
            'Klinik Uji Report CPPT Lain',
        );
        expect(
            (
                await callReport(
                    other.admin,
                    `/api/v1/reports/healthcare.cppt-entry/records/${current}?format=docx`,
                )
            ).status,
        ).toBe(404);
        expect(
            (
                await callReport(
                    other.admin,
                    `/api/v1/reports/healthcare.cppt-history/records/${current}?format=docx`,
                )
            ).status,
        ).toBe(404);
    });
});
