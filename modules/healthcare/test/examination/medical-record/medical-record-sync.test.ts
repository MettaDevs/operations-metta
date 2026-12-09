import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { Database } from '../../../../../src/platform/database/index.ts';
import { HttpFailure } from '../../../../../src/platform/http/index.ts';
import { withIdempotency } from '../../../../../src/platform/idempotency/index.ts';
import type { Workspace } from '../../../../../src/platform/access/index.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    createClinic,
    json,
    vitals,
} from '../../support/examination-fixture.ts';
import {
    buildDirtyPanelSavePayload,
    computeDirtyPanels,
    mergeNonDirtyPanels,
} from '../../../src/examination/medical-record/medical-record-sync.ts';
import { medicalRecordSchema } from '../../../src/examination/medical-record/medical-record.schema.ts';
import { MedicalRecords } from '../../../src/examination/medical-record/medical-record.service.ts';

function percentile(sorted: readonly number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
    );
    return sorted[idx] ?? 0;
}

describe('medical-record-sync pure dirty-panel helpers', () => {
    test('detects only changed panels, builds minimal patch, and merges non-dirty server panels safely', () => {
        const baseline = {
            id: 'rec-1',
            version: 1,
            panel_versions: { anamnesis: 1, physical: 1, other: 1 },
            anamnesis: {
                doctor_id: 'doc-1',
                nurse_id: null,
                chief_complaint: 'batuk',
                additional_complaint: null,
                illness_years: null,
                illness_months: null,
                illness_days: 2,
            },
            complaint_snomed: [],
            physical: {
                systolic: 120,
                diastolic: 80,
                pulse: 80,
                temperature: 36.5,
                respiration: 18,
                oxygen_saturation: 99,
            },
            other: {
                education: 'istirahat cukup',
                plan: null,
            },
        } as unknown as Parameters<typeof buildDirtyPanelSavePayload>[1];

        const doctorDraft = {
            ...baseline,
            anamnesis: {
                ...baseline.anamnesis!,
                chief_complaint: 'batuk berdahak 3 hari',
            },
        };

        const dirty = computeDirtyPanels(doctorDraft, baseline);
        expect(dirty).toEqual(['anamnesis']);

        const patch = buildDirtyPanelSavePayload(doctorDraft, baseline);
        expect(patch.changed_panels).toEqual(['anamnesis']);
        expect(patch.base_versions).toEqual({ anamnesis: 1 });
        expect(patch.anamnesis?.chief_complaint).toBe('batuk berdahak 3 hari');
        expect(patch.physical).toBeUndefined();
        expect(patch.other).toBeUndefined();

        // Nurse 2 updates physical on server while doctor is still editing anamnesis
        const serverAfterNurse2 = {
            ...baseline,
            version: 2,
            panel_versions: { anamnesis: 1, physical: 2, other: 1 },
            physical: {
                ...baseline.physical!,
                systolic: 135,
                diastolic: 88,
            },
        };

        const merged = mergeNonDirtyPanels(
            doctorDraft,
            serverAfterNurse2,
            dirty,
        );
        // Doctor's unsaved anamnesis is preserved, Nurse 2's physical update is merged in!
        expect(merged.anamnesis?.chief_complaint).toBe('batuk berdahak 3 hari');
        expect(merged.physical?.systolic).toBe(135);
        expect(merged.physical?.diastolic).toBe(88);
    });
});

