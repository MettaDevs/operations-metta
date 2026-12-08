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
import { sidebarRoutes } from '../../../src/examination/sidebar/sidebar.routes.ts';
import {
    classifySpecialDisease,
    specialDiseaseSeverityRank,
} from '../../../src/examination/sidebar/special-diseases.catalog.ts';
import {
    api,
    createClinic,
    json,
    login,
    refused,
    type Clinic,
} from '../../support/examination-fixture.ts';

type Reference = { id: string; code: string; name?: string };

describe('special diseases catalog', () => {
    test('classifies high, medium, watch ICD-10 ranges and chronic markers accurately', () => {
        expect(
            classifySpecialDisease('A15.0', 'TB paru terkonfirmasi', false),
        ).toEqual({
            severity: 'high',
            color: '#dc2626',
            group: 'TB',
            label: 'TB paru terkonfirmasi',
            matched_by: 'icd10',
        });
        expect(
            classifySpecialDisease('I50.9', 'Gagal jantung', false),
        ).toMatchObject({
            severity: 'high',
            color: '#dc2626',
            group: 'Gagal Jantung',
        });
        expect(
            classifySpecialDisease('O14.1', 'Preeklamsia berat', false),
        ).toMatchObject({
            severity: 'high',
            color: '#dc2626',
            group: 'Preeklamsia/Eklamsia',
        });
        expect(
            classifySpecialDisease('e11.9', 'Diabetes Melitus Tipe 2', false),
        ).toMatchObject({
            severity: 'medium',
            color: '#d97706',
            group: 'Diabetes Mellitus',
        });
        expect(
            classifySpecialDisease('I10', 'Hipertensi esensial', false),
        ).toMatchObject({
            severity: 'medium',
            color: '#d97706',
            group: 'Hipertensi',
        });
        expect(
            classifySpecialDisease('E78.0', 'Hiperkolesterolemia', false),
        ).toMatchObject({
            severity: 'watch',
            color: '#16a34a',
            group: 'Dislipidemia',
        });
        expect(classifySpecialDisease('J06.9', 'ISPA', false)).toBeNull();
        expect(classifySpecialDisease(null, 'Penyakit Autoimun', true)).toEqual(
            {
                severity: 'watch',
                color: '#16a34a',
                group: 'Penyakit Kronis',
                label: 'Penyakit Autoimun',
                matched_by: 'chronic_flag',
            },
        );
        expect(specialDiseaseSeverityRank('high')).toBeGreaterThan(
            specialDiseaseSeverityRank('medium'),
        );
        expect(specialDiseaseSeverityRank('medium')).toBeGreaterThan(
            specialDiseaseSeverityRank('watch'),
        );
    });
});

