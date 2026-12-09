import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { SatusehatClient } from '../../../../../src/foundation/satusehat/satusehat.client.ts';
import {
    publishSatusehatCarePlans,
    type CarePlanSanitizer,
} from '../../../../../src/foundation/satusehat/satusehat.care-plan.ts';
import {
    outpatientFacts,
    publishOutpatientSummary,
    type ClinicalContext,
} from '../../../../../src/foundation/satusehat/satusehat.outpatient.ts';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import { readSatusehatCarePlans } from '../../../src/examination/medical-record/medical-record.care-plan.satusehat.ts';
import { readSatusehatVisit } from '../../../src/registration/visit/visit.satusehat.ts';
import { api, createClinic, json } from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)(
    'rencana rawat dan instruksi keperawatan untuk SATUSEHAT',
    () => {
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('mengirim CarePlan apa adanya tanpa LLM, dan menyaring/merapikan lewat LLM saat tersedia', async () => {
            const clinic = await createClinic(pool, browser, 'Klinik CarePlan');
            const { tenantId, legalEntityId, unit } = clinic;
            const scope = { tenantId, legalEntityId, facilityId: unit };

            const shell = await json<{ auth: { user: { id: string } } }>(
                await clinic.admin.get('/api/v1/shell'),
                200,
            );
            await pool`update sim_m_nakes set user_id = ${shell.auth.user.id}
                where tenant_id = ${tenantId} and id = ${clinic.doctor}`;

            const icd = await json<{ data: { id: string } }>(
                await clinic.admin.post(api + '/icd10', {
                    code: 'J06.9',
                    name: 'Acute upper respiratory infection, unspecified',
                }),
                201,
            );
            const meta = await json<{
                diagnosis_types: { id: string }[];
                diagnosis_cases: { id: string }[];
            }>(
                await clinic.admin.get(
                    api + '/examination/medical-record/metadata',
                ),
                200,
            );
            await pool`insert into satusehat_connections
                (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
                values (${tenantId}, ${legalEntityId}, ${unit}, 'org-careplan-fixture', 'client-cp', 'secret-cp')`;
            await pool`insert into satusehat_diagnosis_codes
                (tenant_id, legal_entity_id, facility_id, source_kind, source_value, snomed_code, snomed_display)
                values
                    (${tenantId}, ${legalEntityId}, ${unit}, 'diagnosis', 'J06.9', '54150009', 'Upper respiratory infection'),
                    (${tenantId}, ${legalEntityId}, ${unit}, 'consciousness', 'compos mentis', '248234008', 'Mentally alert')`;

            const visit = await clinic.visit();
            await json(await clinic.start(visit.destinationId), 200);
            await json(await clinic.examineBy(visit.destinationId), 200);
            const current = await clinic.show(visit.destinationId);
            await json(
                await clinic.save(visit.destinationId, {
                    anamnesis: {
                        ...z
                            .record(z.string(), z.unknown())
                            .parse(current.data.anamnesis),
                        doctor_id: clinic.doctor,
                        chief_complaint: 'Demam',
                    },
                    diagnoses: [
                        {
                            icd10_id: icd.data.id,
                            type_id: meta.diagnosis_types[0]!.id,
                            case_id: meta.diagnosis_cases[0]!.id,
                            doctor_id: clinic.doctor,
                            nurse_id: null,
                        },
                    ],
                    other: {
                        plan: 'rawat jalan',
                        nursing_care_description: 'Nyeri akut',
                        nursing_actions: 'Kompres hangat dan pantau suhu',
                    },
                }),
                200,
            );
            await pool`insert into sim_tr_pemeriksaan_keluhan_snomed
                (tenant_id, pemeriksaan_id, source_field, source_span, term_id,
                 assertion, status, snomed_code, snomed_display, method)
                select tenant_id, id, 'chief_complaint', 'Demam', 'Demam',
                       'present', 'matched', '386661006', 'Fever', 'manual_clinician'
                from sim_tr_pemeriksaan where tenant_id = ${tenantId} and tujuan_id = ${visit.destinationId} and deleted_at is null`;
            await pool`update sim_tr_pemeriksaan set perawat_id = ${clinic.nurse}
                where tenant_id = ${tenantId} and tujuan_id = ${visit.destinationId} and deleted_at is null`;
            await json(await clinic.finish(visit.destinationId), 200);

            const bodySchema = z.record(z.string(), z.unknown());
            const writes: {
                method: string;
                path: string;
                payload: Record<string, unknown>;
            }[] = [];
            let seq = 0;
            const transport = Object.assign(
                async (input: RequestInfo | URL, request?: RequestInit) => {
                    const url = new URL(
                        input instanceof Request ? input.url : input,
                    );
                    if (url.pathname.endsWith('/accesstoken')) {
                        return Response.json({
                            access_token: 'tok-cp',
                            expires_in: 3600,
                        });
                    }
                    const payload = bodySchema.parse(
                        JSON.parse(String(request?.body ?? '{}')),
                    );
                    const id =
                        typeof payload.id === 'string'
                            ? payload.id
                            : `cp-remote-${++seq}`;
                    writes.push({
                        method: request?.method ?? '',
                        path: url.pathname,
                        payload,
                    });
                    return Response.json({ ...payload, id }, { status: 201 });
                },
                { preconnect: fetch.preconnect },
            );

            const connection = await pool.reserve();
            try {
                const db = new Database(
                    connection,
                    undefined,
                    'fixture-careplan',
                );
                const visitSrc = await readSatusehatVisit(
                    db,
                    scope,
                    visit.visitId,
                );
                expect(visitSrc).toBeDefined();

                expect(
                    await readSatusehatCarePlans(
                        db,
                        { ...scope, legalEntityId: Bun.randomUUIDv7() },
                        visit.visitId,
                    ),
                ).toEqual([]);

                const context: ClinicalContext = {
                    db,
                    scope,
                    visit: visitSrc!,
                    organizationId: 'org-careplan-fixture',
                    encounterId: 'enc-cp-1',
                    patientIhs: 'P-CP-UJI',
                    client: new SatusehatClient(
                        'client-cp',
                        'secret-cp',
                        transport,
                    ),
                    practitioner: async (id) =>
                        id === clinic.nurse ? 'N-CP-PRW' : 'N-CP-UJI',
                };

                const refsWithoutAi = await publishSatusehatCarePlans(
                    context,
                    readSatusehatCarePlans,
                    async () => null,
                );
                expect(refsWithoutAi).toHaveLength(2);

                const refsWhenAiThrows = await publishSatusehatCarePlans(
                    context,
                    readSatusehatCarePlans,
                    async () => {
                        throw new Error('AI unavailable');
                    },
                );
                expect(refsWhenAiThrows).toEqual(refsWithoutAi);

                const carePlans = writes
                    .filter((w) => w.payload.resourceType === 'CarePlan')
                    .map((w) => w.payload);
                expect(carePlans).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            resourceType: 'CarePlan',
                            intent: 'plan',
                            status: 'active',
                            title: 'Rencana Rawat Pasien',
                            description: 'rawat jalan',
                            author: { reference: 'Practitioner/N-CP-UJI' },
                        }),
                        expect.objectContaining({
                            resourceType: 'CarePlan',
                            intent: 'order',
                            status: 'completed',
                            title: 'Instruksi Medik dan Keperawatan',
                            description:
                                'Nyeri akut\nKompres hangat dan pantau suhu',
                            author: { reference: 'Practitioner/N-CP-PRW' },
                        }),
                    ]),
                );

                const facts = await outpatientFacts(
                    context,
                    async () => 'cond-j069',
                );
                await publishOutpatientSummary(context, facts, refsWithoutAi);
                const composition = writes.find(
                    (w) => w.payload.resourceType === 'Composition',
                )?.payload;
                expect(composition).toMatchObject({
                    section: expect.arrayContaining([
                        expect.objectContaining({
                            title: 'Perencanaan Perawatan',
                            code: {
                                coding: [
                                    {
                                        system: 'http://loinc.org',
                                        code: '18776-5',
                                    },
                                ],
                            },
                            entry: refsWithoutAi.map((r) => ({
                                reference: r.reference,
                            })),
                        }),
                    ]),
                });

                const writesBeforeAi = writes.length;
                const aiSanitizer: CarePlanSanitizer = async ({
                    kind,
                    text,
                }) => {
                    if (kind === 'plan' && text === 'rawat jalan') {
                        return { skip: true, description: '' };
                    }
                    return {
                        skip: false,
                        description:
                            'Penanganan nyeri akut melalui kompres hangat dan pemantauan suhu berkala',
                    };
                };
                const refsWithAi = await publishSatusehatCarePlans(
                    context,
                    readSatusehatCarePlans,
                    aiSanitizer,
                );
                expect(refsWithAi).toEqual([refsWithoutAi[1]!]);
                const aiWrite = writes.slice(writesBeforeAi);
                expect(aiWrite).toHaveLength(1);
                expect(aiWrite[0]).toMatchObject({
                    method: 'PUT',
                    payload: {
                        resourceType: 'CarePlan',
                        description:
                            'Penanganan nyeri akut melalui kompres hangat dan pemantauan suhu berkala',
                    },
                });
            } finally {
                connection.release();
            }
        });
    },
);
