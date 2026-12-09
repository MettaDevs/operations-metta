import { afterAll, describe, expect, test } from 'bun:test';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    api,
    createClinic,
    json,
    login,
} from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)('SATUSEHAT pasien di pendaftaran', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    test('petugas memilih kandidat, tautkan pasien yang cocok, dan simpan IHS bersama pasien baru', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'SATUSEHAT pasien sintetis',
        );
        const scope = {
            legalEntityId: clinic.legalEntityId,
            unitId: clinic.unit,
        };
        const admin = await login(
            pool,
            browser,
            clinic.tenantId,
            ['core.satusehat.manage'],
            scope,
        );
        const operator = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.patient.manage'],
            scope,
        );
        const viewer = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.examination.inquire'],
            scope,
        );
        const path = api + '/patients';
        const originalFetch = globalThis.fetch;
        const nikSystem = 'https://fhir.kemkes.go.id/id/nik';
        const knownNik = '3201010101910100';
        const official = {
            resourceType: 'Patient',
            id: 'patient-existing-ihs',
            name: [{ text: 'Pasien Uji' }],
            birthDate: '1985-02-03',
            gender: 'female',
        };
        const registered = {
            resourceType: 'Patient',
            id: 'patient-prefill-ihs',
            name: [{ given: ['Rani'], family: 'Baru' }],
            birthDate: '1991-01-01',
            gender: 'female',
            identifier: [{ system: nikSystem, value: knownNik }],
            address: [{ city: 'Denpasar' }],
            maritalStatus: { text: 'Belum menikah' },
        };
        globalThis.fetch = Object.assign(
            async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = new URL(
                    input instanceof Request ? input.url : input,
                );
                if (url.hostname !== 'api-satusehat-stg.dto.kemkes.go.id')
                    return originalFetch(input, init);
                if (url.pathname.endsWith('/accesstoken')) {
                    expect(
                        (init?.body as URLSearchParams).get('client_secret'),
                    ).toBe('secret-lookup-fixture');
                    return Response.json({
                        access_token: 'token-lookup-fixture',
                        expires_in: '900',
                    });
                }
                expect(new Headers(init?.headers).get('Authorization')).toBe(
                    'Bearer token-lookup-fixture',
                );
                if (url.pathname.endsWith('/Organization/org-lookup-fixture'))
                    return Response.json({
                        resourceType: 'Organization',
                        id: 'org-lookup-fixture',
                        active: true,
                    });
                if (url.pathname.endsWith('/Patient/' + official.id))
                    return Response.json(official);
                if (!url.pathname.endsWith('/Patient'))
                    throw new Error('Panggilan SATUSEHAT tidak terduga.');
                const query = url.searchParams;
                let results: object[];
                if (query.has('identifier')) {
                    expect(query.get('identifier')).toBe(
                        nikSystem + '|' + knownNik,
                    );
                    results = [
                        registered,
                        {
                            ...registered,
                            id: 'wrong-nik-ihs',
                            identifier: [
                                {
                                    system: nikSystem,
                                    value: '3201010101910101',
                                },
                            ],
                        },
                    ];
                } else {
                    expect(query.get('gender')).toBe('female');
                    if (query.get('birthdate') === '1985-02-03')
                        results = [
                            official,
                            {
                                ...official,
                                id: 'patient-other-candidate',
                                name: [{ text: 'Pasien Uji Lain' }],
                            },
                        ];
                    else {
                        expect(query.get('name')).toBe('Rani Baru');
                        expect(query.get('birthdate')).toBe('1991-01-01');
                        results = [{ ...registered, identifier: [] }];
                    }
                }
                return Response.json({
                    resourceType: 'Bundle',
                    type: 'searchset',
                    total: results.length,
                    entry: results.map((resource) => ({ resource })),
                });
            },
            originalFetch,
        );

        try {
            await json(
                await admin.put('/api/v1/satusehat/settings', {
                    facility_id: clinic.unit,
                    organization_id: 'org-lookup-fixture',
                    client_id: 'id-lookup-fixture',
                    client_secret: 'secret-lookup-fixture',
                    enabled: true,
                }),
                200,
            );
            const searchPath = path + '/satusehat/search';
            expect(
                (await viewer.post(searchPath, { nik: knownNik })).status,
            ).toBe(403);
            expect(
                (await operator.post(searchPath, { name: 'Pasien Uji' }))
                    .status,
            ).toBe(422);
            expect(
                (
                    await operator.post(searchPath, {
                        nik: knownNik,
                        unit_id: clinic.otherUnit,
                    })
                ).status,
            ).toBe(403);
            const searchBody = {
                name: 'Pasien Uji',
                birth_date: '1985-02-03',
                gender: 'female',
            };
            type Candidate = {
                ihs: string;
                name: string;
                token: string;
                nik: string | null;
            };
            type Candidates = { data: Candidate[]; incomplete: boolean };
            const result = await json<Candidates>(
                await operator.post(searchPath, searchBody),
                200,
            );
            expect(result.data.map((row) => row.ihs)).toEqual([
                'patient-existing-ihs',
                'patient-other-candidate',
            ]);
            expect(result.incomplete).toBe(false);
            const [correct, wrong] = result.data;
            if (!correct || !wrong)
                throw new Error('Kandidat uji belum tersedia.');
            const link = (token: string) =>
                operator.post(path + '/' + clinic.patientId + '/satusehat', {
                    satusehat_candidate: token,
                });
            expect((await link(wrong.token)).status).toBe(422);
            const tampered =
                (correct.token.startsWith('A') ? 'B' : 'A') +
                correct.token.slice(1);
            expect((await link(tampered)).status).toBe(422);
            expect(
                (
                    await viewer.post(
                        path + '/' + clinic.patientId + '/satusehat',
                        { satusehat_candidate: correct.token },
                    )
                ).status,
            ).toBe(403);
            expect(await json(await link(correct.token), 200)).toMatchObject({
                data: { ihs: 'patient-existing-ihs' },
            });

            const byNik = await json<Candidates>(
                await operator.post(searchPath, { nik: knownNik }),
                200,
            );
            expect(byNik.data).toHaveLength(1);
            expect(byNik.data[0]).toMatchObject({
                ihs: registered.id,
                name: 'Rani Baru',
                nik: knownNik,
                birth_date: '1991-01-01',
                gender: 'female',
                region: 'Denpasar',
                marital_status: 'Belum menikah',
            });
            const lookup = await json<Candidates>(
                await operator.post(searchPath, {
                    name: 'Rani Baru',
                    birth_date: '1991-01-01',
                    gender: 'female',
                }),
                200,
            );
            const candidate = lookup.data[0];
            if (!candidate)
                throw new Error('Kandidat pasien baru belum tersedia.');
            expect(candidate.nik).toBeNull();
            const draft = {
                nationality_country_code: 'AU',
                passport_number: 'PMPI123456',
                name: candidate.name,
                birth_date: '1991-01-01',
                gender: 'female',
                phone: '081200000041',
                domicile_address: { street: 'Jalan Uji' },
                satusehat_candidate: candidate.token,
            };
            expect(
                await json(
                    await operator.post(path, {
                        ...draft,
                        birth_date: '1991-01-02',
                    }),
                    422,
                ),
            ).toMatchObject({
                errors: { satusehat_candidate: expect.any(Array) },
            });
            const newPatient = await json<{
                data: { id: string; name: string };
            }>(await operator.post(path, draft), 201);
            expect(newPatient.data.name).toBe('Rani Baru');
            const [existing] =
                await pool`select ihs, facility_id from satusehat_identities where tenant_id = ${clinic.tenantId} and local_id = ${clinic.patientId}`;
            const [created] =
                await pool`select ihs, facility_id from satusehat_identities where tenant_id = ${clinic.tenantId} and local_id = ${newPatient.data.id}`;
            expect(existing).toMatchObject({
                ihs: official.id,
                facility_id: clinic.unit,
            });
            expect(created).toMatchObject({
                ihs: registered.id,
                facility_id: clinic.unit,
            });
            const [count] =
                await pool`select count(*)::int as count from sim_m_pasien where tenant_id = ${clinic.tenantId}`;
            expect(count?.count).toBe(2);
            const second = await json<{ data: { id: string } }>(
                await operator.post(path, {
                    ...draft,
                    name: 'Pasien Lokal Tanpa IHS',
                    passport_number: 'PMPI123457',
                    satusehat_candidate: undefined,
                }),
                201,
            );
            const duplicate = await json<{ data: { status: string } }>(
                await admin.post(
                    '/api/v1/satusehat/patients/' + second.data.id + '/ihs',
                    {
                        facility_id: clinic.unit,
                        ihs: official.id,
                        confirm_fixture: true,
                    },
                ),
                200,
            );
            expect(duplicate.data.status).toBe('needs_verification');
            const [bindings] = await pool`select count(*)::int as count
                from satusehat_identities where tenant_id = ${clinic.tenantId}
                  and facility_id = ${clinic.unit} and ihs = ${official.id}`;
            expect(bindings?.count).toBe(1);
        } finally {
            globalThis.fetch = originalFetch;
        }
    }, 30_000);
});
