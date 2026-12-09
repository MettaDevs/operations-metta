import { afterAll, describe, expect, test } from 'bun:test';
import {
    createClinic,
    json,
    login,
} from '../../../modules/healthcare/test/support/examination-fixture.ts';
import { operationsTestApp } from '../../support/operations-app.ts';

type EncounterBatch = {
    data: { visit_id: string; registration_number: string; state: string }[];
    next_cursor: string | null;
    can_manage: boolean;
};

describe.skipIf(!process.env.DB_HOST)('Pemantauan SATUSEHAT', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    test('menghitung seluruh pengiriman yang diizinkan dan menemukan NoReg lama melalui filter server', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'Klinik Pemantauan Uji',
        );
        const viewer = await login(
            pool,
            browser,
            clinic.tenantId,
            ['core.satusehat.monitor'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.unit },
        );
        const unprivileged = await login(pool, browser, clinic.tenantId, [
            'core.organization.manage',
        ]);
        const oldest = Bun.randomUUIDv7();
        await pool.unsafe(
            `insert into satusehat_encounters
                (tenant_id, legal_entity_id, visit_id, registration_number, org_unit_id, correlation_id, state, updated_at)
             select $1, $2, gen_random_uuid(), 'REG-TERKIRIM-' || n, $3, 'monitoring-test', 'sent', now()
             from generate_series(1, 105) as entry(n)`,
            [clinic.tenantId, clinic.legalEntityId, clinic.unit],
        );
        await pool.unsafe(
            `insert into satusehat_encounters
                (tenant_id, legal_entity_id, visit_id, registration_number, org_unit_id, correlation_id, state, updated_at, lease_until)
             values
                ($1, $2, $3, 'REG-LAMA-0001', $4, 'monitoring-test', 'blocked', now() - interval '8 days', null),
                ($1, $2, gen_random_uuid(), 'REG-PENDING-0002', $4, 'monitoring-test', 'queued', now(), null),
                ($1, $2, gen_random_uuid(), 'REG-PENDING-0003', $4, 'monitoring-test', 'queued', now(), now() + interval '1 hour'),
                ($1, $2, gen_random_uuid(), 'REG-PENDING-0004', $4, 'monitoring-test', 'retry', now(), null),
                ($1, $2, gen_random_uuid(), 'REG-PENDING-0005', $4, 'monitoring-test', 'uncertain', now(), null),
                ($1, $2, gen_random_uuid(), 'REG-LAMA-0002', $5, 'monitoring-test', 'blocked', now(), null),
                ($1, gen_random_uuid(), gen_random_uuid(), 'REG-LAMA-0003', $4, 'monitoring-test', 'blocked', now(), null),
                (gen_random_uuid(), $2, gen_random_uuid(), 'REG-LAMA-0004', $4, 'monitoring-test', 'blocked', now(), null)`,
            [
                clinic.tenantId,
                clinic.legalEntityId,
                oldest,
                clinic.unit,
                clinic.otherUnit,
            ],
        );

        const api = '/api/v1/satusehat';
        expect(
            await json(await viewer.get(`${api}/encounter-summary`), 200),
        ).toEqual({
            data: {
                pending: 5,
                queued: 1,
                processing: 1,
                retry: 1,
                blocked: 1,
                uncertain: 1,
                sent: 105,
            },
        });
        expect(
            (await unprivileged.get(`${api}/encounter-summary`)).status,
        ).toBe(403);

        const newest = await json<EncounterBatch>(
            await viewer.get(`${api}/encounters?per_page=100`),
            200,
        );
        expect(newest.data).toHaveLength(100);
        expect(newest.can_manage).toBe(false);
        expect(newest.data.some((row) => row.visit_id === oldest)).toBe(false);
        if (!newest.next_cursor)
            throw new Error('Cursor batch kedua tidak tersedia.');
        const tail = await json<EncounterBatch>(
            await viewer.get(
                `${api}/encounters?per_page=100&cursor=${encodeURIComponent(newest.next_cursor)}`,
            ),
            200,
        );
        expect(tail.data).toHaveLength(10);
        expect(tail.data.at(-1)?.visit_id).toBe(oldest);
        expect(tail.next_cursor).toBeNull();
        expect(
            new Set([...newest.data, ...tail.data].map((row) => row.visit_id))
                .size,
        ).toBe(110);

        const filtered = await json<EncounterBatch>(
            await viewer.get(`${api}/encounters?status=pending&q=REG-LAMA-`),
            200,
        );
        expect(filtered.data.map((row) => row.registration_number)).toEqual([
            'REG-LAMA-0001',
        ]);
        expect(filtered.data[0]?.state).toBe('blocked');
        expect(filtered.next_cursor).toBeNull();
        const uncertain = await json<EncounterBatch>(
            await viewer.get(`${api}/encounters?status=uncertain`),
            200,
        );
        expect(uncertain.data.map((row) => row.registration_number)).toEqual([
            'REG-PENDING-0005',
        ]);
        expect(
            (await viewer.get(`${api}/encounters?per_page=101`)).status,
        ).toBe(422);
    });
});
