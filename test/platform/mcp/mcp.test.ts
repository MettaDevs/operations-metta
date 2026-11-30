import { describe, expect, test } from 'bun:test';
import {
    createExcelExport,
    getExportedExcel,
    issueMcpToken,
    mcpCatalog,
    verifyMcpToken,
} from '../../../src/platform/mcp/index.ts';
import type { Database } from '../../../src/platform/database/index.ts';

const key = Buffer.alloc(32, 7);
const wrongKey = Buffer.alloc(32, 9);
const fakeDb = {} as unknown as Database;

describe('MCP internal token & authorization', () => {
    test('issues and verifies signed token and rejects forged or expired tokens', () => {
        const token = issueMcpToken(key, {
            tenantId: 'tenant-1',
            userId: 'user-1',
            permissions: ['core.payment.read'],
            host: 'dev.operations.mettadev.my.id',
        });

        const claims = verifyMcpToken(key, `Bearer ${token}`);
        expect(claims).not.toBeNull();
        expect(claims?.tenantId).toBe('tenant-1');
        expect(claims?.userId).toBe('user-1');
        expect(claims?.permissions).toEqual(['core.payment.read']);
        expect(claims?.host).toBe('dev.operations.mettadev.my.id');

        expect(verifyMcpToken(key, 'Bearer shell-session')).toBeNull();
        expect(verifyMcpToken(wrongKey, `Bearer ${token}`)).toBeNull();

        const [prefix, payload, sig] = token.split('.');
        expect(
            verifyMcpToken(key, `Bearer ${prefix}.${payload}x.${sig}`),
        ).toBeNull();

        const expired = issueMcpToken(
            key,
            {
                tenantId: 'tenant-1',
                userId: 'user-1',
                permissions: [],
                host: 'dev.operations.mettadev.my.id',
            },
            -10,
        );
        expect(verifyMcpToken(key, `Bearer ${expired}`)).toBeNull();
    });

    test('rejects unauthenticated and cross-tenant requests and enforces tool permissions', async () => {
        const catalog = mcpCatalog([
            {
                name: 'billing_secret',
                description: 'Billing report',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true, destructiveHint: false },
                anyPermissions: ['core.payment.read'],
                async execute() {
                    return { ok: true };
                },
            },
            {
                name: 'clinical_secret',
                description: 'Clinical search',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true, destructiveHint: false },
                anyPermissions: [
                    'healthcare.examination.read',
                    'healthcare.patient.read',
                ],
                async execute() {
                    return { ok: true };
                },
            },
            {
                name: 'public_helper',
                description: 'Utility helper',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true, destructiveHint: false },
                async execute() {
                    return { ok: true };
                },
            },
        ]);

        const fakeRes = await catalog.handle(
            new Request('http://localhost/api/v1/mcp', {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer shell-session',
                    'X-Tenant-Id': 'tenant-1',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'tools/list',
                }),
            }),
            fakeDb,
            fakeDb,
            { signingKey: key, expectedTenantId: 'tenant-1' },
        );
        expect(fakeRes.status).toBe(401);

        const billingOnlyToken = issueMcpToken(key, {
            tenantId: 'tenant-1',
            userId: 'user-1',
            permissions: ['core.payment.read'],
            host: 'dev.operations.mettadev.my.id',
        });

        const wrongTenantRes = await catalog.handle(
            new Request('http://localhost/api/v1/mcp', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${billingOnlyToken}`,
                    'X-Tenant-Id': 'tenant-2',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 2,
                    method: 'tools/list',
                }),
            }),
            fakeDb,
            fakeDb,
            { signingKey: key, expectedTenantId: 'tenant-1' },
        );
        expect(wrongTenantRes.status).toBe(401);

        const listRes = await catalog.handle(
            new Request('http://localhost/api/v1/mcp', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${billingOnlyToken}`,
                    'X-Tenant-Id': 'tenant-1',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 3,
                    method: 'tools/list',
                }),
            }),
            fakeDb,
            fakeDb,
            { signingKey: key, expectedTenantId: 'tenant-1' },
        );
        expect(listRes.status).toBe(200);
        const listed = (await listRes.json()) as {
            result: { tools: { name: string }[] };
        };
        expect(listed.result.tools.map((t) => t.name)).toEqual([
            'billing_secret',
            'public_helper',
        ]);

        const forbiddenCallRes = await catalog.handle(
            new Request('http://localhost/api/v1/mcp', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${billingOnlyToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 4,
                    method: 'tools/call',
                    params: { name: 'clinical_secret', arguments: {} },
                }),
            }),
            fakeDb,
            fakeDb,
            { signingKey: key, expectedTenantId: 'tenant-1' },
        );
        expect(forbiddenCallRes.status).toBe(200);
        const forbiddenBody = (await forbiddenCallRes.json()) as {
            error?: { code: number };
        };
        expect(forbiddenBody.error?.code).toBe(-32003);
    });

    test('binds excel exports to owning tenantId', () => {
        const exported = createExcelExport(
            'rekap.xlsx',
            'Rekap',
            ['Kolom'],
            [['Nilai']],
            'tenant-abc',
        );
        const id = exported.download_url.split('/')[5] ?? '';
        const stored = getExportedExcel(id);
        expect(stored).not.toBeNull();
        expect(stored?.tenantId).toBe('tenant-abc');
    });
});
