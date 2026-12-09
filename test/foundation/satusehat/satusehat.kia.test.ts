import { describe, expect, test } from 'bun:test';
import postgres from 'postgres';
import { z } from 'zod';
import { fetchRemoteSatusehatAllergies } from '../../../src/foundation/satusehat/satusehat.allergy.ts';
import {
    SatusehatClient,
    SatusehatFailure,
} from '../../../src/foundation/satusehat/satusehat.client.ts';
import {
    kiaSatusehatSchema,
    publishSatusehatKia,
    readVisitEpisodeOfCareIds,
    type KiaSatusehatSource,
} from '../../../src/foundation/satusehat/satusehat.kia.ts';
import type { ClinicalContext } from '../../../src/foundation/satusehat/satusehat.outpatient.ts';
import { Database, type Bind } from '../../../src/platform/database/index.ts';

const uuid = () => Bun.randomUUIDv7();
const tenantId = uuid();
const legalEntityId = uuid();
const facilityId = uuid();
const visitId = uuid();
const patientId = uuid();
const practitionerId = uuid();
const organizationId = 'org-kia-fixture';
const otherOrganizationId = 'org-other-fixture';
const patientIhs = 'P-IHS-KIA-001';
const encounterId = 'enc-kia-fixture';
const timestamp = '2026-11-16T03:00:00Z';

type EpisodeRow = {
    program_type: 'ANC' | 'PNC';
    local_episode_id: string;
    patient_id: string;
    remote_id: string | null;
    status: 'active' | 'finished' | 'cancelled';
    period_start: string;
    period_end: string | null;
    payload_hash: string | null;
    create_pending: boolean;
};

type ClinicalRow = {
    visit_id: string;
    resource_key: string;
    remote_id: string | null;
    payload_hash: string | null;
    create_pending: boolean;
};

type RecordedRequest = {
    method: string;
    path: string;
    query: string;
    contentType: string | null;
    body?: unknown;
};

type RemoteRecord = {
    resourceType: string;
    id: string;
    status?: string;
    patient?: { reference: string };
    managingOrganization?: { reference: string };
    period?: { start?: string; end?: string };
    statusHistory?: {
        status: string;
        period: { start?: string; end?: string };
    }[];
    [key: string]: unknown;
};

const dummySql = Object.assign(postgres({ host: '127.0.0.1', port: 1 }), {
    release() {},
});

const patchOpSchema = z.array(
    z.object({
        op: z.enum(['add', 'replace', 'remove']),
        path: z.string(),
        value: z.unknown().optional(),
    }),
);

function applyJsonPatch(
    record: RemoteRecord,
    ops: z.infer<typeof patchOpSchema>,
): RemoteRecord {
    const next: RemoteRecord = structuredClone(record);
    for (const op of ops) {
        if (op.path === '/status' && typeof op.value === 'string') {
            next.status = op.value;
            continue;
        }
        if (op.path === '/period/end' && typeof op.value === 'string') {
            next.period = { ...(next.period ?? {}), end: op.value };
            continue;
        }
        if (op.path === '/period' && typeof op.value === 'object' && op.value) {
            const periodParsed = z
                .object({
                    start: z.string().optional(),
                    end: z.string().optional(),
                })
                .safeParse(op.value);
            if (periodParsed.success) next.period = periodParsed.data;
            continue;
        }
        const historyEndMatch = /^\/statusHistory\/(\d+)\/period\/end$/.exec(
            op.path,
        );
        if (historyEndMatch && typeof op.value === 'string') {
            const index = Number(historyEndMatch[1]);
            const entry = next.statusHistory?.[index];
            if (entry) {
                entry.period = { ...entry.period, end: op.value };
            }
            continue;
        }
        if (op.path === '/statusHistory/-' && op.value) {
            const entryParsed = z
                .object({
                    status: z.string(),
                    period: z.object({
                        start: z.string().optional(),
                        end: z.string().optional(),
                    }),
                })
                .safeParse(op.value);
            if (entryParsed.success) {
                next.statusHistory = [
                    ...(next.statusHistory ?? []),
                    entryParsed.data,
                ];
            }
        }
    }
    return next;
}

class FakeKiaDatabase extends Database {
    readonly episodes = new Map<string, EpisodeRow>();
    readonly clinical = new Map<string, ClinicalRow>();

    constructor() {
        super(dummySql, undefined, 'test-kia');
    }

    private episodeKey(programType: string, localEpisodeId: string) {
        return `${programType}:${localEpisodeId}`;
    }

    private clinicalKey(visit: string, resourceKey: string) {
        return `${visit}:${resourceKey}`;
    }

