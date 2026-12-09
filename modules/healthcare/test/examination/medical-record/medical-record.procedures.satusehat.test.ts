import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { SatusehatClient } from '../../../../../src/foundation/satusehat/satusehat.client.ts';
import {
    outpatientFacts,
    publishOutpatientSummary,
    type ClinicalContext,
} from '../../../../../src/foundation/satusehat/satusehat.outpatient.ts';
import { publishSatusehatProcedures } from '../../../../../src/foundation/satusehat/satusehat.procedure.ts';
import { Database } from '../../../../../src/platform/database/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import { readSatusehatProcedures } from '../../../src/examination/medical-record/medical-record.procedures.satusehat.ts';
import { readSatusehatVisit } from '../../../src/registration/visit/visit.satusehat.ts';
import { api, createClinic, json } from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)(
    'tindakan dan edukasi untuk SATUSEHAT',
    () => {
        const { pool, browser, close } = operationsTestApp();
        afterAll(close);

        test('mengirim Procedure ICD-9-CM dan edukasi SNOMED CT serta merujuknya di Composition', async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Tindakan Uji',
            );
            const scope = {
                tenantId: clinic.tenantId,
                legalEntityId: clinic.legalEntityId,
                facilityId: clinic.unit,
            };
            const organizationId = 'organizations-fixture-procedure';
            await pool`insert into satusehat_connections
                (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext)
                values (${scope.tenantId}, ${scope.legalEntityId}, ${scope.facilityId},
                    ${organizationId}, 'unused-fixture', 'unused-fixture')`;

            const icd = await json<{ data: { id: string } }>(
                await clinic.admin.post(api + '/icd10', {
                    code: 'J06.9',
                    name: 'Acute upper respiratory infection, unspecified',
                }),
                201,
            );
            const codedProc = await json<{ data: { id: string } }>(
                await clinic.admin.post(api + '/procedures', {
                    code: 'T-NEB',
                    name: 'Nebulisasi',
                }),
                201,
            );
            const billingProc = await json<{ data: { id: string } }>(
                await clinic.admin.post(api + '/procedures', {
                    code: 'T-ADM',
                    name: 'Administrasi poli',
                }),
                201,
            );
            await pool`update sim_m_tindakan set kode_icd9cm = '93.96'
                where tenant_id = ${scope.tenantId} and id = ${codedProc.data.id}`;

            await pool`insert into satusehat_diagnosis_codes
                (tenant_id, legal_entity_id, facility_id, source_kind, source_value, snomed_code, snomed_display)
                values
                    (${scope.tenantId}, ${scope.legalEntityId}, ${scope.facilityId},
                     'diagnosis', 'J06.9', '54150009', 'Upper respiratory infection'),
                    (${scope.tenantId}, ${scope.legalEntityId}, ${scope.facilityId},
                     'consciousness', 'compos mentis', '248234008', 'Mentally alert')`;

            const meta = await json<{
                diagnosis_types: { id: string }[];
                diagnosis_cases: { id: string }[];
            }>(
                await clinic.admin.get(
                    api + '/examination/medical-record/metadata',
                ),
                200,
            );
            const [diagnosisType] = meta.diagnosis_types;
            const [diagnosisCase] = meta.diagnosis_cases;
            if (!diagnosisType || !diagnosisCase)
                throw new Error('Metadata diagnosa tidak lengkap.');

            const shell = await json<{ auth: { user: { id: string } } }>(
                await clinic.admin.get('/api/v1/shell'),
                200,
            );
            await pool`update sim_m_nakes set user_id = ${shell.auth.user.id}
                where tenant_id = ${scope.tenantId} and id = ${clinic.doctor}`;

            const { visitId, destinationId } = await clinic.visit();
            await json(await clinic.start(destinationId), 200);
            await json(await clinic.examineBy(destinationId), 200);
            await json(
                await clinic.save(destinationId, {
                    diagnoses: [
                        {
                            icd10_id: icd.data.id,
                            type_id: diagnosisType.id,
                            case_id: diagnosisCase.id,
                            doctor_id: clinic.doctor,
                            nurse_id: null,
                        },
                    ],
                    procedures: [
                        {
                            procedure_id: codedProc.data.id,
                            quantity: 1,
                            doctor_id: clinic.doctor,
                            diagnosis_icd10_id: icd.data.id,
                        },
                        {
                            procedure_id: billingProc.data.id,
                            quantity: 1,
                            doctor_id: clinic.doctor,
                        },
                    ],
                    other: {
                        education: 'Edukasi minum air hangat dan istirahat',
                    },
                }),
                200,
            );
            await pool`
                insert into sim_tr_pemeriksaan_domain_snomed
                (tenant_id, pemeriksaan_id, domain, source_field, sort_order, source_span,
                 term_id, assertion, status, snomed_code, snomed_display, method)
                select tenant_id, id, 'education', 'education', 1,
                       'istirahat dan minum air', 'Edukasi istirahat', 'present',
                       'matched', '171044003', 'Dietary education', 'manual_clinician'
                from sim_tr_pemeriksaan
                where tenant_id = ${scope.tenantId} and tujuan_id = ${destinationId} and deleted_at is null`;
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
                    encounterId: 'encounter-proc',
                    organizationId,
                    patientIhs: 'patient-proc',
                    client: new SatusehatClient(
                        'synthetic',
                        'synthetic',
                        transport,
                    ),
                    practitioner: async () => 'practitioner-proc',
                };

                const facts = await outpatientFacts(
                    context,
                    async () => undefined,
                );
                const refs = await publishSatusehatProcedures(
                    context,
                    readSatusehatProcedures,
                );
                await publishOutpatientSummary(context, facts, refs);

                expect(refs).toHaveLength(2);
                const [procRef, eduRef] = refs;
                expect(procRef?.section).toBe('procedure');
                expect(procRef?.reference).toMatch(/^Procedure\/Procedure-/);
                expect(eduRef?.section).toBe('education');
                expect(eduRef?.reference).toMatch(/^Procedure\/Procedure-/);

                const procedures = captured.filter(
                    (row) => row.resourceType === 'Procedure',
                );
                expect(procedures).toMatchObject([
                    {
                        resourceType: 'Procedure',
                        status: 'completed',
                        code: {
                            coding: [
                                {
                                    system: 'http://hl7.org/fhir/sid/icd-9-cm',
                                    code: '93.96',
                                    display: 'Nebulisasi',
                                },
                            ],
                        },
                        performer: [
                            {
                                actor: {
                                    reference: 'Practitioner/practitioner-proc',
                                },
                            },
                        ],
                        performedPeriod: { start: expect.any(String) },
                        reasonReference: [
                            { reference: 'Condition/' + facts.diagnoses[0] },
                        ],
                    },
                    {
                        resourceType: 'Procedure',
                        status: 'completed',
                        category: { coding: [{ code: '409073007' }] },
                        code: {
                            coding: [
                                {
                                    system: 'http://snomed.info/sct',
                                    code: '171044003',
                                },
                            ],
                        },
                    },
                ]);
                const summary = captured.find(
                    (row) => row.resourceType === 'Composition',
                );
                const sections = z
                    .array(z.record(z.string(), z.unknown()))
                    .parse(summary?.section);
                expect(
                    sections.find((item) => item.title === 'Tindakan'),
                ).toMatchObject({
                    code: {
                        coding: [{ code: 'TK000005' }],
                    },
                    entry: [{ reference: procRef?.reference }],
                });
                expect(
                    sections.find((item) => item.title === 'Edukasi'),
                ).toMatchObject({
                    code: {
                        coding: [{ code: '34895-3' }],
                    },
                    entry: [{ reference: eduRef?.reference }],
                });

                expect(
                    await readSatusehatProcedures(
                        db,
                        { ...scope, legalEntityId: Bun.randomUUIDv7() },
                        visitId,
                    ),
                ).toEqual({ performed: [], educations: [] });
            } finally {
                connection.release();
            }
        });
    },
);
