import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Database } from '../../../../../src/platform/database/index.ts';
import {
    HttpFailure,
    type Context,
} from '../../../../../src/platform/http/index.ts';
import { Session } from '../../../../../src/platform/identity/index.ts';
import { RealtimeHub } from '../../../../../src/platform/realtime/index.ts';
import { createUrlTokenCodec } from '../../../../../src/platform/url-token/index.ts';
import {
    operationsTestApp,
    type Browser,
} from '../../../../../test/support/operations-app.ts';
import { kiaRoutes } from '../../../src/examination/kia/kia.routes.ts';
import {
    kiaSatusehatSourceSchema,
    readSatusehatKia,
} from '../../../src/examination/kia/kia.satusehat.ts';
import {
    api,
    createClinic,
    json,
    login,
    refused,
    vitals,
    type Clinic,
} from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)('KIA Buku Pink examination API', () => {
    if (!process.env.DB_HOST) return;
    const { config, pool, browser, close } = operationsTestApp();
    afterAll(close);

    const handler = new OpenAPIHandler(kiaRoutes(), {
        customErrorResponseBodyEncoder: (error): unknown =>
            error.data ?? { message: error.message },
    });

    async function callKia(
        sessionBrowser: Browser,
        method: 'GET' | 'PUT' | 'POST',
        path: string,
        body?: unknown,
    ): Promise<Response> {
        const xsrf = sessionBrowser.cookies.get('XSRF-TOKEN');
        const cookieHeader = [...sessionBrowser.cookies]
            .map(([name, value]) => `${name}=${value}`)
            .join('; ');
        const request = new Request(`http://localhost${path}`, {
            method,
            headers: {
                accept: 'application/json',
                ...(body !== undefined
                    ? { 'content-type': 'application/json' }
                    : {}),
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
                ...(xsrf && method !== 'GET'
                    ? { 'x-xsrf-token': decodeURIComponent(xsrf) }
                    : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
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
    }

    let clinic: Clinic;
    let midwifeId: string;
    let readerOnly: Browser;
    let noKiaUser: Browser;
    let otherUnitViewer: Browser;
    let patientId: string;
    let patientTypeId: string;
    let ancVisitId: string;
    let ancDestinationId: string;
    let ancToken: string;
    let unstartedDestinationId: string;
    let otherUnitDestinationId: string;
    let pncVisitId: string;
    let pncDestinationId: string;

    beforeAll(async () => {
        clinic = await createClinic(pool, browser, 'Klinik Uji KIA');

        const professions = await pool.unsafe<{ id: string }[]>(
            `select id from sim_m_profesi
             where tenant_id = $1 and kode = 'bidan' and deleted_at is null`,
            [clinic.tenantId],
        );
        const bidanProfId = professions[0]?.id;
        expect(bidanProfId).toBeDefined();

        midwifeId = (
            await json<{ data: { id: string } }>(
                await clinic.admin.post(`${api}/practitioners`, {
                    name: 'Bidan KIA',
                    nik: String(Date.now() + 123456)
                        .slice(-12)
                        .padStart(16, '7'),
                    gender: 'female',
                    phone: '081200000088',
                    profession_id: bidanProfId,
                }),
                201,
            )
        ).data.id;

        readerOnly = await login(pool, browser, clinic.tenantId, [
            'healthcare.kia.inquire',
        ]);
        noKiaUser = await login(pool, browser, clinic.tenantId, [
            'healthcare.patient.manage',
        ]);
        otherUnitViewer = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.kia.manage'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.otherUnit },
        );

        const patientTypes = await json<{ data: { id: string }[] }>(
            await clinic.admin.get(`${api}/patient-types`),
            200,
        );
        patientTypeId = patientTypes.data[0]!.id;

        patientId = (
            await json<{ data: { id: string } }>(
                await clinic.admin.post(`${api}/patients`, {
                    name: 'Ibu Hamil Uji',
                    nationality_country_code: 'AU',
                    passport_number: `K${Math.floor(Math.random() * 1e8)}`,
                    gender: 'female',
                    birth_date: '1994-05-15',
                    blood_type: 'O+',
                    phone: '081200000077',
                    domicile_address: { street: 'Jl. Melati KIA No. 10' },
                    payment_methods: [{ patient_type_id: patientTypeId }],
                }),
                201,
            )
        ).data.id;

        const ancReg = await json<{
            data: { id: string; destinations: { id: string }[] };
        }>(
            await clinic.admin.post(`${api}/visits`, {
                patient_id: patientId,
                patient_type_id: patientTypeId,
                visit_condition: 'sehat',
                pregnant: true,
                section_id: clinic.lab,
            }),
            201,
        );
        ancVisitId = ancReg.data.id;
        ancDestinationId = ancReg.data.destinations[0]!.id;

        const queueDetail = await json<{ data: { url_token: string } }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${ancDestinationId}`,
            ),
            200,
        );
        ancToken = queueDetail.data.url_token;

        await json(await clinic.start(ancDestinationId), 200);
        await json(await clinic.examineBy(ancDestinationId), 200);
        await json(
            await clinic.save(ancDestinationId, {
                physical: {
                    ...vitals,
                    height: 155,
                    weight: 60,
                    systolic: 138,
                    diastolic: 88,
                },
            }),
            200,
        );

        const procedureId = Bun.randomUUIDv7();
        const labOrderId = Bun.randomUUIDv7();
        const labItemId = Bun.randomUUIDv7();
        await pool`
            insert into sim_m_tindakan (id, tenant_id, kode, nama, kode_loinc, aktif, created_at, updated_at)
            values (${procedureId}, ${clinic.tenantId}, 'LAB-KIA-01', 'Paket Lab ANC', '718-7', true, now() at time zone 'utc', now() at time zone 'utc')
        `;
        await pool`
            insert into sim_tr_lab_order (
                id, tenant_id, legal_entity_id, operating_unit_id,
                registrasi_id, section_id, sumber, no_order, tanggal,
                dipesan_pada, status, selesai_pada, created_at, updated_at
            ) values (
                ${labOrderId}, ${clinic.tenantId}, ${clinic.legalEntityId}, ${clinic.unit},
                ${ancVisitId}, ${clinic.lab}, 'poli', 'LAB-KIA-001', ${clinic.today}::date,
                now() at time zone 'utc', 'selesai', now() at time zone 'utc',
                now() at time zone 'utc', now() at time zone 'utc'
            )
        `;
        await pool`
            insert into sim_tr_lab_order_item (
                id, tenant_id, lab_order_id, urutan, tindakan_id, status, created_at, updated_at
            ) values (
                ${labItemId}, ${clinic.tenantId}, ${labOrderId}, 1, ${procedureId}, 'aktif',
                now() at time zone 'utc', now() at time zone 'utc'
            )
        `;
        const labParams = [
            {
                kode: 'HB',
                nama: 'Hemoglobin',
                loinc: '718-7',
                tipe: 'numerik',
                hasil: '10.2',
                num: 10.2,
                satuan: 'g/dL',
                interp: 'tidak_normal',
                urutan: 1,
            },
            {
                kode: 'PROT',
                nama: 'Protein Urin',
                loinc: '5804-0',
                tipe: 'teks',
                hasil: '+1',
                num: null,
                satuan: null,
                interp: 'tidak_normal',
                urutan: 2,
            },
            {
                kode: 'HBSAG',
                nama: 'HBsAg',
                loinc: '5196-1',
                tipe: 'teks',
                hasil: 'Non-Reaktif',
                num: null,
                satuan: null,
                interp: 'normal',
                urutan: 3,
            },
        ];
        for (const p of labParams) {
            await pool`
                insert into sim_tr_lab_hasil (
                    id, tenant_id, lab_order_id, lab_order_item_id,
                    kode, nama, urutan, level, induk, satuan, kode_ucum,
                    tipe_hasil, kode_loinc, hasil, hasil_numerik, interpretasi,
                    diperiksa_pada, created_at, updated_at
                ) values (
                    ${Bun.randomUUIDv7()}, ${clinic.tenantId}, ${labOrderId}, ${labItemId},
                    ${p.kode}, ${p.nama}, ${p.urutan}, 1, false, ${p.satuan}, ${p.satuan},
                    ${p.tipe}, ${p.loinc}, ${p.hasil}, ${p.num}, ${p.interp},
                    now() at time zone 'utc', now() at time zone 'utc', now() at time zone 'utc'
                )
            `;
        }

        const unstartedReg = await json<{
            data: { id: string; destinations: { id: string }[] };
        }>(
            await clinic.admin.post(`${api}/visits`, {
                patient_id: patientId,
                patient_type_id: patientTypeId,
                visit_condition: 'sehat',
                section_id: clinic.general,
            }),
            201,
        );
        unstartedDestinationId = unstartedReg.data.destinations[0]!.id;

        const otherReg = await json<{
            data: { id: string; destinations: { id: string }[] };
        }>(
            await clinic.admin.post(`${api}/visits`, {
                patient_id: patientId,
                patient_type_id: patientTypeId,
                visit_condition: 'sehat',
                section_id: clinic.otherSection,
            }),
            201,
        );
        otherUnitDestinationId = otherReg.data.destinations[0]!.id;
    }, 180_000);

    test('enforces KIA permissions, PatientSharing/unit visibility, and locked status before examination start', async () => {
        const forbiddenRead = await callKia(
            noKiaUser,
            'GET',
            `${api}/examination/destinations/${ancDestinationId}/kia`,
        );
        expect(forbiddenRead.status).toBe(403);

        const allowedRead = await callKia(
            readerOnly,
            'GET',
            `${api}/examination/destinations/${ancToken}/kia`,
        );
        expect(allowedRead.status).toBe(200);

        const forbiddenWrite = await callKia(
            readerOnly,
            'PUT',
            `${api}/examination/destinations/${ancDestinationId}/kia/episode`,
            {},
        );
        expect(forbiddenWrite.status).toBe(403);

        const hiddenUnit = await callKia(
            otherUnitViewer,
            'GET',
            `${api}/examination/destinations/${ancDestinationId}/kia`,
        );
        expect(hiddenUnit.status).toBe(404);

        const visibleOtherUnit = await callKia(
            otherUnitViewer,
            'GET',
            `${api}/examination/destinations/${otherUnitDestinationId}/kia`,
        );
        expect(visibleOtherUnit.status).toBe(200);

        const lockedErrors = await refused(
            await callKia(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${unstartedDestinationId}/kia/episode`,
                {},
            ),
        );
        expect(lockedErrors.status).toBeDefined();
    });

    test('manages Episode of Care, KSPR sync to registration, ANC with lab auto-sync, PNC, and SATUSEHAT reader', async () => {
        const initial = await json<{
            data: {
                active_episode: null;
                prefill: {
                    tinggi_badan: number | null;
                    berat_badan: number | null;
                    sistole: number | null;
                    golongan_darah: string | null;
                    rhesus: string | null;
                    suggested_kunjungan_k: string;
                };
                lab_orders: { id: string }[];
                synced_lab: {
                    lab_hb: number | null;
                    lab_anemia: string | null;
                    lab_proteinuria: string | null;
                    lab_hbsag: string | null;
                };
            };
        }>(
            await callKia(
                clinic.admin,
                'GET',
                `${api}/examination/destinations/${ancToken}/kia`,
            ),
            200,
        );
        expect(initial.data.active_episode).toBeNull();
        expect(initial.data.prefill.tinggi_badan).toBe(155);
        expect(initial.data.prefill.berat_badan).toBe(60);
        expect(initial.data.prefill.sistole).toBe(138);
        expect(initial.data.prefill.golongan_darah).toBe('O');
        expect(initial.data.prefill.rhesus).toBe('positif');
        expect(initial.data.prefill.suggested_kunjungan_k).toBe('K1');
        expect(initial.data.lab_orders).toHaveLength(1);
        expect(initial.data.synced_lab.lab_hb).toBe(10.2);
        expect(initial.data.synced_lab.lab_anemia).toBe('Anemia');
        expect(initial.data.synced_lab.lab_proteinuria).toBe('+1');
        expect(initial.data.synced_lab.lab_hbsag).toBe('Non-Reaktif');

        const noEpisodeErr = await refused(
            await callKia(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${ancDestinationId}/kia/anc`,
                { kunjungan_k: 'K1' },
            ),
        );
        expect(noEpisodeErr.kia_episode_id).toBeDefined();

        const hphtDate = new Date(
            Date.parse(`${clinic.today}T00:00:00Z`) - 100 * 86_400_000,
        )
            .toISOString()
            .slice(0, 10);

        const epSaved = await json<{
            data: {
                active_episode: {
                    id: string;
                    kehamilan_ke: number;
                    hpht: string | null;
                    hpl: string | null;
                    imt_pra_hamil: number | null;
                    kategori_imt: string | null;
                    target_kenaikan_bb_min: number | null;
                    target_kenaikan_bb_max: number | null;
                    kspr_skor: number;
                    kspr_kategori: string;
                    kspr_warna: string;
                    kspr_faktor: string[];
                    version: number;
                };
            };
        }>(
            await callKia(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${ancToken}/kia/episode`,
                {
                    dokter_id: clinic.doctor,
                    asisten_bidan_id: midwifeId,
                    hpht: hphtDate,
                    buku_kia: 'punya',
                    golongan_darah: 'O',
                    rhesus: 'positif',
                    gravida: 2,
                    partus: 1,
                    abortus: 0,
                    anak_hidup: 1,
                    berat_sebelum_hamil: 54,
                    tinggi_badan: 155,
                    suami_nama: 'Budi Santoso',
                    p4k_stiker: true,
                    perilaku_berisiko: ['merokok_pasif'],
                    sanitasi_layak: { air_bersih: true, jamban_sehat: true },
                    kspr_faktor: ['bekas_sesar', 'terlalu_pendek'],
                },
            ),
            200,
        );

        const ep1 = epSaved.data.active_episode;
        expect(ep1.kehamilan_ke).toBe(1);
        expect(ep1.hpht).toBe(hphtDate);
        expect(ep1.hpl).not.toBeNull();
        expect(ep1.imt_pra_hamil).toBe(22.48);
        expect(ep1.kategori_imt).toBe('Normal');
        expect(ep1.target_kenaikan_bb_min).toBe(11.5);
        expect(ep1.target_kenaikan_bb_max).toBe(16);
        expect(ep1.kspr_skor).toBe(14);
        expect(ep1.kspr_kategori).toBe('Kehamilan Risiko Sangat Tinggi (KRST)');
        expect(ep1.kspr_warna).toBe('#dc2626');
        expect(ep1.kspr_faktor).toEqual(['bekas_sesar', 'terlalu_pendek']);

        const regRows = await pool.unsafe<
            {
                kspr_skor: number | null;
                kspr_status: string | null;
                kspr_warna: string | null;
            }[]
        >(
            `select kspr_skor, kspr_status, kspr_warna from sim_tr_registrasi where id = $1`,
            [ancVisitId],
        );
        expect(regRows[0]).toEqual({
            kspr_skor: 14,
            kspr_status: 'Kehamilan Risiko Sangat Tinggi (KRST)',
            kspr_warna: '#dc2626',
        });

        const staleEp = await callKia(
            clinic.admin,
            'PUT',
            `${api}/examination/destinations/${ancDestinationId}/kia/episode`,
            { version: ep1.version + 99, catatan: 'stale' },
        );
        expect(staleEp.status).toBe(409);

        const duplicateActive = await refused(
            await callKia(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${ancDestinationId}/kia/episode/new`,
                {},
            ),
        );
        expect(duplicateActive.status).toBeDefined();

        const ancSaved = await json<{
            data: {
                current_anc: {
                    id: string;
                    kunjungan_k: string;
                    trimester: number | null;
                    usia_kehamilan_minggu: number | null;
                    usia_kehamilan_hari: number | null;
                    imt: number | null;
                    kenaikan_bb: number | null;
                    status_kek: string | null;
                    map: number | null;
                    pe_kesimpulan: string | null;
                    usg_dilakukan: boolean;
                    usg_bpd_mm: number | null;
                    lab_hb: number | null;
                    lab_anemia: string | null;
                    lab_proteinuria: string | null;
                    lab_hbsag: string | null;
                    lab_items: { mapped_field: string | null }[];
                    version: number;
                };
            };
        }>(
            await callKia(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${ancToken}/kia/anc`,
                {
                    pemeriksa_nakes_id: midwifeId,
                    kunjungan_k: 'K1',
                    keluhan_utama: 'Mual pagi',
                    berat_badan: 58,
                    lila: 22.5,
                    sistole: 140,
                    diastole: 90,
                    nadi: 84,
                    nafas: 20,
                    suhu: 36.7,
                    tfu_cm: 12,
                    jumlah_janin: 1,
                    djj: 148,
                    janin: [{ urutan: 1, djj: 148, presentasi: 'Kepala' }],
                    usg_dilakukan: true,
                    usg_tanggal: clinic.today,
                    usg_bpd_mm: 28.5,
                    usg_usia_gestasi_minggu: 14,
                    usg_kesimpulan: 'Janin tunggal hidup intrauterin',
                    pe_risiko_tinggi: ['hipertensi_kronis'],
                    tablet_fe_diberikan: true,
                    tablet_fe_jumlah: 30,
                    tema_konseling: ['tanda_bahaya', 'gizi_seimbang'],
                    tatalaksana: 'Pantau TD ketat',
                },
            ),
            200,
        );

        const anc = ancSaved.data.current_anc;
        expect(anc.kunjungan_k).toBe('K1');
        expect(anc.trimester).toBe(2);
        expect(anc.usia_kehamilan_minggu).toBe(14);
        expect(anc.usia_kehamilan_hari).toBe(2);
        expect(anc.imt).toBe(24.14);
        expect(anc.kenaikan_bb).toBe(4);
        expect(anc.status_kek).toBe('KEK');
        expect(anc.map).toBe(106.67);
        expect(anc.pe_kesimpulan).toBe('Risiko Tinggi');
        expect(anc.usg_dilakukan).toBe(true);
        expect(anc.usg_bpd_mm).toBe(28.5);
        expect(anc.lab_hb).toBe(10.2);
        expect(anc.lab_anemia).toBe('Anemia');
        expect(anc.lab_proteinuria).toBe('+1');
        expect(anc.lab_hbsag).toBe('Non-Reaktif');
        expect(anc.lab_items.length).toBeGreaterThanOrEqual(3);

        const staleAnc = await callKia(
            clinic.admin,
            'PUT',
            `${api}/examination/destinations/${ancDestinationId}/kia/anc`,
            { version: anc.version + 5, kunjungan_k: 'K1' },
        );
        expect(staleAnc.status).toBe(409);

        const deliveryDate = new Date(
            Date.parse(`${clinic.today}T00:00:00Z`) - 5 * 86_400_000,
        )
            .toISOString()
            .slice(0, 10);

        const closed = await json<{
            data: {
                active_episode: null;
                episodes: {
                    id: string;
                    status: string;
                    alasan_tutup: string | null;
                }[];
                prefill: { suggested_kunjungan_kf: string | null };
            };
        }>(
            await callKia(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${ancDestinationId}/kia/episode/close`,
                {
                    alasan_tutup: 'melahirkan',
                    tanggal_selesai: deliveryDate,
                    tanggal_bersalin: deliveryDate,
                    version: ep1.version,
                },
            ),
            200,
        );
        expect(closed.data.active_episode).toBeNull();
        expect(closed.data.episodes[0]?.status).toBe('selesai');
        expect(closed.data.episodes[0]?.alasan_tutup).toBe('melahirkan');
        expect(closed.data.prefill.suggested_kunjungan_kf).toBe('KF2');

        const pncReg = await json<{
            data: { id: string; destinations: { id: string }[] };
        }>(
            await clinic.admin.post(`${api}/visits`, {
                patient_id: patientId,
                patient_type_id: patientTypeId,
                visit_condition: 'sehat',
                section_id: clinic.lab,
            }),
            201,
        );
        pncVisitId = pncReg.data.id;
        pncDestinationId = pncReg.data.destinations[0]!.id;
        await json(await clinic.start(pncDestinationId), 200);

        const pncSaved = await json<{
            data: {
                current_pnc: {
                    id: string;
                    kia_episode_id: string | null;
                    hari_ke: number | null;
                    kunjungan_kf: string;
                    vitamin_a_diberikan: boolean;
                    kb_pasca_salin: boolean;
                    metode_kb: string | null;
                    version: number;
                };
            };
        }>(
            await callKia(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${pncDestinationId}/kia/pnc`,
                {
                    pemeriksa_nakes_id: midwifeId,
                    keadaan_umum: 'Baik',
                    tfu_nifas: 'Pertengahan pusat-simfisis',
                    kontraksi_uteri: 'Baik',
                    warna_lokia: 'Sanguinolenta',
                    vitamin_a_diberikan: true,
                    vitamin_a_dosis: 2,
                    tablet_fe_diberikan: true,
                    tablet_fe_jumlah: 40,
                    kb_pasca_salin: true,
                    metode_kb: 'IUD Pasca Salin',
                    konseling: ['asi_eksklusif', 'kb_pasca_salin'],
                },
            ),
            200,
        );
        const pnc = pncSaved.data.current_pnc;
        expect(pnc.kia_episode_id).toBe(ep1.id);
        expect(pnc.hari_ke).toBe(5);
        expect(pnc.kunjungan_kf).toBe('KF2');
        expect(pnc.vitamin_a_diberikan).toBe(true);
        expect(pnc.kb_pasca_salin).toBe(true);
        expect(pnc.metode_kb).toBe('IUD Pasca Salin');

        const stalePnc = await callKia(
            clinic.admin,
            'PUT',
            `${api}/examination/destinations/${pncDestinationId}/kia/pnc`,
            { version: pnc.version + 3, kunjungan_kf: 'KF2' },
        );
        expect(stalePnc.status).toBe(409);

        const ep2Saved = await json<{
            data: {
                active_episode: { kehamilan_ke: number; status: string };
                episodes: { kehamilan_ke: number }[];
            };
        }>(
            await callKia(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${pncDestinationId}/kia/episode/new`,
                { kspr_faktor: [] },
            ),
            200,
        );
        expect(ep2Saved.data.active_episode.kehamilan_ke).toBe(2);
        expect(ep2Saved.data.active_episode.status).toBe('aktif');
        expect(ep2Saved.data.episodes).toHaveLength(2);

        const conn = await pool.reserve();
        const db = new Database(conn, undefined, Bun.randomUUIDv7());
        try {
            const satusehatAnc = await readSatusehatKia(
                db,
                {
                    tenantId: clinic.tenantId,
                    legalEntityId: clinic.legalEntityId,
                },
                ancVisitId,
            );
            expect(
                kiaSatusehatSourceSchema.safeParse(satusehatAnc).success,
            ).toBe(true);
            expect(satusehatAnc.episode?.id).toBe(ep1.id);
            expect(satusehatAnc.episode?.pregnancy_number).toBe(1);
            expect(satusehatAnc.episode?.kspr_score).toBe(14);
            expect(satusehatAnc.anc?.visit_code).toBe('K1');
            expect(satusehatAnc.anc?.hemoglobin).toBe(10.2);
            expect(satusehatAnc.anc?.proteinuria).toBe('+1');
            expect(satusehatAnc.anc?.hbsag).toBe('Non-Reaktif');
            expect(satusehatAnc.pnc).toBeNull();

            const satusehatPnc = await readSatusehatKia(
                db,
                {
                    tenantId: clinic.tenantId,
                    legalEntityId: clinic.legalEntityId,
                },
                pncVisitId,
            );
            expect(
                kiaSatusehatSourceSchema.safeParse(satusehatPnc).success,
            ).toBe(true);
            expect(satusehatPnc.episode?.id).toBe(ep1.id);
            expect(satusehatPnc.anc).toBeNull();
            expect(satusehatPnc.pnc?.visit_code).toBe('KF2');
            expect(satusehatPnc.pnc?.day_number).toBe(5);
            expect(satusehatPnc.pnc?.post_partum_kb).toBe(true);
        } finally {
            conn.release();
        }
    });
});