    override async rows<S extends z.ZodType>(
        schema: S,
        query: string,
        parameters: Bind[] = [],
    ): Promise<z.output<S>[]> {
        if (query.includes('from satusehat_episodes_of_care e')) {
            const targetVisit = String(parameters[3] ?? '');
            const matched: { remote_id: string }[] = [];
            for (const row of this.episodes.values()) {
                if (!row.remote_id) continue;
                const key = `kia-episode-${row.program_type.toLowerCase()}-${row.local_episode_id}`;
                const linked = this.clinical.get(
                    this.clinicalKey(targetVisit, key),
                );
                if (linked) matched.push({ remote_id: row.remote_id });
            }
            matched.sort((a, b) => a.remote_id.localeCompare(b.remote_id));
            return z.array(schema).parse(matched);
        }

        if (query.includes('from satusehat_episodes_of_care')) {
            const localIds = new Set(
                parameters.slice(3).map((value) => String(value)),
            );
            const matched: { remote_id: string }[] = [];
            for (const row of this.episodes.values()) {
                if (row.remote_id && localIds.has(row.local_episode_id)) {
                    matched.push({ remote_id: row.remote_id });
                }
            }
            matched.sort((a, b) => a.remote_id.localeCompare(b.remote_id));
            return z.array(schema).parse(matched);
        }

        return z.array(schema).parse([]);
    }

    override async one<S extends z.ZodType>(
        schema: S,
        query: string,
        parameters: Bind[] = [],
    ): Promise<z.output<S> | undefined> {
        if (query.includes('from satusehat_episodes_of_care')) {
            const programType = String(parameters[3] ?? '');
            const localEpisodeId = String(parameters[4] ?? '');
            const found = this.episodes.get(
                this.episodeKey(programType, localEpisodeId),
            );
            return found ? schema.parse(found) : undefined;
        }
        if (query.includes('from satusehat_clinical_resources')) {
            const visit = String(parameters[2] ?? '');
            const resourceKey = String(parameters[3] ?? '');
            const found = this.clinical.get(
                this.clinicalKey(visit, resourceKey),
            );
            return found ? schema.parse(found) : undefined;
        }
        return undefined;
    }

    override async execute(
        query: string,
        parameters: Bind[] = [],
    ): Promise<number> {
        if (query.includes('into satusehat_episodes_of_care')) {
            const programType = parameters[3] === 'PNC' ? 'PNC' : 'ANC';
            const localEpisodeId = String(parameters[4] ?? '');
            const key = this.episodeKey(programType, localEpisodeId);
            const existing = this.episodes.get(key);
            if (parameters.length >= 9) {
                this.episodes.set(key, {
                    program_type: programType,
                    local_episode_id: localEpisodeId,
                    patient_id: String(parameters[5] ?? ''),
                    remote_id: String(parameters[6] ?? ''),
                    status: 'active',
                    period_start: String(parameters[7] ?? ''),
                    period_end: existing?.period_end ?? null,
                    payload_hash: String(parameters[8] ?? ''),
                    create_pending: false,
                });
            } else {
                this.episodes.set(key, {
                    program_type: programType,
                    local_episode_id: localEpisodeId,
                    patient_id:
                        existing?.patient_id ?? String(parameters[5] ?? ''),
                    remote_id: existing?.remote_id ?? null,
                    status: existing?.status ?? 'active',
                    period_start:
                        existing?.period_start ?? String(parameters[6] ?? ''),
                    period_end: existing?.period_end ?? null,
                    payload_hash: existing?.payload_hash ?? null,
                    create_pending: true,
                });
            }
            return 1;
        }

        if (query.includes('update satusehat_episodes_of_care')) {
            const programType = parameters[3] === 'PNC' ? 'PNC' : 'ANC';
            const localEpisodeId = String(parameters[4] ?? '');
            const key = this.episodeKey(programType, localEpisodeId);
            const existing = this.episodes.get(key);
            if (!existing) return 0;

            if (query.includes('set status =')) {
                const rawStatus = String(parameters[5] ?? 'finished');
                const nextStatus =
                    rawStatus === 'cancelled'
                        ? 'cancelled'
                        : rawStatus === 'active'
                          ? 'active'
                          : 'finished';
                this.episodes.set(key, {
                    ...existing,
                    status: nextStatus,
                    period_end:
                        parameters[6] != null ? String(parameters[6]) : null,
                    create_pending: false,
                });
            } else if (query.includes('set remote_id =')) {
                this.episodes.set(key, {
                    ...existing,
                    remote_id: String(parameters[5] ?? ''),
                    payload_hash: String(parameters[6] ?? ''),
                    create_pending: false,
                });
            } else {
                this.episodes.set(key, {
                    ...existing,
                    create_pending: false,
                });
            }
            return 1;
        }

        if (query.includes('into satusehat_clinical_resources')) {
            const visit = String(parameters[2] ?? '');
            const resourceKey = String(parameters[3] ?? '');
            const key = this.clinicalKey(visit, resourceKey);
            const existing = this.clinical.get(key);
            if (parameters.length >= 5) {
                this.clinical.set(key, {
                    visit_id: visit,
                    resource_key: resourceKey,
                    remote_id: String(parameters[4] ?? ''),
                    payload_hash: existing?.payload_hash ?? null,
                    create_pending: false,
                });
            } else {
                this.clinical.set(key, {
                    visit_id: visit,
                    resource_key: resourceKey,
                    remote_id: existing?.remote_id ?? null,
                    payload_hash: existing?.payload_hash ?? null,
                    create_pending: true,
                });
            }
            return 1;
        }

        if (query.includes('update satusehat_clinical_resources')) {
            const visit = String(parameters[2] ?? '');
            const resourceKey = String(parameters[3] ?? '');
            const key = this.clinicalKey(visit, resourceKey);
            const existing = this.clinical.get(key);
            if (!existing) return 0;
            this.clinical.set(key, {
                ...existing,
                remote_id:
                    parameters.length >= 5
                        ? String(parameters[4] ?? '')
                        : existing.remote_id,
                payload_hash:
                    parameters.length >= 6
                        ? String(parameters[5] ?? '')
                        : existing.payload_hash,
                create_pending: false,
            });
            return 1;
        }

        return 1;
    }
}