describe.skipIf(!process.env.DB_HOST)(
    'MedicalRecords multi-user concurrency, idempotency, and performance (PostgreSQL)',
    () => {
        if (!process.env.DB_HOST) return;
        const { pool, browser, close } = operationsTestApp();
        const createdKeys: string[] = [];
        let context!: {
            dest: {
                destination_id: string;
                tenant_id: string;
                legal_entity_id: string;
                operating_unit_id: string;
            };
            user: { id: string };
            withService: <T>(
                fn: (reqDb: Database, reqService: MedicalRecords) => Promise<T>,
            ) => Promise<T>;
        };

        beforeAll(async () => {
            const clinic = await createClinic(
                pool,
                browser,
                'Klinik Uji Medical Record Sync',
            );
            const created = await clinic.visit();
            await json(await clinic.start(created.destinationId), 200);
            for (const item of [
                { code: 'J06.9', name: 'Acute upper respiratory infection' },
                { code: 'R50.9', name: 'Fever, unspecified' },
                { code: 'R05', name: 'Cough' },
            ]) {
                await json(
                    await clinic.admin.post(
                        '/api/modules/healthcare/v1/icd10',
                        item,
                    ),
                    201,
                );
            }
            const userRow = await pool.unsafe<{ id: string }[]>(
                'SELECT user_id::text AS id FROM tenant_memberships WHERE tenant_id = $1 LIMIT 1',
                [clinic.tenantId],
            );
            const dest = {
                destination_id: created.destinationId,
                tenant_id: clinic.tenantId,
                legal_entity_id: clinic.legalEntityId,
                operating_unit_id: clinic.unit,
            };
            const user = { id: userRow[0]!.id };

            const workspace = {
                tenantId: dest.tenant_id,
                userId: user.id,
                legalEntityId: dest.legal_entity_id,
                operatingUnitId: dest.operating_unit_id,
                policy: { kind: 'all' as const },
                permissions: new Set([
                    'healthcare.examination.read',
                    'healthcare.examination.manage',
                    'healthcare.patient.read',
                ]),
                guard() {},
                grant() {
                    return {
                        allLegalEntities: true,
                        allOperatingUnits: true,
                        legalEntityIds: [dest.legal_entity_id],
                        operatingUnitIds: [dest.operating_unit_id],
                    };
                },
            } as unknown as Workspace;

            const withService = async <T>(
                fn: (reqDb: Database, reqService: MedicalRecords) => Promise<T>,
            ): Promise<T> => {
                const conn = await pool.reserve();
                try {
                    const reqDb = new Database(
                        conn,
                        'test-mr-sync',
                        Bun.randomUUIDv7(),
                    );
                    return await fn(
                        reqDb,
                        new MedicalRecords(reqDb, workspace, reqDb),
                    );
                } finally {
                    conn.release();
                }
            };

            const initial = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            const base = initial.data;
            await withService((_, svc) =>
                svc.save(dest.destination_id, {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        doctor_id: clinic.doctor,
                        chief_complaint: 'Initial complaint',
                    },
                    physical: {
                        ...base.physical!,
                        ...vitals,
                    },
                    other: {
                        ...base.other!,
                        education: 'Initial education',
                    },
                }),
            );

            context = { dest, user, withService };
        }, 120_000);

        afterAll(async () => {
            for (const key of createdKeys) {
                await pool
                    .unsafe('DELETE FROM idempotency_keys WHERE key = $1', [
                        key,
                    ])
                    .catch(() => {});
            }
            await close();
        });

        async function setupLiveContext() {
            return context;
        }

        test('Dokter (anamnesis) + Perawat 1 (other) + Perawat 2 (physical) save simultaneously with 0 conflicts and 0 lost updates', async () => {
            const { dest, withService } = await setupLiveContext();
            const runId = Bun.randomUUIDv7().slice(-6);
            const [initial, meta] = await withService(async (_, svc) => [
                await svc.show(dest.destination_id),
                await svc.metadata(),
            ]);
            const base = initial.data;
            const consciousnessCode =
                base.physical?.consciousness ??
                meta.options.kesadaran?.[0]?.code ??
                null;
            const heightMethodCode =
                base.physical?.height_method ??
                meta.options.cara_ukur_tinggi?.[0]?.code ??
                null;

            const doctorPatch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        chief_complaint: `TEST-CONCURRENT-DOKTER-${runId}`,
                    },
                },
                base,
            );
            const nurse1Patch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    other: {
                        ...base.other!,
                        education: `TEST-CONCURRENT-PERAWAT1-${runId}`,
                    },
                },
                base,
            );
            const nurse2Patch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    physical: {
                        ...base.physical!,
                        consciousness: consciousnessCode,
                        height_method: heightMethodCode,
                        systolic: 124,
                        diastolic: 82,
                        pulse_rate: 80,
                        temperature: 36.6,
                        respiratory_rate: 18,
                        oxygen_saturation: 99,
                        height: 165,
                        weight: 65,
                        waist_circumference: 80,
                    },
                },
                base,
            );

            const [rDoc, rN1, rN2] = await Promise.all([
                withService((_, svc) =>
                    svc.save(dest.destination_id, doctorPatch),
                ),
                withService((_, svc) =>
                    svc.save(dest.destination_id, nurse1Patch),
                ),
                withService((_, svc) =>
                    svc.save(dest.destination_id, nurse2Patch),
                ),
            ]);

            expect(rDoc.data.id).toBe(base.id);
            expect(rN1.data.id).toBe(base.id);
            expect(rN2.data.id).toBe(base.id);

            const finalState = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            expect(finalState.data.anamnesis?.chief_complaint).toBe(
                `TEST-CONCURRENT-DOKTER-${runId}`,
            );
            expect(finalState.data.other?.education).toBe(
                `TEST-CONCURRENT-PERAWAT1-${runId}`,
            );
            expect(finalState.data.physical?.systolic).toBe(124);
            expect(finalState.data.physical?.diastolic).toBe(82);
            expect(finalState.data.panel_versions?.anamnesis).toBe(
                (base.panel_versions?.anamnesis ?? 0) + 1,
            );
            expect(finalState.data.panel_versions?.other).toBe(
                (base.panel_versions?.other ?? 0) + 1,
            );
            expect(finalState.data.panel_versions?.physical).toBe(
                (base.panel_versions?.physical ?? 0) + 1,
            );
        });

        test('rejects true same-panel conflict when two users concurrently edit anamnesis', async () => {
            const { dest, withService } = await setupLiveContext();
            const initial = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            const base = initial.data;

            const patchA = buildDirtyPanelSavePayload(
                {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        chief_complaint: 'CONFLICT-USER-A',
                    },
                },
                base,
            );
            const patchB = buildDirtyPanelSavePayload(
                {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        chief_complaint: 'CONFLICT-USER-B',
                    },
                },
                base,
            );

            const settled = await Promise.allSettled([
                withService((_, svc) => svc.save(dest.destination_id, patchA)),
                withService((_, svc) => svc.save(dest.destination_id, patchB)),
            ]);

            const fulfilled = settled.filter((s) => s.status === 'fulfilled');
            const rejected = settled.filter((s) => s.status === 'rejected');
            expect(fulfilled).toHaveLength(1);
            expect(rejected).toHaveLength(1);

            const reason = rejected[0]?.reason;
            expect(reason).toBeInstanceOf(HttpFailure);
            if (reason instanceof HttpFailure) {
                expect(reason.status).toBe(409);
                const errBody = z
                    .object({
                        error: z.object({
                            code: z.string(),
                            conflicting_panels: z.array(z.string()),
                        }),
                    })
                    .parse(reason.body);
                expect(errBody.error.code).toBe('panel_conflict');
                expect(errBody.error.conflicting_panels).toEqual(['anamnesis']);
            }
        });

        test('handles concurrent idempotent save retries and measures multi-user p50/p95/p99 performance', async () => {
            const { dest, user, withService } = await setupLiveContext();
            const runId = Bun.randomUUIDv7().slice(-6);
            const [initial, meta] = await withService(async (_, svc) => [
                await svc.show(dest.destination_id),
                await svc.metadata(),
            ]);
            const base = initial.data;
            const consciousnessCode =
                base.physical?.consciousness ??
                meta.options.kesadaran?.[0]?.code ??
                null;
            const heightMethodCode =
                base.physical?.height_method ??
                meta.options.cara_ukur_tinggi?.[0]?.code ??
                null;

            const retryKey = `mr-retry-${Bun.randomUUIDv7()}`;
            createdKeys.push(retryKey);
            const patch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    other: {
                        ...base.other!,
                        plan: `TEST-IDEMPOTENT-RETRY-${runId}`,
                    },
                },
                base,
            );
            const decode = (raw: unknown) =>
                z
                    .object({
                        data: medicalRecordSchema,
                        context: z.object({
                            status: z.string(),
                            editable: z.boolean(),
                            panels: z.array(z.string()),
                        }),
                    })
                    .parse(raw);

            // 4 simultaneous retries with the exact same Idempotency-Key
            const retryResults = await Promise.all(
                Array.from({ length: 4 }, () =>
                    withService((reqDb, reqSvc) =>
                        withIdempotency(
                            reqDb,
                            {
                                tenantId: dest.tenant_id,
                                actorId: user.id,
                                key: retryKey,
                                method: 'PUT',
                                path: `/api/modules/healthcare/v1/examination/destinations/${dest.destination_id}/medical-record`,
                                payload: patch,
                            },
                            () => reqSvc.save(dest.destination_id, patch),
                            decode,
                        ),
                    ),
                ),
            );

            expect(retryResults.filter((r) => !r.replayed)).toHaveLength(1);
            expect(retryResults.filter((r) => r.replayed)).toHaveLength(3);
            const expectedOtherVer = (base.panel_versions?.other ?? 0) + 1;
            expect(
                retryResults.every(
                    (r) =>
                        r.body.data.panel_versions?.other === expectedOtherVer,
                ),
            ).toBe(true);

            // Performance benchmark: 30 concurrent 3-user panel saves + 30 concurrent replays
            const saveLatencies: number[] = [];
            for (let round = 0; round < 10; round += 1) {
                const snap = (
                    await withService((_, svc) => svc.show(dest.destination_id))
                ).data;
                const p1 = buildDirtyPanelSavePayload(
                    {
                        ...snap,
                        anamnesis: {
                            ...snap.anamnesis!,
                            chief_complaint: `BENCH-DOC-${round}`,
                        },
                    },
                    snap,
                );
                const p2 = buildDirtyPanelSavePayload(
                    {
                        ...snap,
                        other: {
                            ...snap.other!,
                            education: `BENCH-N1-${round}`,
                        },
                    },
                    snap,
                );
                const p3 = buildDirtyPanelSavePayload(
                    {
                        ...snap,
                        physical: {
                            ...snap.physical!,
                            consciousness:
                                snap.physical?.consciousness ??
                                consciousnessCode,
                            height_method:
                                snap.physical?.height_method ??
                                heightMethodCode,
                            systolic: 115 + round,
                            diastolic: 80,
                            pulse_rate: 78,
                            temperature: 36.6,
                            respiratory_rate: 18,
                            oxygen_saturation: 99,
                            height: 165,
                            weight: 65,
                            waist_circumference: 80,
                        },
                    },
                    snap,
                );
                const times = await Promise.all(
                    [p1, p2, p3].map(async (p) => {
                        const t0 = performance.now();
                        await withService((_, svc) =>
                            svc.save(dest.destination_id, p),
                        );
                        return performance.now() - t0;
                    }),
                );
                saveLatencies.push(...times);
            }

            const replayLatencies = await Promise.all(
                Array.from({ length: 30 }, () =>
                    withService(async (reqDb, reqSvc) => {
                        const t0 = performance.now();
                        const res = await withIdempotency(
                            reqDb,
                            {
                                tenantId: dest.tenant_id,
                                actorId: user.id,
                                key: retryKey,
                                method: 'PUT',
                                path: `/api/modules/healthcare/v1/examination/destinations/${dest.destination_id}/medical-record`,
                                payload: patch,
                            },
                            () => reqSvc.save(dest.destination_id, patch),
                            decode,
                        );
                        expect(res.replayed).toBe(true);
                        return performance.now() - t0;
                    }),
                ),
            );

            saveLatencies.sort((a, b) => a - b);
            replayLatencies.sort((a, b) => a - b);
            console.log(
                `[PERF] 30 concurrent 3-user panel saves: p50=${percentile(saveLatencies, 50).toFixed(1)}ms p95=${percentile(saveLatencies, 95).toFixed(1)}ms p99=${percentile(saveLatencies, 99).toFixed(1)}ms`,
            );
            console.log(
                `[PERF] 30 concurrent idempotent replays: p50=${percentile(replayLatencies, 50).toFixed(1)}ms p95=${percentile(replayLatencies, 95).toFixed(1)}ms p99=${percentile(replayLatencies, 99).toFixed(1)}ms`,
            );

            expect(percentile(saveLatencies, 95)).toBeLessThan(1000);
            expect(percentile(replayLatencies, 95)).toBeLessThan(250);
        });

        test('3-way merges different fields inside the SAME panel (anamnesis chief vs additional) without conflict', async () => {
            const { dest, withService } = await setupLiveContext();
            const runId = Bun.randomUUIDv7().slice(-6);
            const initial = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            const base = initial.data;

            const chiefPatch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        chief_complaint: `MERGED-CHIEF-${runId}`,
                    },
                },
                base,
            );
            const additionalPatch = buildDirtyPanelSavePayload(
                {
                    ...base,
                    anamnesis: {
                        ...base.anamnesis!,
                        additional_complaint: `MERGED-ADDITIONAL-${runId}`,
                    },
                },
                base,
            );

            await Promise.all([
                withService((_, svc) =>
                    svc.save(dest.destination_id, chiefPatch),
                ),
                withService((_, svc) =>
                    svc.save(dest.destination_id, additionalPatch),
                ),
            ]);

            const finalState = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            expect(finalState.data.anamnesis?.chief_complaint).toBe(
                `MERGED-CHIEF-${runId}`,
            );
            expect(finalState.data.anamnesis?.additional_complaint).toBe(
                `MERGED-ADDITIONAL-${runId}`,
            );
        });

        test('per-line delta merges concurrent different diagnosis lines in the SAME diagnoses panel without override', async () => {
            const { dest, withService } = await setupLiveContext();
            const [initial, meta, icds] = await withService(
                async (reqDb, svc) => [
                    await svc.show(dest.destination_id),
                    await svc.metadata(),
                    await reqDb.rows(
                        z.object({
                            id: z.string(),
                            kode: z.string(),
                            nama: z.string(),
                        }),
                        'SELECT id::text AS id, kode, nama FROM sim_m_icd10 WHERE tenant_id = $1::uuid AND deleted_at IS NULL ORDER BY kode LIMIT 5',
                        [dest.tenant_id],
                    ),
                ],
            );
            const base = initial.data;
            const existingIds = new Set(
                (base.diagnoses ?? []).map((d) => d.icd10_id),
            );
            const freshIcds = icds.filter((row) => !existingIds.has(row.id));
            expect(freshIcds.length).toBeGreaterThanOrEqual(2);
            const icdA = freshIcds[0]!;
            const icdB = freshIcds[1]!;
            const typeId = meta.diagnosis_types[0]?.id ?? null;
            const caseId = meta.diagnosis_cases[0]?.id ?? null;

            const patchDocA = buildDirtyPanelSavePayload(
                {
                    ...base,
                    diagnoses: [
                        ...(base.diagnoses ?? []),
                        {
                            icd10_id: icdA.id,
                            icd10_code: icdA.kode,
                            icd10_name: icdA.nama,
                            type_id: typeId,
                            case_id: caseId,
                            doctor_id: base.anamnesis?.doctor_id ?? null,
                            nurse_id: null,
                            tooth_position: null,
                        },
                    ],
                },
                base,
            );
            const patchNurseB = buildDirtyPanelSavePayload(
                {
                    ...base,
                    diagnoses: [
                        ...(base.diagnoses ?? []),
                        {
                            icd10_id: icdB.id,
                            icd10_code: icdB.kode,
                            icd10_name: icdB.nama,
                            type_id: typeId,
                            case_id: caseId,
                            doctor_id: base.anamnesis?.doctor_id ?? null,
                            nurse_id: null,
                            tooth_position: null,
                        },
                    ],
                },
                base,
            );

            await Promise.all([
                withService((_, svc) =>
                    svc.save(dest.destination_id, patchDocA),
                ),
                withService((_, svc) =>
                    svc.save(dest.destination_id, patchNurseB),
                ),
            ]);

            const finalState = await withService((_, svc) =>
                svc.show(dest.destination_id),
            );
            const finalIcdIds = new Set(
                (finalState.data.diagnoses ?? []).map((d) => d.icd10_id),
            );
            expect(finalIcdIds.has(icdA.id)).toBe(true);
            expect(finalIcdIds.has(icdB.id)).toBe(true);

            // Clean up the 2 test diagnosis lines back to baseline
            const cleanupPatch = buildDirtyPanelSavePayload(
                {
                    ...finalState.data,
                    diagnoses: (finalState.data.diagnoses ?? []).filter(
                        (d) => d.icd10_id !== icdA.id && d.icd10_id !== icdB.id,
                    ),
                },
                finalState.data,
            );
            await withService((_, svc) =>
                svc.save(dest.destination_id, cleanupPatch),
            );
        });
    },
);
