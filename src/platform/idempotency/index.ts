import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../database/index.ts';
import { coded } from '../http/index.ts';

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const DEFAULT_TTL_SECONDS = 86_400;
const PRUNE_INTERVAL_MS = 30 * 60 * 1000;
let lastPrunedAt = 0;

export async function pruneExpiredIdempotencyKeys(
    db: Database,
    batchLimit = 500,
): Promise<number> {
    const safeLimit = Math.min(5000, Math.max(1, batchLimit));
    return db.execute(
        `DELETE FROM idempotency_keys
         WHERE (tenant_id, key) IN (
             SELECT tenant_id, key
             FROM idempotency_keys
             WHERE expires_at <= now()
             LIMIT $1
         )`,
        [safeLimit],
    );
}

const storedIdempotencyRowSchema = z.object({
    method: z.string(),
    path: z.string(),
    request_hash: z.string(),
    status_code: z.coerce.number().int(),
    response_body: z.unknown(),
});

function canonicalize(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(canonicalize);
    const entries = Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalize(v)]));
}

export function hashIdempotencyPayload(payload: unknown): string {
    const serialized = JSON.stringify(canonicalize(payload)) ?? 'null';
    return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function parseIdempotencyKey(request: Request): string | null {
    const raw = request.headers.get('idempotency-key')?.trim() ?? '';
    if (!raw) return null;
    if (!IDEMPOTENCY_KEY_RE.test(raw)) {
        coded(
            400,
            'invalid_idempotency_key',
            'Header Idempotency-Key harus 8-128 karakter alfanumerik atau ._:-.',
        );
    }
    return raw;
}

export type IdempotencyExecutionOptions = {
    tenantId: string;
    actorId: string;
    key: string | null;
    method: string;
    path: string;
    payload: unknown;
    ttlSeconds?: number;
};

export type IdempotencyResult<T> = {
    status: number;
    headers: Record<string, string>;
    body: T;
    replayed: boolean;
};

/**
 * Menjalankan mutasi secara idempoten di dalam satu transaksi PostgreSQL.
 * - Advisory lock 64-bit per (tenantId, key) menserialisasi race duplicate key yang tiba bersamaan
 *   tanpa memblokir key atau tenant lain.
 * - Replay mengembalikan respons awal + header `Idempotency-Replayed: true`.
 * - Key yang sama dengan payload/route berbeda ditolak 409 `idempotency_key_reused`.
 */
export async function withIdempotency<T>(
    db: Database,
    options: IdempotencyExecutionOptions,
    handler: () => Promise<T>,
    decodeReplay: (raw: unknown) => T,
): Promise<IdempotencyResult<T>> {
    if (!options.key) {
        const body = await handler();
        const nowMs = Date.now();
        if (nowMs - lastPrunedAt >= PRUNE_INTERVAL_MS) {
            lastPrunedAt = nowMs;
            await pruneExpiredIdempotencyKeys(db, 200).catch(() => {});
        }

        const emptyHeaders: Record<string, string> = {};
        return { status: 200, headers: emptyHeaders, body, replayed: false };
    }

    const requestHash = hashIdempotencyPayload(options.payload);
    const method = options.method.toUpperCase();
    const path = options.path;
    const ttlSeconds = Math.max(60, options.ttlSeconds ?? DEFAULT_TTL_SECONDS);

    return db.transaction<IdempotencyResult<T>>(async () => {
        await db.execute(
            'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
            [options.tenantId, options.key],
        );

        const existing = await db.one(
            storedIdempotencyRowSchema,
            `SELECT method, path, request_hash, status_code, response_body
             FROM idempotency_keys
             WHERE tenant_id = $1::uuid
               AND key = $2
               AND expires_at > now()`,
            [options.tenantId, options.key],
        );

        if (existing) {
            if (
                existing.request_hash !== requestHash ||
                existing.method !== method ||
                existing.path !== path
            ) {
                coded(
                    409,
                    'idempotency_key_reused',
                    'Kunci idempotency sudah digunakan untuk permintaan yang berbeda.',
                );
            }
            const decodedRaw: unknown =
                typeof existing.response_body === 'string'
                    ? JSON.parse(existing.response_body)
                    : existing.response_body;
            return {
                status: existing.status_code,
                headers: { 'Idempotency-Replayed': 'true' },
                body: decodeReplay(decodedRaw),
                replayed: true,
            };
        }

        const body = await handler();
        await db.execute(
            `INSERT INTO idempotency_keys
                (tenant_id, key, actor_id, method, path, request_hash, status_code, response_body, created_at, expires_at)
             VALUES
                ($1::uuid, $2, $3::uuid, $4, $5, $6, 200, $7::jsonb, now(), now() + ($8::int * INTERVAL '1 second'))
             ON CONFLICT (tenant_id, key) DO UPDATE SET
                actor_id = EXCLUDED.actor_id,
                method = EXCLUDED.method,
                path = EXCLUDED.path,
                request_hash = EXCLUDED.request_hash,
                status_code = EXCLUDED.status_code,
                response_body = EXCLUDED.response_body,
                created_at = EXCLUDED.created_at,
                expires_at = EXCLUDED.expires_at`,
            [
                options.tenantId,
                options.key,
                options.actorId,
                method,
                path,
                requestHash,
                JSON.stringify(body),
                ttlSeconds,
            ],
        );

        const nowMs = Date.now();
        if (nowMs - lastPrunedAt >= PRUNE_INTERVAL_MS) {
            lastPrunedAt = nowMs;
            await pruneExpiredIdempotencyKeys(db, 200).catch(() => {});
        }

        const emptyHeaders: Record<string, string> = {};
        return { status: 200, headers: emptyHeaders, body, replayed: false };
    });
}