function createHarness(
    options: {
        seedEpisodes?: RemoteRecord[];
        dropFirstEpisodeCreateResponse?: boolean;
    } = {},
) {
    const db = new FakeKiaDatabase();
    const requests: RecordedRequest[] = [];
    const remoteStore: RemoteRecord[] = [...(options.seedEpisodes ?? [])];
    let droppedEpisodeCreate = false;

    const transport: typeof fetch = Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(input instanceof Request ? input.url : input);
            if (url.pathname.endsWith('/accesstoken')) {
                return Response.json({
                    access_token: 'synthetic',
                    expires_in: 900,
                });
            }
            const path = url.pathname.replace('/fhir-r4/v1/', '');
            const method = init?.method ?? 'GET';
            const headers = new Headers(init?.headers);
            const contentType = headers.get('Content-Type');

            if (method === 'GET') {
                requests.push({
                    method,
                    path,
                    query: url.search,
                    contentType,
                });
                const segments = path.split('/');
                if (segments.length === 2) {
                    const [resourceType, targetId] = segments;
                    const found = remoteStore.find(
                        (item) =>
                            item.resourceType === resourceType &&
                            item.id === targetId,
                    );
                    if (!found) {
                        return Response.json(
                            {
                                resourceType: 'OperationOutcome',
                                issue: [{ code: 'not-found' }],
                            },
                            { status: 404 },
                        );
                    }
                    return Response.json(found);
                }

                const filterType = url.searchParams.get('type');
                const filterStatus = url.searchParams.get('status');
                const filterPatient = url.searchParams.get('patient');
                const matching = remoteStore.filter((item) => {
                    if (item.resourceType !== path) return false;
                    if (filterStatus && item.status !== filterStatus)
                        return false;
                    if (
                        filterPatient &&
                        item.patient?.reference !== `Patient/${filterPatient}`
                    )
                        return false;
                    if (filterType) {
                        const typeField = item['type'];
                        const parsedTypes = z
                            .array(
                                z.object({
                                    coding: z
                                        .array(z.object({ code: z.string() }))
                                        .optional(),
                                }),
                            )
                            .safeParse(typeField);
                        const hasCode =
                            parsedTypes.success &&
                            parsedTypes.data.some((t) =>
                                t.coding?.some((c) => c.code === filterType),
                            );
                        if (!hasCode) return false;
                    }
                    return true;
                });
                return Response.json({
                    resourceType: 'Bundle',
                    type: 'searchset',
                    total: matching.length,
                    entry: matching.map((resource) => ({ resource })),
                });
            }

            const parsedBody: unknown = init?.body
                ? JSON.parse(String(init.body))
                : undefined;
            requests.push({
                method,
                path,
                query: url.search,
                contentType,
                body: parsedBody,
            });

            if (method === 'PATCH') {
                const [resourceType, targetId] = path.split('/');
                const index = remoteStore.findIndex(
                    (item) =>
                        item.resourceType === resourceType &&
                        item.id === targetId,
                );
                if (index < 0) {
                    return Response.json(
                        {
                            resourceType: 'OperationOutcome',
                            issue: [{ code: 'not-found' }],
                        },
                        { status: 404 },
                    );
                }
                const current = remoteStore[index];
                if (!current) {
                    return Response.json(
                        { resourceType: 'OperationOutcome', issue: [] },
                        { status: 404 },
                    );
                }
                const ops = patchOpSchema.parse(parsedBody);
                const updated = applyJsonPatch(current, ops);
                remoteStore[index] = updated;
                return Response.json(updated, { status: 200 });
            }

            const bodyObj = z.record(z.string(), z.unknown()).parse(parsedBody);
            const existingId =
                method === 'PUT' ? path.split('/')[1] : undefined;
            const resourceType = path.split('/')[0] ?? 'Resource';
            const assignedId =
                existingId ??
                `${resourceType.toLowerCase()}-${remoteStore.length + 1}`;
            const saved: RemoteRecord = {
                ...bodyObj,
                resourceType,
                id: assignedId,
                ...(resourceType === 'EpisodeOfCare' && !existingId
                    ? {
                          statusHistory: [
                              {
                                  status: 'active',
                                  period: {
                                      start: z
                                          .object({ start: z.string() })
                                          .parse(bodyObj['period']).start,
                                  },
                              },
                          ],
                      }
                    : {}),
            };
            if (!existingId) {
                remoteStore.push(saved);
            } else {
                const idx = remoteStore.findIndex(
                    (item) =>
                        item.resourceType === resourceType &&
                        item.id === existingId,
                );
                if (idx >= 0) remoteStore[idx] = saved;
            }
            if (
                options.dropFirstEpisodeCreateResponse &&
                path === 'EpisodeOfCare' &&
                method === 'POST' &&
                !droppedEpisodeCreate
            ) {
                droppedEpisodeCreate = true;
                return new Response('upstream timeout', { status: 504 });
            }
            return Response.json(saved, {
                status: method === 'POST' ? 201 : 200,
            });
        },
        { preconnect: fetch.preconnect },
    );

    const context: ClinicalContext = {
        db,
        scope: { tenantId, legalEntityId, facilityId },
        visit: {
            id: visitId,
            number: 'REG-KIA-001',
            unit_id: null,
            patient_id: patientId,
            status: 'selesai',
            registered_at: timestamp,
            finished_at: timestamp,
            cancelled_at: null,
            destinations: [],
            diagnoses: [],
            examinations: [],
        },
        organizationId,
        encounterId,
        patientIhs,
        client: new SatusehatClient('sandbox-fixture', 'synthetic', transport),
        practitioner: async () => 'practitioner-ihs-kia',
    };

    return { db, context, requests, remoteStore };
}

