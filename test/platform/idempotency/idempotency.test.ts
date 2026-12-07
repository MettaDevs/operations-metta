import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { loadConfig } from '../../../src/platform/config/index.ts';
import { createPool, Database } from '../../../src/platform/database/index.ts';
import { HttpFailure } from '../../../src/platform/http/index.ts';
import {
    hashIdempotencyPayload,
    parseIdempotencyKey,
    withIdempotency,
} from '../../../src/platform/idempotency/index.ts';
import { createMember, createTenant } from '../../support/tenant-fixtures.ts';

describe('idempotency pure helpers', () => {
    test('hashIdempotencyPayload is invariant to object key order and undefined fields', () => {
        const a = hashIdempotencyPayload({
            b: 2,
            a: 1,
            nested: { y: 'hello', x: true, ignored: undefined },
        });
        const b = hashIdempotencyPayload({
            a: 1,
            nested: { x: true, y: 'hello' },
            b: 2,
        });
        expect(a).toBe(b);
    });

    test('parseIdempotencyKey accepts valid keys and rejects malformed keys', () => {
        const valid = new Request('http://localhost/test', {
            headers: { 'Idempotency-Key': 'mr-019a1234-5678-7abc-8def' },
        });
        expect(parseIdempotencyKey(valid)).toBe('mr-019a1234-5678-7abc-8def');

        const missing = new Request('http://localhost/test');
        expect(parseIdempotencyKey(missing)).toBeNull();

        const bad = new Request('http://localhost/test', {
            headers: { 'Idempotency-Key': 'bad key with spaces!' },
        });
        expect(() => parseIdempotencyKey(bad)).toThrow(HttpFailure);
    });
});

describe.skipIf(!process.env.DB_HOST)(
    'withIdempotency PostgreSQL concurrency and edge cases',
    () => {
        if (!process.env.DB_HOST) return;
        const config = loadConfig({
            ...process.env,
            APP_KEY: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
        });
        const pool = createPool(config);
        const createdKeys: string[] = [];
        const responseSchema = z.object({ count: z.number(), tag: z.string() });
        let tenantId: string;
        let userId: string;

        async function withReservedDb<T>(
            fn: (reqDb: Database) => Promise<T>,
        ): Promise<T> {
            const conn = await pool.reserve();
            try {
                return await fn(new Database(conn, 'test-idempotency', ''));
            } finally {
                conn.release();
            }
        }

        beforeAll(async () => {
            tenantId = await createTenant(pool, 'Tenant Uji Idempotency');
            ({ userId } = await createMember(pool, tenantId));
        }, 30_000);

        afterAll(async () => {
            for (const key of createdKeys) {
                await pool
                    .unsafe('DELETE FROM idempotency_keys WHERE key = $1', [
                        key,
                    ])
                    .catch(() => {});
            }
            await pool.end({ timeout: 2 });
        });

        async function getTenantAndUser() {
            return { tenant_id: tenantId, user_id: userId };
        }

        test('serializes 5 simultaneous duplicate-key requests so handler executes exactly once', async () => {
            const { tenant_id, user_id } = await getTenantAndUser();
            const key = `test-race-${Bun.randomUUIDv7()}`;
            createdKeys.push(key);

            let executions = 0;
            const payload = { panel: 'anamnesis', text: 'demam 2 hari' };

            const results = await Promise.all(
                Array.from({ length: 5 }, () =>
                    withReservedDb((reqDb) =>
                        withIdempotency(
                            reqDb,
                            {
                                tenantId: tenant_id,
                                actorId: user_id,
                                key,
                                method: 'PUT',
                                path: '/api/test/medical-record',
                                payload,
                            },
                            async () => {
                                executions += 1;
                                await Bun.sleep(15);
                                return {
                                    count: executions,
                                    tag: 'first-write',
                                };
                            },
                            (raw) => responseSchema.parse(raw),
                        ),
                    ),
                ),
            );

            expect(executions).toBe(1);
            expect(results.every((r) => r.body.count === 1)).toBe(true);
            expect(results.filter((r) => !r.replayed)).toHaveLength(1);
            expect(results.filter((r) => r.replayed)).toHaveLength(4);
            expect(
                results
                    .filter((r) => r.replayed)
                    .every((r) => r.headers['Idempotency-Replayed'] === 'true'),
            ).toBe(true);
        });

        test('rejects reusing an existing key with a different payload with 409 idempotency_key_reused', async () => {
            const { tenant_id, user_id } = await getTenantAndUser();
            const key = `test-reuse-${Bun.randomUUIDv7()}`;
            createdKeys.push(key);

            await withReservedDb((reqDb) =>
                withIdempotency(
                    reqDb,
                    {
                        tenantId: tenant_id,
                        actorId: user_id,
                        key,
                        method: 'PUT',
                        path: '/api/test/medical-record',
                        payload: { chief: 'batuk' },
                    },
                    async () => ({ count: 1, tag: 'ok' }),
                    (raw) => responseSchema.parse(raw),
                ),
            );

            let caught: unknown;
            try {
                await withReservedDb((reqDb) =>
                    withIdempotency(
                        reqDb,
                        {
                            tenantId: tenant_id,
                            actorId: user_id,
                            key,
                            method: 'PUT',
                            path: '/api/test/medical-record',
                            payload: { chief: 'demam' },
                        },
                        async () => ({ count: 2, tag: 'should-not-run' }),
                        (raw) => responseSchema.parse(raw),
                    ),
                );
            } catch (err) {
                caught = err;
            }

            expect(caught).toBeInstanceOf(HttpFailure);
            if (caught instanceof HttpFailure) {
                expect(caught.status).toBe(409);
                const body = z
                    .object({ error: z.object({ code: z.string() }) })
                    .parse(caught.body);
                expect(body.error.code).toBe('idempotency_key_reused');
            }
        });

        test('overwrites an expired key cleanly on a new request', async () => {
            const { tenant_id, user_id } = await getTenantAndUser();
            const key = `test-expired-${Bun.randomUUIDv7()}`;
            createdKeys.push(key);

            await withReservedDb((reqDb) =>
                reqDb.execute(
                    `INSERT INTO idempotency_keys
                (tenant_id, key, actor_id, method, path, request_hash, status_code, response_body, created_at, expires_at)
             VALUES ($1::uuid, $2, $3::uuid, 'PUT', '/api/test/exp', 'old-hash', 200, '{"count":0,"tag":"stale"}'::jsonb, now() - INTERVAL '2 days', now() - INTERVAL '1 day')`,
                    [tenant_id, key, user_id],
                ),
            );

            const res = await withReservedDb((reqDb) =>
                withIdempotency(
                    reqDb,
                    {
                        tenantId: tenant_id,
                        actorId: user_id,
                        key,
                        method: 'PUT',
                        path: '/api/test/exp',
                        payload: { fresh: true },
                    },
                    async () => ({ count: 7, tag: 'fresh' }),
                    (raw) => responseSchema.parse(raw),
                ),
            );

            expect(res.replayed).toBe(false);
            expect(res.body).toEqual({ count: 7, tag: 'fresh' });
        });
    },
);
