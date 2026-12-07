import { describe, expect, test } from 'bun:test';
import { AiRuntimePool } from '../../../src/platform/ai-runtime/index.ts';

describe('AiRuntimePool load balancer & failover', () => {
    test('distributes concurrent load evenly across multiple nodes via least-inflight', () => {
        const pool = new AiRuntimePool(
            'dev1=http://ops-ai:8200,dev-muse=http://172.17.0.1:8202',
        );
        expect(pool.configured).toBe(true);
        expect(pool.allNodes().map((n) => n.id)).toEqual(['dev1', 'dev-muse']);
        expect(pool.allNodes()[0]?.isLocal).toBe(true);
        expect(pool.allNodes()[1]?.isLocal).toBe(false);

        const picks: string[] = [];
        for (let i = 0; i < 6; i++) {
            const node = pool.acquire();
            expect(node).not.toBeNull();
            if (node) picks.push(node.id);
        }
        const dev1Count = picks.filter((id) => id === 'dev1').length;
        const museCount = picks.filter((id) => id === 'dev-muse').length;
        expect(dev1Count).toBe(3);
        expect(museCount).toBe(3);
    });

    test('maintains session/approval/decision affinity and fails over when unhealthy', () => {
        const pool = new AiRuntimePool(
            'dev1=http://ops-ai:8200,dev-muse=http://172.17.0.1:8202',
        );
        pool.pinSession('sess-1', 'dev-muse');
        pool.pinApproval('app-1', 'dev-muse');
        pool.pinDecision('dec-1', 'dev-muse');

        const sNode = pool.forSession('sess-1');
        expect(sNode?.id).toBe('dev-muse');
        if (sNode) pool.release(sNode, true);

        expect(pool.forApproval('app-1')?.id).toBe('dev-muse');
        expect(pool.forDecision('dec-1')?.id).toBe('dev-muse');

        // Simulasikan node dev-muse down -> failover otomatis ke dev1
        const museNode = pool.nodeById('dev-muse');
        expect(museNode).not.toBeNull();
        if (museNode) pool.release(museNode, false);
        expect(pool.forSession('sess-1')?.id).toBe('dev1');
    });

    test('selects internal MCP URL for local Docker node and public HTTPS for remote node', () => {
        const prev = process.env.AI_MCP_URL;
        process.env.AI_MCP_URL = 'http://ops-app:8000/api/v1/mcp';
        try {
            const pool = new AiRuntimePool(
                'dev1=http://ops-ai:8200,dev-muse=http://172.17.0.1:8202',
            );
            const url = new URL(
                'http://dev.operations.mettadev.my.id/api/v1/ai/chat/stream',
            );
            const headers = new Headers({
                host: 'dev.operations.mettadev.my.id',
                'x-forwarded-proto': 'https',
            });

            const local = pool.nodeById('dev1');
            const remote = pool.nodeById('dev-muse');
            expect(local).not.toBeNull();
            expect(remote).not.toBeNull();
            if (local && remote) {
                expect(pool.mcpUrlFor(local, url, headers)).toBe(
                    'http://ops-app:8000/api/v1/mcp',
                );
                expect(pool.mcpUrlFor(remote, url, headers)).toBe(
                    'https://dev.operations.mettadev.my.id/api/v1/mcp',
                );
            }
        } finally {
            if (prev === undefined) delete process.env.AI_MCP_URL;
            else process.env.AI_MCP_URL = prev;
        }
    });
});