function baseAncSource(
    overrides: Partial<KiaSatusehatSource> = {},
): KiaSatusehatSource {
    return kiaSatusehatSchema.parse({
        episode: {
            id: uuid(),
            pregnancy_number: 2,
            status: 'aktif',
            close_reason: null,
            started_at: '2026-04-01',
            ended_at: null,
            delivery_date: null,
            hpht: '2026-03-15',
            hpl: '2026-12-20',
            gravida: 2,
            partus: 1,
            abortus: 0,
            pre_pregnancy_weight_kg: 54,
            kspr_score: 2,
            kspr_category: 'Kehamilan Risiko Rendah (KRR)',
        },
        anc: {
            id: uuid(),
            occurred_at: timestamp,
            visit_code: 'K4',
            trimester: 3,
            gestational_weeks: 35,
            gestational_days: 2,
            weight_kg: 64,
            height_cm: 158,
            lila_cm: 25.5,
            tfu_cm: 31,
            fhr_bpm: 142,
            estimated_fetal_weight_g: 2500,
            presentation: 'kepala',
            systolic: 115,
            diastolic: 75,
            map: 88.3,
            fe_given: true,
            fe_count: 30,
            hemoglobin: 11.8,
            hbsag: 'Non-reaktif',
            hiv: 'Non-reaktif',
            syphilis: 'Non-reaktif',
            proteinuria: 'Negatif',
            preeclampsia_risk: 'Rendah',
            usg_done: true,
            usg_conclusion: 'Janin tunggal hidup intrauterin',
            counseling_topics: [
                'Tanda bahaya kehamilan',
                'Persiapan persalinan',
            ],
            counseling_note: 'Edukasi P4K diberikan',
            next_visit_date: '2026-11-30',
            performer_id: practitionerId,
        },
        pnc: null,
        ...overrides,
    });
}