describe.skipIf(!process.env.DB_HOST)('examination sidebar', () => {
    if (!process.env.DB_HOST) return;
    const { config, pool, browser, close } = operationsTestApp();
    afterAll(close);

    const handler = new OpenAPIHandler(sidebarRoutes(), {
        customErrorResponseBodyEncoder: (error): unknown =>
            error.data ?? { message: error.message },
    });

    async function callSidebar(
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
    let maskedViewer: Browser;
    let unmaskedViewer: Browser;
    let patientId: string;
    let visitDestinations: string[];
    let currentDestination: string;
    let currentToken: string;
    let otherUnitDestination: string;
    let cancelledDestination: string;
    let unstartedDestination: string;
    let clusterK3Id: string;
    let lifeCycleDewasaId: string;
    let screeningSignId: string;
    let screeningCategoryName: string;

    beforeAll(async () => {
        clinic = await createClinic(pool, browser, 'Klinik Uji Sidebar');
        const created = async (path: string, body: Record<string, unknown>) =>
            (
                await json<{ data: { id: string } }>(
                    await clinic.admin.post(path, body),
                    201,
                )
            ).data.id;

        const patientTypeRes = await json<{ data: { id: string }[] }>(
            await clinic.admin.get(`${api}/patient-types`),
            200,
        );
        const patientType = patientTypeRes.data[0]?.id ?? '';

        const [region] = await pool.unsafe<
            {
                province: string;
                regency: string;
                district: string;
                village: string;
            }[]
        >(
            `select p.id as province, r.id as regency, d.id as district, v.id as village
             from ref_villages v
             join ref_districts d on d.id = v.district_id
             join ref_regencies r on r.id = d.regency_id
             join ref_provinces p on p.id = r.province_id
             limit 1`,
        );

        patientId = await created(`${api}/patients`, {
            name: 'Siti Rahayu',
            nationality_country_code: 'ID',
            nik: '5171015005900001',
            family_card_number: '5171010101100002',
            gender: 'female',
            birth_date: '1990-05-15',
            birth_place: 'Denpasar',
            marital_status: 'married',
            religion: 'islam',
            education: 'bachelor',
            blood_type: 'O+',
            family_status: 'wife',
            father_name: 'Ahmad',
            mother_name: 'Aminah',
            phone: '081234567890',
            email: 'siti@example.test',
            identity_address: {
                province_id: region?.province,
                regency_id: region?.regency,
                district_id: region?.district,
                village_id: region?.village,
                street: 'Jl. Melati No. 12',
            },
            payment_methods: [{ patient_type_id: patientType }],
        });

        maskedViewer = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.examination.inquire'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.unit },
        );
        unmaskedViewer = await login(pool, browser, clinic.tenantId, [
            'healthcare.examination.inquire',
            'core.party-identification.inquire',
        ]);

        const metadata = await json<{
            diagnosis_types: Reference[];
            diagnosis_cases: Reference[];
            chronic_diseases: Reference[];
            usage_instructions: Reference[];
        }>(
            await clinic.admin.get(
                `${api}/examination/medical-record/metadata`,
            ),
            200,
        );
        const primaryTypeId = metadata.diagnosis_types[0]?.id ?? '';
        const newCaseId = metadata.diagnosis_cases[0]?.id ?? '';
        const chronicId = metadata.chronic_diseases[0]?.id ?? '';

        const [signRow] = await pool.unsafe<
            { id: string; category_name: string }[]
        >(
            `select t.id, c.nama as category_name
             from sim_m_skrining_tanda t
             join sim_m_skrining_kategori c on c.tenant_id = t.tenant_id and c.id = t.kategori_id
             where t.tenant_id = $1 and t.deleted_at is null
             order by c.tingkat asc, t.urutan asc
             limit 1`,
            [clinic.tenantId],
        );
        screeningSignId = signRow?.id ?? '';
        screeningCategoryName = signRow?.category_name ?? '';

        const [clusterRow] = await pool.unsafe<{ id: string }[]>(
            `select id from sim_m_klaster
             where tenant_id = $1 and kode = 'K3' and deleted_at is null limit 1`,
            [clinic.tenantId],
        );
        clusterK3Id = clusterRow?.id ?? '';

        const [lifeCycleRow] = await pool.unsafe<{ id: string }[]>(
            `select id from sim_m_siklus_hidup
             where tenant_id = $1 and klaster_id = $2 and aktif and deleted_at is null
             order by urutan limit 1`,
            [clinic.tenantId, clusterK3Id],
        );
        lifeCycleDewasaId = lifeCycleRow?.id ?? '';

        const icdCodes = [
            ['A15.0', 'TB Paru'],
            ['E11.9', 'Diabetes Melitus'],
            ['I10', 'Hipertensi'],
            ['J44.9', 'PPOK'],
            ['E78.0', 'Dislipidemia'],
            ['M10.9', 'Gout'],
            ['J06.9', 'ISPA Akut'],
        ] as const;
        const icdIds: Record<string, string> = {};
        for (const [code, name] of icdCodes) {
            icdIds[code] = await created(`${api}/icd10`, { code, name });
        }

        const drugId = await created(`${api}/drugs`, {
            code: 'AMX500',
            name: 'Amoksisilin 500 mg',
            base_unit_id: clinic.unitTab,
            dosage_form_id: null,
            is_prescribable: true,
        });

        const registerPatientVisit = async (
            sectionId: string,
            extra: Record<string, unknown> = {},
        ) => {
            const registered = await json<{
                data: {
                    id: string;
                    version: number;
                    destinations: { id: string }[];
                };
            }>(
                await clinic.admin.post(`${api}/visits`, {
                    patient_id: patientId,
                    patient_type_id: patientType,
                    visit_condition: 'sakit',
                    section_id: sectionId,
                    ...extra,
                }),
                201,
            );
            return {
                visitId: registered.data.id,
                version: registered.data.version,
                destinationId: registered.data.destinations[0]?.id ?? '',
            };
        };

        // 1. Kunjungan di unit lain (untuk uji visitVisibility).
        const otherVisit = await registerPatientVisit(clinic.otherSection);
        otherUnitDestination = otherVisit.destinationId;
        await json(
            await clinic.start(
                otherUnitDestination,
                clinic.admin,
                clinic.otherRoom,
            ),
            200,
        );
        await json(
            await clinic.save(otherUnitDestination, {
                history: {
                    none: false,
                    present: 'Riwayat di Pustu',
                    past: 'Pustu lalu',
                    family: 'Keluarga Pustu',
                },
            }),
            200,
        );

        // 2. Lima kunjungan di unit utama agar paginasi riwayat pasien (default 4) dan penyakit khusus (default 5) teruji.
        visitDestinations = [];
        const sectionsForVisits = [
            clinic.general,
            clinic.lab,
            clinic.general,
            clinic.lab,
            clinic.general,
        ];
        const perVisitDiagnoses = [
            ['A15.0', 'J06.9'],
            ['E11.9', 'I10'],
            ['J44.9', 'E78.0'],
            ['M10.9'],
            ['A15.0', 'I10'],
        ];

        for (let i = 0; i < 5; i++) {
            const sectionId = sectionsForVisits[i] ?? clinic.general;
            const v = await registerPatientVisit(
                sectionId,
                i === 4 && screeningSignId
                    ? { screening_sign_ids: [screeningSignId] }
                    : {},
            );
            visitDestinations.push(v.destinationId);
            await json(await clinic.start(v.destinationId), 200);
            const diagCodes = perVisitDiagnoses[i] ?? [];
            await json(
                await clinic.save(v.destinationId, {
                    anamnesis: {
                        doctor_id: clinic.doctor,
                        nurse_id: clinic.nurse,
                        chief_complaint: `Keluhan kunjungan ${i + 1}`,
                    },
                    history: {
                        none: false,
                        present: `Riwayat sekarang ${i + 1}`,
                        past: `Riwayat dahulu ${i + 1}`,
                        family: `Riwayat keluarga ${i + 1}`,
                    },
                    ...(i === 4
                        ? {
                              allergy: {
                                  none: false,
                                  items: [
                                      {
                                          category: 'obat',
                                          drug_id: drugId,
                                          reaction: 'Ruam kulit',
                                          status: 'aktif',
                                      },
                                  ],
                                  removed: [],
                              },
                          }
                        : {}),
                    diagnoses: diagCodes.map((code) => ({
                        icd10_id: icdIds[code],
                        type_id: primaryTypeId,
                        case_id: newCaseId,
                        doctor_id: clinic.doctor,
                        nurse_id: null,
                    })),
                    ...(i === 4 && chronicId
                        ? { chronic_disease_ids: [chronicId] }
                        : {}),
                }),
                200,
            );
            if (i < 4) {
                await json(await clinic.finish(v.destinationId), 200);
            }
        }

        currentDestination = visitDestinations[4] ?? '';
        const queueDetail = await json<{ data: { url_token: string } }>(
            await clinic.admin.get(
                `${api}/examination/destinations/${currentDestination}`,
            ),
            200,
        );
        currentToken = queueDetail.data.url_token;

        // Set KSPR on current visit directly to verify pregnancy_risk mapping.
        await pool.unsafe(
            `update sim_tr_registrasi r
             set kspr_skor = 10, kspr_status = 'Kehamilan Risiko Tinggi', kspr_warna = '#dc2626'
             from sim_tr_registrasi_tujuan d
             where d.id = $1 and r.id = d.registrasi_id`,
            [currentDestination],
        );

        // Kunjungan belum dimulai & kunjungan dibatalkan untuk uji mutasi.
        const unstarted = await registerPatientVisit(clinic.lab);
        unstartedDestination = unstarted.destinationId;

        const cancelled = await registerPatientVisit(clinic.general);
        cancelledDestination = cancelled.destinationId;
        await json(
            await clinic.admin.post(
                `${api}/visits/${cancelled.visitId}/cancel`,
                { reason: 'Pasien pulang', version: cancelled.version },
            ),
            200,
        );
    }, 180_000);

    test('overview masks NIK & KK without core.party-identification.read and unmasks with it, accepting both UUID and rm_ token', async () => {
        const maskedRes = await callSidebar(
            maskedViewer,
            'GET',
            `${api}/examination/destinations/${currentToken}/sidebar`,
        );
        const maskedBody = await json<{
            data: {
                patient_profile: Record<string, unknown>;
                pregnancy_risk: Record<string, unknown>;
                ilp: Record<string, unknown>;
                visual_screening: Record<string, unknown>;
                ckg: Record<string, unknown>;
                observations: { kind: string; title: string }[];
            };
        }>(maskedRes, 200);

        expect(maskedBody.data.patient_profile).toMatchObject({
            patient_id: patientId,
            patient_name: 'Siti Rahayu',
            nik_masked: true,
            family_card_masked: true,
            blood_type: 'O+',
            nationality_name: 'Indonesia',
            email: 'siti@example.test',
            phone: '081234567890',
        });
        expect(String(maskedBody.data.patient_profile.nik)).not.toBe(
            '5171015005900001',
        );
        expect(
            String(maskedBody.data.patient_profile.family_card_number),
        ).not.toBe('5171010101100002');
        expect(maskedBody.data.patient_profile.address).toContain(
            'Jl. Melati No. 12',
        );
        expect(maskedBody.data.pregnancy_risk).toEqual({
            score: 10,
            status: 'Kehamilan Risiko Tinggi',
            color: '#dc2626',
            active: true,
        });
        expect(maskedBody.data.visual_screening).toMatchObject({
            category_name: screeningCategoryName,
        });
        expect(
            Array.isArray(maskedBody.data.visual_screening.signs),
        ).toBeTrue();
        expect(maskedBody.data.ckg).toEqual({
            marked: false,
            marked_at: null,
        });
        expect(maskedBody.data.observations[0]).toMatchObject({
            kind: 'initial',
            title: 'Pemeriksaan Awal',
        });

        const unmaskedRes = await callSidebar(
            unmaskedViewer,
            'GET',
            `${api}/examination/destinations/${currentDestination}/sidebar`,
        );
        const unmaskedBody = await json<{
            data: { patient_profile: Record<string, unknown> };
        }>(unmaskedRes, 200);
        expect(unmaskedBody.data.patient_profile).toMatchObject({
            nik: '5171015005900001',
            nik_masked: false,
            family_card_number: '5171010101100002',
            family_card_masked: false,
        });
    });

    test('patient-history paginates by visit with default per_page 4, clamps per_page 1..20, and resolves drug allergies', async () => {
        const page1 = await json<{
            visits: {
                data: {
                    visit_id: string;
                    patient_history: string | null;
                }[];
                total: number;
                page: number;
                per_page: number;
                total_pages: number;
            };
            allergies: {
                category: string;
                name: string;
                reaction: string | null;
                status: string;
            }[];
        }>(
            await callSidebar(
                maskedViewer,
                'GET',
                `${api}/examination/destinations/${currentToken}/sidebar/patient-history`,
            ),
            200,
        );
        // maskedViewer hanya di clinic.unit, jadi kunjungan otherUnit + unstarted (tidak termasuk batal) = 6 kunjungan unit utama.
        expect(page1.visits.per_page).toBe(4);
        expect(page1.visits.page).toBe(1);
        expect(page1.visits.data).toHaveLength(4);
        expect(page1.visits.total).toBe(6);
        expect(page1.visits.total_pages).toBe(2);
        expect(
            page1.visits.data.some((row) =>
                row.patient_history?.includes('Riwayat di Pustu'),
            ),
        ).toBeFalse();
        expect(page1.allergies).toMatchObject([
            {
                category: 'obat',
                name: 'Amoksisilin 500 mg',
                reaction: 'Ruam kulit',
                status: 'aktif',
            },
        ]);

        const clamped = await json<{
            visits: { per_page: number; data: unknown[] };
        }>(
            await callSidebar(
                maskedViewer,
                'GET',
                `${api}/examination/destinations/${currentDestination}/sidebar/patient-history?page=1&per_page=99`,
            ),
            200,
        );
        expect(clamped.visits.per_page).toBe(20);
        expect(clamped.visits.data).toHaveLength(6);
    });

    test('special-diseases classifies, deduplicates keeping highest severity & latest date, and paginates default 5', async () => {
        const page1 = await json<{
            data: {
                code: string | null;
                severity: string;
                color: string;
                source: string;
            }[];
            total: number;
            page: number;
            per_page: number;
            total_pages: number;
        }>(
            await callSidebar(
                maskedViewer,
                'GET',
                `${api}/examination/destinations/${currentToken}/sidebar/special-diseases`,
            ),
            200,
        );
        expect(page1.per_page).toBe(5);
        expect(page1.page).toBe(1);
        expect(page1.total).toBe(7); // A15.0, E11.9, I10, J44.9, E78.0, M10.9, + 1 chronic mark (J06.9 excluded)
        expect(page1.total_pages).toBe(2);
        expect(page1.data).toHaveLength(5);
        expect(page1.data[0]).toMatchObject({
            code: 'A15.0',
            severity: 'high',
            color: '#dc2626',
            source: 'diagnosis',
        });
        expect(page1.data.some((row) => row.code === 'J06.9')).toBeFalse();

        const page2 = await json<{
            data: { code: string | null; severity: string; color: string }[];
            page: number;
        }>(
            await callSidebar(
                maskedViewer,
                'GET',
                `${api}/examination/destinations/${currentToken}/sidebar/special-diseases?page=2`,
            ),
            200,
        );
        expect(page2.page).toBe(2);
        expect(page2.data).toHaveLength(2);
        expect(
            page2.data.every(
                (row) => row.severity === 'watch' && row.color === '#16a34a',
            ),
        ).toBeTrue();
    });

    test('screenings returns visual screening history across visible visits with default per_page 5', async () => {
        const res = await json<{
            data: {
                visit_id: string;
                category_name: string | null;
                signs: { name: string }[];
            }[];
            total: number;
            page: number;
            per_page: number;
            total_pages: number;
        }>(
            await callSidebar(
                maskedViewer,
                'GET',
                `${api}/examination/destinations/${currentToken}/sidebar/screenings`,
            ),
            200,
        );
        expect(res.per_page).toBe(5);
        expect(res.page).toBe(1);
        expect(res.data).toHaveLength(5);
        expect(res.total).toBe(6);
        expect(res.data.some((row) => row.signs.length > 0)).toBeTrue();
    });

    test('PUT ilp and ckg and POST observations enforce permissions, cancelled/unstarted guards, and persist changes', async () => {
        // Read-only user cannot mutate
        expect(
            (
                await callSidebar(
                    maskedViewer,
                    'PUT',
                    `${api}/examination/destinations/${currentToken}/sidebar/ckg`,
                    { marked: true },
                )
            ).status,
        ).toBe(403);

        // Cancelled destination cannot mutate ILP or CKG
        const cancelledIlp = await refused(
            await callSidebar(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${cancelledDestination}/sidebar/ilp`,
                { cluster_id: clusterK3Id, life_cycle_id: lifeCycleDewasaId },
            ),
        );
        expect(cancelledIlp.status).toBeDefined();

        const cancelledCkg = await refused(
            await callSidebar(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${cancelledDestination}/sidebar/ckg`,
                { marked: true },
            ),
        );
        expect(cancelledCkg.status).toBeDefined();

        // Update ILP
        const ilpRes = await json<{
            data: {
                cluster_id: string;
                cluster_code: string;
                life_cycle_id: string;
            };
        }>(
            await callSidebar(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${currentToken}/sidebar/ilp`,
                { cluster_id: clusterK3Id, life_cycle_id: lifeCycleDewasaId },
            ),
            200,
        );
        expect(ilpRes.data).toMatchObject({
            cluster_id: clusterK3Id,
            cluster_code: 'K3',
            life_cycle_id: lifeCycleDewasaId,
        });

        // Invalid ILP references
        const badIlp = await refused(
            await callSidebar(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${currentDestination}/sidebar/ilp`,
                {
                    cluster_id: Bun.randomUUIDv7(),
                    life_cycle_id: Bun.randomUUIDv7(),
                },
            ),
        );
        expect(badIlp.cluster_id).toBeDefined();
        expect(badIlp.life_cycle_id).toBeDefined();

        // Update CKG
        const ckgOn = await json<{
            data: { marked: boolean; marked_at: string | null };
        }>(
            await callSidebar(
                clinic.admin,
                'PUT',
                `${api}/examination/destinations/${currentToken}/sidebar/ckg`,
                { marked: true },
            ),
            200,
        );
        expect(ckgOn.data.marked).toBeTrue();
        expect(ckgOn.data.marked_at).not.toBeNull();

        // Observations: unstarted rejected, started without sim_tr_pemeriksaan row creates it cleanly
        const unstartedObs = await refused(
            await callSidebar(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${unstartedDestination}/sidebar/observations`,
                { title: 'Observasi Awal' },
            ),
        );
        expect(unstartedObs.status).toBeDefined();

        // Start unstartedDestination without saving medical-record yet
        await json(await clinic.start(unstartedDestination), 200);
        const obsCreated = await json<{
            data: {
                id: string;
                kind: string;
                title: string;
                subjective: string | null;
                objective: string | null;
                assessment: string | null;
                plan: string | null;
                active: boolean;
            };
        }>(
            await callSidebar(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${unstartedDestination}/sidebar/observations`,
                {
                    title: 'Observasi 30 Menit',
                    subjective: 'Keluhan berkurang',
                    objective: 'TD 115/75 mmHg',
                    assessment: 'Membaik',
                    plan: 'Lanjutkan observasi',
                },
            ),
            201,
        );
        expect(obsCreated.data).toMatchObject({
            kind: 'observation',
            title: 'Observasi 30 Menit',
            subjective: 'Keluhan berkurang',
            objective: 'TD 115/75 mmHg',
            assessment: 'Membaik',
            plan: 'Lanjutkan observasi',
            active: true,
        });

        const afterObs = await json<{
            data: {
                observations: { kind: string; title: string }[];
            };
        }>(
            await callSidebar(
                clinic.admin,
                'GET',
                `${api}/examination/destinations/${unstartedDestination}/sidebar`,
            ),
            200,
        );
        expect(afterObs.data.observations.map((o) => o.title)).toEqual([
            'Pemeriksaan Awal',
            'Observasi 30 Menit',
        ]);

        // Empty title rejected
        const missingTitle = await refused(
            await callSidebar(
                clinic.admin,
                'POST',
                `${api}/examination/destinations/${unstartedDestination}/sidebar/observations`,
                { title: '   ' },
            ),
        );
        expect(missingTitle.title).toBeDefined();
    });

    test('enforces tenant isolation, unit visibility, and invalid rm_ tokens', async () => {
        const other = await createClinic(
            pool,
            browser,
            'Klinik Uji Sidebar Lain',
        );
        expect(
            (
                await callSidebar(
                    other.admin,
                    'GET',
                    `${api}/examination/destinations/${currentDestination}/sidebar`,
                )
            ).status,
        ).toBe(404);
        expect(
            (
                await callSidebar(
                    maskedViewer,
                    'GET',
                    `${api}/examination/destinations/${otherUnitDestination}/sidebar`,
                )
            ).status,
        ).toBe(404);
        expect(
            (
                await callSidebar(
                    clinic.admin,
                    'GET',
                    `${api}/examination/destinations/rm_invalid_token/sidebar`,
                )
            ).status,
        ).toBe(404);

        const outsider = await login(pool, browser, clinic.tenantId, []);
        expect(
            (
                await callSidebar(
                    outsider,
                    'GET',
                    `${api}/examination/destinations/${currentDestination}/sidebar`,
                )
            ).status,
        ).toBe(403);
    });
});
