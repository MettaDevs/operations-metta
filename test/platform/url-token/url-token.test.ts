import { describe, expect, test } from 'bun:test';
import { createUrlTokenCodec } from '../../../src/platform/url-token/index.ts';

const TEST_KEY = Buffer.alloc(32, 0x42);
const OTHER_KEY = Buffer.alloc(32, 0x99);
const TENANT_A = '019a0000-0000-7000-8000-000000000001';
const TENANT_B = '019a0000-0000-7000-8000-000000000002';
const RECORD_ID = '019a1234-5678-7abc-8def-1234567890ab';

describe('createUrlTokenCodec', () => {
    test('encodes deterministically with resource prefix and decodes back to canonical UUID', () => {
        const codec = createUrlTokenCodec(TEST_KEY);
        const token1 = codec.encode({
            tenantId: TENANT_A,
            resource: 'examination',
            id: RECORD_ID,
        });
        const token2 = codec.encode({
            tenantId: TENANT_A,
            resource: 'examination',
            id: RECORD_ID,
        });

        expect(token1).toBe(token2);
        expect(token1.startsWith('rm_')).toBe(true);
        expect(token1).not.toContain(RECORD_ID);
        expect(token1).not.toMatch(/[^A-Za-z0-9_-]/);

        expect(
            codec.decode(token1, {
                tenantId: TENANT_A,
                resource: 'examination',
            }),
        ).toBe(RECORD_ID);
    });

    test('rejects tampered tokens, wrong tenant, wrong resource, and wrong key', () => {
        const codec = createUrlTokenCodec(TEST_KEY);
        const otherCodec = createUrlTokenCodec(OTHER_KEY);
        const token = codec.encode({
            tenantId: TENANT_A,
            resource: 'examination',
            id: RECORD_ID,
        });

        const lastChar = token.at(-1) === 'A' ? 'B' : 'A';
        const tampered = `${token.slice(0, -1)}${lastChar}`;

        expect(
            codec.decode(tampered, {
                tenantId: TENANT_A,
                resource: 'examination',
            }),
        ).toBeNull();
        expect(
            codec.decode(token, {
                tenantId: TENANT_B,
                resource: 'examination',
            }),
        ).toBeNull();
        expect(
            codec.decode(token, {
                tenantId: TENANT_A,
                resource: 'patient',
            }),
        ).toBeNull();
        expect(
            otherCodec.decode(token, {
                tenantId: TENANT_A,
                resource: 'examination',
            }),
        ).toBeNull();
    });
});