describe('SATUSEHAT KIA publisher', () => {
    test('creates ANC EpisodeOfCare, publishes ANC Observations & QuestionnaireResponse, and is idempotent', async () => {
        const { db, context, requests } = createHarness();
        const source = baseAncSource();

        const result = await publishSatusehatKia(context, async () => source);
        expect(result.episodeIds).toEqual(['episodeofcare-1']);
        expect(result.references).toEqual([
            { section: 'laboratory', reference: 'Observation/observation-13' },
            { section: 'laboratory', reference: 'Observation/observation-14' },
            { section: 'laboratory', reference: 'Observation/observation-15' },
            { section: 'laboratory', reference: 'Observation/observation-16' },
            { section: 'laboratory', reference: 'Observation/observation-17' },
        ]);

        const searchReq = requests.find(
            (r) => r.method === 'GET' && r.path === 'EpisodeOfCare',
        );
        expect(searchReq?.query).toContain('patient=' + patientIhs);
        expect(searchReq?.query).toContain('type=ANC');
        expect(searchReq?.query).toContain('status=active');

        const episodePost = requests.find(
            (r) => r.method === 'POST' && r.path === 'EpisodeOfCare',
        );
        expect(episodePost?.body).toMatchObject({
            resourceType: 'EpisodeOfCare',
            status: 'active',
            type: [
                {
                    coding: [
                        {
                            system: 'http://terminology.kemkes.go.id/CodeSystem/episodeofcare-type',
                            code: 'ANC',
                        },
                    ],
                },
            ],
            patient: { reference: 'Patient/' + patientIhs },
            managingOrganization: {
                reference: 'Organization/' + organizationId,
            },
            period: { start: '2026-03-15T00:00:00+00:00' },
        });

        const obsBodies = requests
            .filter((r) => r.method === 'POST' && r.path === 'Observation')
            .map((r) => z.record(z.string(), z.unknown()).parse(r.body));

        const findObsByLoinc = (loincCode: string) =>
            obsBodies.find((obs) => {
                const parsed = z
                    .object({
                        coding: z.array(
                            z.object({
                                system: z.string(),
                                code: z.string(),
                            }),
                        ),
                    })
                    .safeParse(obs['code']);
                return (
                    parsed.success &&
                    parsed.data.coding.some(
                        (c) =>
                            c.system === 'http://loinc.org' &&
                            c.code === loincCode,
                    )
                );
            });

        expect(findObsByLoinc('18185-9')).toMatchObject({
            code: {
                coding: [
                    { system: 'http://loinc.org', code: '18185-9' },
                    {
                        system: 'http://fhir.org/guides/who/anc-cds/CodeSystem/anc-custom-codes',
                        code: 'ANC.B6.DE17',
                    },
                ],
            },
            valueQuantity: { value: 35, unit: 'wk', code: 'wk' },
        });
        expect(findObsByLoinc('32418-6')).toMatchObject({
            code: {
                coding: [
                    { system: 'http://loinc.org', code: '32418-6' },
                    {
                        system: 'http://terminology.kemkes.go.id/CodeSystem/anc-custom-codes',
                        code: 'ANC.SS.DE13',
                    },
                ],
            },
            valueInteger: 3,
        });
        expect(findObsByLoinc('11996-6')?.['valueInteger']).toBe(2);
        expect(findObsByLoinc('11977-6')?.['valueInteger']).toBe(1);
        expect(findObsByLoinc('69043-8')?.['valueInteger']).toBe(0);
        expect(findObsByLoinc('8665-2')?.['valueDateTime']).toBe(
            '2026-03-15T00:00:00+00:00',
        );
        expect(findObsByLoinc('11778-8')?.['valueDateTime']).toBe(
            '2026-12-20T00:00:00+00:00',
        );
        expect(findObsByLoinc('56072-2')?.['valueQuantity']).toMatchObject({
            value: 25.5,
            code: 'cm',
        });
        expect(findObsByLoinc('11881-0')?.['valueQuantity']).toMatchObject({
            value: 31,
            code: 'cm',
        });
        expect(findObsByLoinc('55283-6')?.['valueQuantity']).toMatchObject({
            value: 142,
            code: '/min',
        });
        expect(findObsByLoinc('11727-5')?.['valueQuantity']).toMatchObject({
            value: 2500,
            code: 'g',
        });

        const qrPost = requests.find(
            (r) => r.method === 'POST' && r.path === 'QuestionnaireResponse',
        );
        expect(qrPost?.body).toMatchObject({
            resourceType: 'QuestionnaireResponse',
            questionnaire: 'https://fhir.kemkes.go.id/Questionnaire/Q0002',
            status: 'completed',
            subject: { reference: 'Patient/' + patientIhs },
            encounter: { reference: 'Encounter/' + encounterId },
            author: { reference: 'Practitioner/practitioner-ihs-kia' },
            source: { reference: 'Practitioner/practitioner-ihs-kia' },
        });

        expect(
            await readVisitEpisodeOfCareIds(db, context.scope, visitId),
        ).toEqual(['episodeofcare-1']);
        expect(
            await readVisitEpisodeOfCareIds(
                db,
                context.scope,
                visitId,
                async () => source,
            ),
        ).toEqual(['episodeofcare-1']);

        const countBefore = requests.length;
        const rerun = await publishSatusehatKia(context, async () => source);
        expect(rerun.episodeIds).toEqual(['episodeofcare-1']);
        expect(requests).toHaveLength(countBefore);
    });

    test('reconciles existing active EpisodeOfCare via GET and prevents duplicates after create timeout', async () => {
        const foreignEpisode: RemoteRecord = {
            resourceType: 'EpisodeOfCare',
            id: 'eoc-foreign',
            status: 'active',
            type: [
                {
                    coding: [
                        {
                            system: 'https://terminology.kemkes.go.id/CodeSystem/episodeofcare-type',
                            code: 'ANC',
                        },
                    ],
                },
            ],
            patient: { reference: 'Patient/' + patientIhs },
            managingOrganization: {
                reference: 'Organization/' + otherOrganizationId,
            },
            period: { start: '2026-03-01' },
        };
        const existingOwnEpisode: RemoteRecord = {
            resourceType: 'EpisodeOfCare',
            id: 'eoc-existing-own',
            status: 'active',
            type: [
                {
                    coding: [
                        {
                            system: 'http://terminology.kemkes.go.id/CodeSystem/episodeofcare-type',
                            code: 'ANC',
                        },
                    ],
                },
            ],
            patient: { reference: 'Patient/' + patientIhs },
            managingOrganization: {
                reference: 'Organization/' + organizationId,
            },
            period: { start: '2026-03-15T00:00:00+00:00' },
            statusHistory: [
                { status: 'active', period: { start: '2026-03-15' } },
            ],
        };

        const existingHarness = createHarness({
            seedEpisodes: [foreignEpisode, existingOwnEpisode],
        });
        const source = baseAncSource();
        const reconciled = await publishSatusehatKia(
            existingHarness.context,
            async () => source,
        );
        expect(reconciled.episodeIds).toEqual(['eoc-existing-own']);
        expect(
            existingHarness.requests.filter(
                (r) => r.method === 'POST' && r.path === 'EpisodeOfCare',
            ),
        ).toHaveLength(0);

        const timeoutHarness = createHarness({
            dropFirstEpisodeCreateResponse: true,
        });
        await expect(
            publishSatusehatKia(timeoutHarness.context, async () => source),
        ).rejects.toBeInstanceOf(SatusehatFailure);
        expect(
            timeoutHarness.remoteStore.filter(
                (r) => r.resourceType === 'EpisodeOfCare',
            ),
        ).toHaveLength(1);

        const recovered = await publishSatusehatKia(
            timeoutHarness.context,
            async () => source,
        );
        expect(recovered.episodeIds).toEqual(['episodeofcare-1']);
        expect(
            timeoutHarness.remoteStore.filter(
                (r) => r.resourceType === 'EpisodeOfCare',
            ),
        ).toHaveLength(1);
    });

    test('closes ANC EpisodeOfCare via GET + PATCH with valid JSON Patch operations', async () => {
        const activeAncEpisode: RemoteRecord = {
            resourceType: 'EpisodeOfCare',
            id: 'eoc-anc-close',
            status: 'active',
            type: [
                {
                    coding: [
                        {
                            system: 'http://terminology.kemkes.go.id/CodeSystem/episodeofcare-type',
                            code: 'ANC',
                        },
                    ],
                },
            ],
            patient: { reference: 'Patient/' + patientIhs },
            managingOrganization: {
                reference: 'Organization/' + organizationId,
            },
            period: { start: '2026-03-15T00:00:00+00:00' },
            statusHistory: [
                { status: 'active', period: { start: '2026-03-15' } },
            ],
        };
        const { db, context, requests, remoteStore } = createHarness({
            seedEpisodes: [activeAncEpisode],
        });
        const base = baseAncSource();
        const closingSource = baseAncSource({
            episode: base.episode
                ? {
                      ...base.episode,
                      status: 'selesai',
                      close_reason: 'melahirkan',
                      ended_at: '2026-12-10',
                      delivery_date: '2026-12-10',
                  }
                : null,
        });

        const result = await publishSatusehatKia(
            context,
            async () => closingSource,
        );
        expect(result.episodeIds).toEqual(['eoc-anc-close']);

        const readReq = requests.find(
            (r) =>
                r.method === 'GET' && r.path === 'EpisodeOfCare/eoc-anc-close',
        );
        expect(readReq).toBeDefined();

        const patchReq = requests.find(
            (r) =>
                r.method === 'PATCH' &&
                r.path === 'EpisodeOfCare/eoc-anc-close',
        );
        expect(patchReq?.contentType).toBe('application/json-patch+json');
        expect(patchReq?.body).toEqual([
            { op: 'replace', path: '/status', value: 'finished' },
            {
                op: 'add',
                path: '/period/end',
                value: '2026-12-10T00:00:00+00:00',
            },
            {
                op: 'add',
                path: '/statusHistory/0/period/end',
                value: '2026-12-10T00:00:00+00:00',
            },
            {
                op: 'add',
                path: '/statusHistory/-',
                value: {
                    status: 'finished',
                    period: { start: '2026-12-10T00:00:00+00:00' },
                },
            },
        ]);

        expect(remoteStore[0]).toMatchObject({
            id: 'eoc-anc-close',
            status: 'finished',
            period: {
                start: '2026-03-15T00:00:00+00:00',
                end: '2026-12-10T00:00:00+00:00',
            },
            statusHistory: [
                {
                    status: 'active',
                    period: {
                        start: '2026-03-15',
                        end: '2026-12-10T00:00:00+00:00',
                    },
                },
                {
                    status: 'finished',
                    period: { start: '2026-12-10T00:00:00+00:00' },
                },
            ],
        });
        const stored = db.episodes.get(
            `ANC:${closingSource.episode?.id ?? ''}`,
        );
        expect(stored?.status).toBe('finished');
        expect(stored?.period_end).toBe('2026-12-10');
    });

    test('publishes PNC observations and closes PNC EpisodeOfCare on KF4 via GET + PATCH', async () => {
        const { db, context, requests, remoteStore } = createHarness();
        const episodeId = uuid();
        const pncVisit1 = kiaSatusehatSchema.parse({
            episode: {
                id: episodeId,
                pregnancy_number: 1,
                status: 'aktif',
                close_reason: null,
                started_at: '2026-11-16',
                ended_at: null,
                delivery_date: '2026-11-15',
                hpht: null,
                hpl: null,
                gravida: 1,
                partus: 1,
                abortus: 0,
                pre_pregnancy_weight_kg: null,
                kspr_score: 2,
                kspr_category: 'Kehamilan Risiko Rendah (KRR)',
            },
            anc: null,
            pnc: {
                id: uuid(),
                occurred_at: '2026-11-16T08:00:00Z',
                visit_code: 'KF1',
                delivery_date: '2026-11-15',
                day_number: 1,
                systolic: 110,
                diastolic: 70,
                temperature: 36.7,
                tfu_nifas: '2 jari bawah pusat',
                uterine_contraction: 'Baik',
                lochia_color: 'Rubra',
                breastfeeding: 'ASI eksklusif lancar',
                vitamin_a_given: true,
                fe_given: true,
                post_partum_kb: false,
                kb_method: null,
                complication_notes: [],
                performer_id: practitionerId,
            },
        });

        const first = await publishSatusehatKia(context, async () => pncVisit1);
        expect(first.episodeIds).toEqual(['episodeofcare-1']);

        const pncObsBodies = requests
            .filter((r) => r.method === 'POST' && r.path === 'Observation')
            .map((r) => z.record(z.string(), z.unknown()).parse(r.body));
        const deliveryObs = pncObsBodies.find((obs) => {
            const parsed = z
                .object({ coding: z.array(z.object({ code: z.string() })) })
                .safeParse(obs['code']);
            return (
                parsed.success &&
                parsed.data.coding.some((c) => c.code === '93857-1')
            );
        });
        expect(deliveryObs?.['valueDateTime']).toBe(
            '2026-11-15T00:00:00+00:00',
        );
        expect(pncObsBodies.length).toBeGreaterThanOrEqual(7);
        const pncQr = requests.find(
            (r) =>
                r.method === 'POST' &&
                r.path === 'QuestionnaireResponse' &&
                JSON.stringify(r.body).includes('Q0003'),
        );
        expect(pncQr).toBeDefined();

        const pncVisit4 = kiaSatusehatSchema.parse({
            ...pncVisit1,
            episode: pncVisit1.episode
                ? {
                      ...pncVisit1.episode,
                      status: 'selesai',
                      close_reason: 'selesai_nifas',
                      ended_at: '2026-12-27',
                  }
                : null,
            pnc: {
                id: uuid(),
                occurred_at: '2026-12-27T08:00:00Z',
                visit_code: 'KF4',
                delivery_date: '2026-11-15',
                day_number: 42,
                systolic: 112,
                diastolic: 72,
                temperature: 36.5,
                tfu_nifas: 'Tidak teraba',
                uterine_contraction: 'Baik',
                lochia_color: 'Alba',
                breastfeeding: 'ASI eksklusif',
                vitamin_a_given: false,
                fe_given: false,
                post_partum_kb: true,
                kb_method: 'IUD',
                complication_notes: ['Tidak ada keluhan'],
                performer_id: practitionerId,
            },
        });

        const fourth = await publishSatusehatKia(
            context,
            async () => pncVisit4,
        );
        expect(fourth.episodeIds).toEqual(['episodeofcare-1']);

        const patchReq = requests.find(
            (r) =>
                r.method === 'PATCH' &&
                r.path === 'EpisodeOfCare/episodeofcare-1',
        );
        expect(patchReq?.body).toEqual([
            { op: 'replace', path: '/status', value: 'finished' },
            {
                op: 'add',
                path: '/period/end',
                value: '2026-12-27T00:00:00+00:00',
            },
            {
                op: 'add',
                path: '/statusHistory/0/period/end',
                value: '2026-12-27T00:00:00+00:00',
            },
            {
                op: 'add',
                path: '/statusHistory/-',
                value: {
                    status: 'finished',
                    period: { start: '2026-12-27T00:00:00+00:00' },
                },
            },
        ]);
        expect(
            remoteStore.find((r) => r.id === 'episodeofcare-1')?.status,
        ).toBe('finished');
        expect(db.episodes.get(`PNC:${episodeId}`)?.status).toBe('finished');
    });
});

