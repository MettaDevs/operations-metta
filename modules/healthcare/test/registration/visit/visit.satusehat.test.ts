import { afterAll, describe, expect, test } from 'bun:test';
import { processSatusehatEncounter } from '../../../../../src/foundation/satusehat/index.ts';
import { SatusehatFailure } from '../../../../../src/foundation/satusehat/satusehat.client.ts';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    readSatusehatIdentity,
    readSatusehatVisit,
} from '../../../src/registration/visit/visit.satusehat.ts';
import {
    api as healthcareApi,
    createClinic,
    json,
    login,
} from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)(
    'SATUSEHAT Encounter dari pendaftaran',
    () => {
        if (!process.env.DB_HOST) return;
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('memetakan identitas, membuat job dari pendaftaran, dan merekonsiliasi POST tanpa duplikat', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Sandbox Uji',
            );
            const api = '/api/v1/satusehat';
            const workspace = await json<{
                auth: { membership: { id: string } };
            }>(await clinic.admin.get('/api/v1/shell'), 200);
            await pool`insert into security_role_duties (role_id, duty_code)
                select role_id, 'core.satusehat.manage' from role_assignments where membership_id = ${workspace.auth.membership.id}`;
            const unitScope = {
                legalEntityId: clinic.legalEntityId,
                unitId: clinic.unit,
            };
            const nurse = await login(
                pool,
                browser,
                clinic.tenantId,
                ['healthcare.examination.manage'],
                unitScope,
            );
            const viewer = await login(
                pool,
                browser,
                clinic.tenantId,
                ['core.satusehat.monitor'],
                unitScope,
            );
            const office = await login(pool, browser, clinic.tenantId, [
                'core.organization.manage',
            ]);
            const originalFetch = globalThis.fetch;
            let creates = 0;
            let updates = 0;
            let resumeUpdates = 0;
            let sandboxRequests = 0;
            let networkOffline = false;
            let revealEncounter = false;
            let encounter: Record<string, unknown> | undefined;
            const clinical: Record<string, unknown>[] = [];
            let rejectObservation = false;
            const otherOrganization = {
                resourceType: 'Organization',
                id: 'org-sandbox-lain',
                active: true,
            };
            const otherLocation = {
                resourceType: 'Location',
                id: 'loc-sandbox-lain',
                status: 'active',
                managingOrganization: {
                    reference: 'Organization/' + otherOrganization.id,
                },
            };
            let otherEncounter: Record<string, unknown> | undefined;
            const remoteId = 'encounter-sandbox-uji';
            const organization = {
                resourceType: 'Organization',
                id: 'org-sandbox-uji',
                active: true,
            };
            const location = {
                resourceType: 'Location',
                id: 'lokasi-sandbox-uji',
                status: 'active',
                managingOrganization: {
                    reference: 'Organization/' + organization.id,
                },
            };
            const patient = {
                resourceType: 'Patient',
                id: 'patient-sandbox-uji',
            };
            const practitioner = {
                resourceType: 'Practitioner',
                id: 'practitioner-sandbox-uji',
            };
            const condition = {
                resourceType: 'Condition',
                id: 'condition-sandbox-uji',
                encounter: { reference: 'Encounter/' + remoteId },
                subject: { reference: 'Patient/' + patient.id },
                code: {
                    coding: [
                        {
                            system: 'http://hl7.org/fhir/sid/icd-10',
                            code: 'J06.9',
                        },
                    ],
                },
            };
            globalThis.fetch = Object.assign(
                async (input: RequestInfo | URL, init?: RequestInit) => {
                    const url = new URL(
                        input instanceof Request ? input.url : input,
                    );
                    if (url.hostname !== 'api-satusehat-stg.dto.kemkes.go.id')
                        return originalFetch(input, init);
                    sandboxRequests++;
                    if (networkOffline)
                        throw new Error('Sandbox tidak terjangkau');
                    const { pathname } = url;
                    if (pathname.endsWith('/accesstoken')) {
                        expect(url.searchParams.get('grant_type')).toBe(
                            'client_credentials',
                        );
                        const secret = (init?.body as URLSearchParams).get(
                            'client_secret',
                        );
                        expect(['secret-uji', 'secret-lain']).toContain(
                            secret ?? '',
                        );
                        return Response.json({
                            access_token:
                                secret === 'secret-lain'
                                    ? 'token-lain'
                                    : 'token-uji',
                            expires_in: '900',
                        });
                    }
                    const authorization = new Headers(init?.headers).get(
                        'Authorization',
                    );
                    expect(['Bearer token-uji', 'Bearer token-lain']).toContain(
                        authorization ?? '',
                    );
                    if (pathname.endsWith('/Practitioner')) {
                        expect(url.searchParams.get('identifier')).toStartWith(
                            'https://fhir.kemkes.go.id/id/nik|',
                        );
                        return Response.json({
                            resourceType: 'Bundle',
                            type: 'searchset',
                            total: 1,
                            entry: [
                                {
                                    resource: {
                                        ...practitioner,
                                        id: 'wrong-ihs',
                                    },
                                },
                            ],
                        });
                    }
                    for (const data of [
                        organization,
                        otherOrganization,
                        location,
                        otherLocation,
                        patient,
                        practitioner,
                        condition,
                    ]) {
                        if (pathname.endsWith('/' + data.id)) {
                            if (
                                data === otherOrganization ||
                                data === otherLocation
                            )
                                expect(authorization).toBe('Bearer token-lain');
                            if (data === organization || data === location)
                                expect(authorization).toBe('Bearer token-uji');
                            return Response.json(data);
                        }
                    }
                    if (
                        init?.method === 'PUT' &&
                        pathname.includes('/Composition/')
                    ) {
                        const saved = clinical.find(
                            (row) => row.resourceType === 'Composition',
                        );
                        expect(saved).toBeDefined();
                        expect(pathname).toBe(
                            '/fhir-r4/v1/Composition/' + saved?.id,
                        );
                        if (!saved || typeof init.body !== 'string')
                            throw new Error(
                                'Resume yang diperbarui belum tersedia.',
                            );
                        const next = JSON.parse(init.body);
                        expect(next.id).toBe(saved.id);
                        Object.assign(saved, next);
                        resumeUpdates++;
                        return Response.json(saved);
                    }
                    if (
                        init?.method === 'POST' &&
                        pathname.endsWith('/Encounter')
                    ) {
                        if (typeof init.body !== 'string')
                            throw new Error('Payload FHIR harus berupa JSON.');
                        const body: Record<string, unknown> = JSON.parse(
                            init.body,
                        );
                        if (authorization === 'Bearer token-lain') {
                            expect(body.serviceProvider).toEqual({
                                reference:
                                    'Organization/' + otherOrganization.id,
                            });
                            otherEncounter = { ...body, id: 'encounter-lain' };
                            return Response.json(otherEncounter, {
                                status: 201,
                            });
                        }
                        creates++;
                        expect(body.serviceProvider).toEqual({
                            reference: 'Organization/' + organization.id,
                        });
                        encounter = { ...body, id: remoteId };
                        // SATUSEHAT menerima POST, tetapi koneksi putus sebelum Operations dapat membaca hasilnya.
                        throw new Error('simulasi jaringan putus');
                    }
                    if (
                        init?.method === 'GET' &&
                        pathname.endsWith('/Encounter')
                    ) {
                        expect(url.searchParams.get('subject')).toBe(
                            patient.id,
                        );
                        return Response.json({
                            resourceType: 'Bundle',
                            type: 'searchset',
                            total: revealEncounter ? 1 : 0,
                            entry: revealEncounter
                                ? [{ resource: encounter }]
                                : [],
                        });
                    }
                    if (
                        pathname.endsWith('/Encounter/' + remoteId) &&
                        encounter
                    ) {
                        if (init?.method === 'PUT') {
                            updates++;
                            if (typeof init.body !== 'string')
                                throw new Error(
                                    'Payload FHIR harus berupa JSON.',
                                );
                            encounter = JSON.parse(init.body);
                        }
                        return Response.json(encounter);
                    }
                    if (
                        init?.method === 'POST' &&
                        /\/(Observation|Composition|Condition)$/.test(pathname)
                    ) {
                        expect(authorization).toBe('Bearer token-uji');
                        if (typeof init.body !== 'string')
                            throw new Error(
                                'Payload klinis harus berupa JSON.',
                            );
                        if (pathname.endsWith('/Composition'))
                            expect(encounter?.status).toBe('finished');
                        const body: Record<string, unknown> = JSON.parse(
                            init.body,
                        );
                        if (
                            rejectObservation &&
                            pathname.endsWith('/Observation')
                        ) {
                            rejectObservation = false;
                            return Response.json(
                                {
                                    resourceType: 'OperationOutcome',
                                    issue: [
                                        {
                                            code: 'required',
                                            expression: ['Observation.issued'],
                                            diagnostics:
                                                'fixture payload pribadi (RuleNumber: 10296)',
                                        },
                                    ],
                                },
                                { status: 400 },
                            );
                        }
                        const created = {
                            ...body,
                            id:
                                pathname.endsWith('/Condition') &&
                                body.verificationStatus
                                    ? condition.id
                                    : `resource-${clinical.length + 1}`,
                        };
                        clinical.push(created);
                        return Response.json(created, { status: 201 });
                    }
                    throw new Error('Panggilan Sandbox tidak terduga');
                },
                originalFetch,
            );

            const reserved = await pool.reserve();
            const db = new Database(reserved, undefined, Bun.randomUUIDv7());
            const work = (
                deliveries?: Parameters<typeof processSatusehatEncounter>[4],
            ) =>
                processSatusehatEncounter(
                    db,
                    Buffer.alloc(32, 7),
                    readSatusehatVisit,
                    readSatusehatIdentity,
                    deliveries,
                );
            try {
                expect((await browser().get(api + '/settings')).status).toBe(
                    401,
                );
                expect((await office.get(api + '/settings')).status).toBe(403);
                expect((await office.get(api + '/encounters')).status).toBe(
                    403,
                );
                for (const monitor of [nurse, viewer]) {
                    expect(
                        await json(await monitor.get(api + '/encounters'), 200),
                    ).toMatchObject({ can_manage: false });
                    expect((await monitor.get(api + '/settings')).status).toBe(
                        403,
                    );
                    expect(
                        (await monitor.put(api + '/settings', {})).status,
                    ).toBe(403);
                    expect(
                        (await monitor.post(api + '/connection/test')).status,
                    ).toBe(403);
                    expect(
                        (
                            await monitor.post(
                                api + '/patients/' + clinic.patientId + '/ihs',
                            )
                        ).status,
                    ).toBe(403);
                }
                const settings = await json<{ data: Record<string, unknown> }>(
                    await clinic.admin.put(api + '/settings', {
                        organization_id: organization.id,
                        facility_id: clinic.unit,
                        client_id: 'client-uji',
                        client_secret: 'secret-uji',
                        enabled: true,
                    }),
                    200,
                );
                expect(settings.data).toEqual({
                    environment: 'sandbox',
                    organization_id: organization.id,
                    enabled: true,
                });
                const rows =
                    await pool`select secret_ciphertext from satusehat_connections where tenant_id = ${clinic.tenantId}`;
                expect(String(rows[0]?.secret_ciphertext)).not.toContain(
                    'secret-uji',
                );
                await json(
                    await clinic.admin.post(api + '/connection/test', {
                        facility_id: clinic.unit,
                    }),
                    200,
                );
                for (const room_id of [null, clinic.room]) {
                    await json(
                        await clinic.admin.put(api + '/locations', {
                            facility_id: clinic.unit,
                            section_id: clinic.dental,
                            room_id,
                            location_id: location.id,
                        }),
                        200,
                    );
                }
                const ambiguous = await json<{ data: { status: string } }>(
                    await clinic.admin.post(
                        api + '/practitioners/' + clinic.dentist + '/ihs',
                        { facility_id: clinic.unit },
                    ),
                    200,
                );
                expect(ambiguous.data.status).toBe('needs_verification');
                const verify = (
                    type: string,
                    local: string,
                    ihs: string,
                    facility = clinic.unit,
                ) =>
                    clinic.admin.post(api + '/' + type + '/' + local + '/ihs', {
                        ihs,
                        facility_id: facility,
                        confirm_fixture: true,
                    });
                await json(
                    await verify('patients', clinic.patientId, patient.id),
                    200,
                );
                await json(
                    await verify(
                        'practitioners',
                        clinic.dentist,
                        practitioner.id,
                    ),
                    200,
                );

                const types = await pool<
                    { id: string }[]
                >`select id from sim_m_tipe_pasien where tenant_id = ${clinic.tenantId} and kode = 'UMUM'`;
                const [patientType] = types;
                if (!patientType)
                    throw new Error('Tipe pasien umum fixture belum dibuat.');
                networkOffline = true;
                const requestsBeforeRegistration = sandboxRequests;
                const registered = await json<{
                    data: { id: string; destinations: [{ id: string }] };
                }>(
                    await clinic.admin.post(healthcareApi + '/visits', {
                        patient_id: clinic.patientId,
                        patient_type_id: patientType.id,
                        visit_condition: 'sakit',
                        section_id: clinic.dental,
                        practice_schedule_id: clinic.dentalSchedule,
                    }),
                    201,
                );
                const visit = {
                    visitId: registered.data.id,
                    destinationId: registered.data.destinations[0].id,
                };
                const path = api + '/encounters/' + visit.visitId;
                const status = async () =>
                    (
                        await json<{
                            data: {
                                state: string;
                                remote_id: string | null;
                                issue_code: string | null;
                                registration_number: string;
                            };
                        }>(await clinic.admin.get(path), 200)
                    ).data;
                const queued = await status();
                expect(queued.state).toBe('queued');
                expect(creates).toBe(0);
                expect(sandboxRequests).toBe(requestsBeforeRegistration);
                expect(await work()).toBe(true);
                expect(await status()).toMatchObject({
                    state: 'retry',
                    remote_id: null,
                    issue_code: 'service_unavailable',
                });
                expect(creates).toBe(0);
                const retryDue = () =>
                    pool`update satusehat_encounters set run_at = now()
                        where tenant_id = ${clinic.tenantId} and visit_id = ${visit.visitId}`;
                networkOffline = false;
                await retryDue();
                expect(await work()).toBe(true);
                expect(await status()).toMatchObject({
                    state: 'uncertain',
                    remote_id: null,
                });
                expect(encounter).toMatchObject({
                    resourceType: 'Encounter',
                    status: 'arrived',
                    class: { code: 'AMB' },
                    identifier: [
                        {
                            value: queued.registration_number,
                            system:
                                'http://sys-ids.kemkes.go.id/encounter/' +
                                organization.id,
                        },
                    ],
                    subject: { reference: 'Patient/' + patient.id },
                    participant: [
                        {
                            individual: {
                                reference: 'Practitioner/' + practitioner.id,
                            },
                        },
                    ],
                    location: [
                        { location: { reference: 'Location/' + location.id } },
                    ],
                });

                await retryDue();
                await work();
                expect(await status()).toMatchObject({
                    state: 'uncertain',
                    issue_code: 'reconciliation_required',
                });
                expect(creates).toBe(1);
                revealEncounter = true;
                networkOffline = true;
                const requestsBeforeExam = sandboxRequests;
                await json(await clinic.start(visit.destinationId), 200);
                expect(sandboxRequests).toBe(requestsBeforeExam);
                networkOffline = false;
                await work();
                expect(await status()).toMatchObject({
                    state: 'sent',
                    remote_id: remoteId,
                });
                expect(encounter).toMatchObject({
                    id: remoteId,
                    status: 'in-progress',
                });

                const meta = await json<{
                    diagnosis_types: [{ id: string }];
                    diagnosis_cases: [{ id: string }];
                }>(
                    await clinic.admin.get(
                        healthcareApi + '/examination/medical-record/metadata',
                    ),
                    200,
                );
                const icd = await json<{ data: { id: string } }>(
                    await clinic.admin.post(healthcareApi + '/icd10', {
                        code: 'J06.9',
                        name: 'ISPA uji',
                    }),
                    201,
                );
                const shell = await json<{ auth: { user: { id: string } } }>(
                    await clinic.admin.get('/api/v1/shell'),
                    200,
                );
                await pool`update sim_m_nakes set user_id = ${shell.auth.user.id} where id = ${clinic.dentist}`;
                const record = await clinic.show(visit.destinationId);
                await json(
                    await clinic.save(visit.destinationId, {
                        anamnesis: {
                            ...(record.data.anamnesis as object),
                            doctor_id: clinic.dentist,
                        },
                        diagnoses: [
                            {
                                icd10_id: icd.data.id,
                                type_id: meta.diagnosis_types[0].id,
                                case_id: meta.diagnosis_cases[0].id,
                                doctor_id: clinic.dentist,
                                nurse_id: null,
                            },
                        ],
                    }),
                    200,
                );
                await json(await clinic.finish(visit.destinationId), 200);
                await work();
                expect(await status()).toMatchObject({
                    state: 'blocked',
                    issue_code: 'condition_mapping_required',
                    remote_id: remoteId,
                });
                for (const code of [
                    {
                        source_kind: 'diagnosis',
                        source_value: 'J06.9',
                        snomed_code: '54150009',
                        snomed_display: 'Upper respiratory infection',
                    },
                    {
                        source_kind: 'consciousness',
                        source_value: 'COMPOS MENTIS',
                        snomed_code: '248234008',
                        snomed_display: 'Mentally alert',
                    },
                ])
                    await json(
                        await clinic.admin.put(api + '/outpatient-codes', {
                            ...code,
                            facility_id: clinic.unit,
                        }),
                        200,
                    );
                rejectObservation = true;
                await json(await clinic.admin.post(path + '/retry'), 202);
                await work();
                const denied = await json(await nurse.get(path), 200);
                expect(denied).toMatchObject({
                    data: {
                        state: 'blocked',
                        issue_code: 'remote_validation_required',
                        issue_field: 'Observation.issued',
                        issue_rule: '10296',
                        http_status: 400,
                        issue_resource_key: expect.stringMatching(/^vital-/),
                    },
                    resources: expect.arrayContaining([
                        expect.objectContaining({ remote_id: condition.id }),
                    ]),
                });
                expect(JSON.stringify(denied)).not.toContain(
                    'fixture payload pribadi',
                );
                expect((await nurse.post(path + '/retry')).status).toBe(403);
                expect(
                    (
                        await nurse.post(path + '/reconcile', {
                            remote_id: remoteId,
                        })
                    ).status,
                ).toBe(403);
                expect((await viewer.get(path)).status).toBe(200);
                await json(await clinic.admin.post(path + '/retry'), 202);
                await work();
                expect(encounter).toMatchObject({
                    id: remoteId,
                    status: 'finished',
                    period: { end: expect.any(String) },
                    diagnosis: [
                        {
                            condition: {
                                reference: 'Condition/' + condition.id,
                            },
                            rank: 1,
                        },
                    ],
                    length: { code: 'min' },
                });
                expect(await status()).toMatchObject({
                    state: 'sent',
                    remote_id: remoteId,
                });
                expect(creates).toBe(1);
                expect(updates).toBe(2);
                expect(
                    clinical.find((row) => row.resourceType === 'Observation'),
                ).toMatchObject({
                    issued: expect.any(String),
                    effectiveDateTime: expect.any(String),
                });
                expect(
                    clinical.find((row) => row.resourceType === 'Composition'),
                ).toMatchObject({
                    status: 'final',
                    encounter: { reference: 'Encounter/' + remoteId },
                });
                expect(
                    clinical.filter((row) => row.resourceType === 'Condition'),
                ).toHaveLength(1);
                expect(await work()).toBe(false);

                await pool`update satusehat_encounters set state = 'queued', run_at = now()
                    where tenant_id = ${clinic.tenantId} and visit_id = ${visit.visitId}`;
                await work([
                    async () => {
                        throw new SatusehatFailure('medication_kfa_required');
                    },
                    async () => {
                        throw new SatusehatFailure(
                            'clinical_reconciliation_required',
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            true,
                        );
                    },
                ]);
                expect(await status()).toMatchObject({
                    state: 'uncertain',
                    issue_code: 'clinical_reconciliation_required',
                });
                expect(resumeUpdates).toBe(0);
                const confirmed = [
                    {
                        section: 'pharmacy',
                        reference: 'MedicationRequest/resep-fhir',
                    },
                    {
                        section: 'pharmacy',
                        reference: 'MedicationDispense/serah-fhir',
                    },
                    {
                        section: 'laboratory',
                        reference: 'DiagnosticReport/lab-fhir',
                    },
                ] as const;
                await retryDue();
                expect(await work([async () => confirmed])).toBe(true);
                expect(await status()).toMatchObject({ state: 'sent' });
                expect(creates).toBe(1);
                const resumes = clinical.filter(
                    (row) => row.resourceType === 'Composition',
                );
                expect(resumes).toHaveLength(1);
                expect(resumeUpdates).toBe(1);
                expect(resumes[0]).toMatchObject({
                    section: expect.arrayContaining([
                        expect.objectContaining({
                            code: {
                                coding: [
                                    expect.objectContaining({
                                        code: 'TK000013',
                                    }),
                                ],
                            },
                            section: [
                                expect.objectContaining({
                                    entry: [
                                        {
                                            reference:
                                                'MedicationDispense/serah-fhir',
                                        },
                                        {
                                            reference:
                                                'MedicationRequest/resep-fhir',
                                        },
                                    ],
                                }),
                            ],
                        }),
                        expect.objectContaining({
                            code: {
                                coding: [
                                    expect.objectContaining({
                                        code: 'TK000009',
                                    }),
                                ],
                            },
                            section: [
                                expect.objectContaining({
                                    entry: [
                                        {
                                            reference:
                                                'DiagnosticReport/lab-fhir',
                                        },
                                    ],
                                }),
                            ],
                        }),
                    ]),
                });
                await pool`update satusehat_encounters set state = 'queued', run_at = now()
                    where tenant_id = ${clinic.tenantId} and visit_id = ${visit.visitId}`;
                expect(await work([async () => confirmed])).toBe(true);
                expect(resumeUpdates).toBe(1);

                await json(
                    await clinic.save(visit.destinationId, {
                        anamnesis: {
                            doctor_id: clinic.dentist,
                            chief_complaint: 'Demam',
                            illness_days: 3,
                        },
                    }),
                    200,
                );
                await pool`insert into sim_tr_pemeriksaan_keluhan_snomed
                    (tenant_id, pemeriksaan_id, source_field, source_span, term_id,
                     assertion, status, snomed_code, snomed_display, method)
                    select tenant_id, id, 'chief_complaint', 'Demam', 'Fever',
                           'present', 'matched', '386661006', 'Fever', 'manual_clinician'
                    from sim_tr_pemeriksaan where tenant_id = ${clinic.tenantId}
                    and tujuan_id = ${visit.destinationId} and deleted_at is null`;
                expect(await work([async () => confirmed])).toBe(true);
                expect(await status()).toMatchObject({ state: 'sent' });
                expect(clinical).toContainEqual(
                    expect.objectContaining({
                        resourceType: 'Condition',
                        encounter: { reference: 'Encounter/' + remoteId },
                        code: {
                            text: 'Demam',
                            coding: [
                                {
                                    system: 'http://snomed.info/sct',
                                    code: '386661006',
                                    display: 'Fever',
                                },
                            ],
                        },
                        onsetString: '3 hari',
                    }),
                );

                const session = await json<{ data: { id: string } }>(
                    await clinic.admin.post(
                        healthcareApi + '/practice-sessions',
                        {
                            name: 'Sepanjang hari',
                            start_time: '00:00',
                            end_time: '23:59',
                        },
                    ),
                    201,
                );
                const schedule = await json<{ data: { id: string } }>(
                    await clinic.admin.post(
                        healthcareApi + '/practice-schedules',
                        {
                            section_id: clinic.otherSection,
                            date: clinic.today,
                            practitioner_id: clinic.dentist,
                            session_id: session.data.id,
                            capacity: null,
                        },
                    ),
                    201,
                );
                const later = await json<{ data: { id: string } }>(
                    await clinic.admin.post(healthcareApi + '/visits', {
                        patient_id: clinic.patientId,
                        patient_type_id: patientType.id,
                        visit_condition: 'sakit',
                        section_id: clinic.otherSection,
                        practice_schedule_id: schedule.data.id,
                    }),
                    201,
                );
                const otherPath = api + '/encounters/' + later.data.id;
                expect((await nurse.get(otherPath)).status).toBe(404);
                expect((await viewer.get(otherPath)).status).toBe(404);
                expect(
                    await json(await clinic.admin.get(otherPath), 200),
                ).toMatchObject({
                    data: {
                        state: 'blocked',
                        facility_id: null,
                        issue_code: 'facility_mapping_required',
                    },
                });
                expect(await work()).toBe(false);

                await json(
                    await clinic.admin.put(api + '/settings', {
                        facility_id: clinic.otherUnit,
                        organization_id: otherOrganization.id,
                        client_id: 'client-lain',
                        client_secret: 'secret-lain',
                        enabled: true,
                    }),
                    200,
                );
                await json(
                    await clinic.admin.put(api + '/locations', {
                        facility_id: clinic.otherUnit,
                        section_id: clinic.otherSection,
                        location_id: otherLocation.id,
                    }),
                    200,
                );
                await json(
                    await verify(
                        'patients',
                        clinic.patientId,
                        patient.id,
                        clinic.otherUnit,
                    ),
                    200,
                );
                await json(
                    await verify(
                        'practitioners',
                        clinic.dentist,
                        practitioner.id,
                        clinic.otherUnit,
                    ),
                    200,
                );

                await json(await clinic.admin.post(otherPath + '/retry'), 202);
                expect(
                    await json(await clinic.admin.get(otherPath), 200),
                ).toMatchObject({ data: { facility_id: clinic.otherUnit } });
                await work();
                expect(
                    await json(await clinic.admin.get(otherPath), 200),
                ).toMatchObject({
                    data: { state: 'sent', remote_id: 'encounter-lain' },
                });
                expect(otherEncounter).toMatchObject({
                    serviceProvider: {
                        reference: 'Organization/' + otherOrganization.id,
                    },
                });
            } finally {
                reserved.release();
                globalThis.fetch = originalFetch;
            }
        }, 30_000);
    },
);
