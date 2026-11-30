import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const mcpTokenClaimsSchema = z.object({
    tenantId: z.string().min(1),
    userId: z.string().min(1),
    permissions: z.array(z.string()),
    host: z.string().min(1),
    exp: z.number().int().positive(),
});

export type McpTokenClaims = z.infer<typeof mcpTokenClaimsSchema>;

const TOKEN_PREFIX = 'mcp.';
const DEFAULT_TTL_SECONDS = 300;

export function issueMcpToken(
    key: Buffer,
    claims: Omit<McpTokenClaims, 'exp'>,
    ttlSeconds: number = DEFAULT_TTL_SECONDS,
): string {
    const payload: McpTokenClaims = {
        ...claims,
        exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
        'base64url',
    );
    const sig = createHmac('sha256', key).update(encoded).digest('base64url');
    return `${TOKEN_PREFIX}${encoded}.${sig}`;
}

export function verifyMcpToken(
    key: Buffer,
    authorizationHeader: string | null | undefined,
): McpTokenClaims | null {
    const raw = (authorizationHeader ?? '').trim();
    const token = raw.startsWith('Bearer ')
        ? raw.slice('Bearer '.length).trim()
        : '';
    if (!token.startsWith(TOKEN_PREFIX)) return null;
    const rest = token.slice(TOKEN_PREFIX.length);
    const dot = rest.indexOf('.');
    if (dot <= 0) return null;
    const encoded = rest.slice(0, dot);
    const sig = rest.slice(dot + 1);
    if (!encoded || !sig) return null;

    const expected = createHmac('sha256', key)
        .update(encoded)
        .digest('base64url');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(sig, 'utf8');
    if (
        expectedBuf.length !== actualBuf.length ||
        !timingSafeEqual(expectedBuf, actualBuf)
    ) {
        return null;
    }

    try {
        const parsed = mcpTokenClaimsSchema.safeParse(
            JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')),
        );
        if (!parsed.success) return null;
        if (parsed.data.exp < Math.floor(Date.now() / 1000)) return null;
        return parsed.data;
    } catch {
        return null;
    }
}