describe('fetchRemoteSatusehatAllergies', () => {
    test('queries GET /AllergyIntolerance?patient={ihs} and maps items and incomplete flag', async () => {
        const calls: { url: string; method: string }[] = [];
        let bundleResponse: Record<string, unknown> = {
            resourceType: 'Bundle',
            type: 'searchset',
            total: 2,
            entry: [
                {
                    resource: {
                        resourceType: 'AllergyIntolerance',
                        id: 'allergy-remote-1',
                        status: 'active',
                        code: {
                            coding: [
                                {
                                    system: 'http://sys-ids.kemkes.go.id/kfa',
                                    code: '93001234',
                                    display: 'Amoxicillin',
                                },
                            ],
                        },
                        encounter: { reference: 'Encounter/enc-1' },
                    },
                },
                {
                    resource: {
                        resourceType: 'AllergyIntolerance',
                        id: 'allergy-remote-2',
                    },
                },
            ],
        };

        const transport: typeof fetch = Object.assign(
            async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = new URL(
                    input instanceof Request ? input.url : input,
                );
                if (url.pathname.endsWith('/accesstoken')) {
                    return Response.json({
                        access_token: 'synthetic',
                        expires_in: 900,
                    });
                }
                calls.push({
                    url: url.pathname + url.search,
                    method: init?.method ?? 'GET',
                });
                return Response.json(bundleResponse);
            },
            { preconnect: fetch.preconnect },
        );

        const client = new SatusehatClient(
            'sandbox-fixture',
            'synthetic',
            transport,
        );
        const first = await fetchRemoteSatusehatAllergies(client, patientIhs);
        expect(calls[0]).toEqual({
            url: `/fhir-r4/v1/AllergyIntolerance?patient=${patientIhs}`,
            method: 'GET',
        });
        expect(first).toEqual({
            items: [
                {
                    id: 'allergy-remote-1',
                    status: 'active',
                    code: '93001234',
                    system: 'http://sys-ids.kemkes.go.id/kfa',
                    encounter_reference: 'Encounter/enc-1',
                },
                {
                    id: 'allergy-remote-2',
                    status: null,
                    code: null,
                    system: null,
                    encounter_reference: null,
                },
            ],
            incomplete: false,
        });

        bundleResponse = {
            resourceType: 'Bundle',
            type: 'searchset',
            total: 5,
            link: [{ relation: 'next' }],
            entry: [
                {
                    resource: {
                        resourceType: 'AllergyIntolerance',
                        id: 'allergy-remote-3',
                    },
                },
            ],
        };
        const paginated = await fetchRemoteSatusehatAllergies(
            client,
            patientIhs,
        );
        expect(paginated.incomplete).toBe(true);
        expect(paginated.items).toHaveLength(1);

        bundleResponse = {
            resourceType: 'Bundle',
            type: 'searchset',
            total: 0,
            entry: [],
        };
        const empty = await fetchRemoteSatusehatAllergies(client, patientIhs);
        expect(empty).toEqual({ items: [], incomplete: false });
    });
});
