import { describe, expect, test } from 'bun:test';
import postgres from 'postgres';
import { loadConfig } from '../../../src/platform/config/index.ts';
import {
    RealtimeHub,
    type RealtimeEvent,
} from '../../../src/platform/realtime/index.ts';

describe.skipIf(!process.env.DB_HOST)('realtime hub', () => {
    if (!process.env.DB_HOST) return;
    const config = loadConfig({
        ...process.env,
        APP_KEY: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
    });

    test('dispatches committed pg_notify events, drops invalid payloads, and closes cleanly', async () => {
        const sql = postgres({
            host: config.DB_HOST,
            port: config.DB_PORT,
            database: config.DB_DATABASE,
            username: config.DB_USERNAME,
            password: config.DB_PASSWORD,
            max: 2,
        });
        const channel = `runtime_events_test_${Date.now()}`;
        const hub = new RealtimeHub(sql, channel);
        const received: RealtimeEvent[] = [];
        const unsubscribe = hub.subscribe((event) => {
            received.push(event);
        });

        try {
            await hub.ensureListening();
            await sql`select pg_notify(${channel}, 'not-json')`;
            await sql`select pg_notify(${channel}, ${JSON.stringify({ topic: 'healthcare.examination.queue', tenant_id: 't1', section_id: 's1' })})`;
            await Bun.sleep(50);
            expect(received).toEqual([
                {
                    topic: 'healthcare.examination.queue',
                    tenant_id: 't1',
                    section_id: 's1',
                },
            ]);
            unsubscribe();
            expect(hub.subscriberCount).toBe(0);
        } finally {
            await hub.close();
            await sql.end();
        }
    });
});
