import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatClient, SatusehatFailure } from './satusehat.client.ts';

export type Scope = {
    tenantId: string;
    legalEntityId: string;
    facilityId?: string;
};
export const scopeArgs = (scope: Scope) => [
    scope.tenantId,
    scope.legalEntityId,
];
export const facilityArgs = (scope: Scope) => [
    ...scopeArgs(scope),
    scope.facilityId ?? scope.legalEntityId,
];
const connectionSchema = z.object({
    organization_id: z.string(),
    client_id: z.string(),
    secret_ciphertext: z.string(),
    enabled: z.boolean(),
});
export type Connection = z.infer<typeof connectionSchema>;

export async function connection(db: Database, scope: Scope) {
    return db.one(
        connectionSchema,
        `select organization_id, client_id, secret_ciphertext, enabled_since is not null as enabled
         from satusehat_connections where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3`,
        facilityArgs(scope),
    );
}

const additionalData = (scope: Scope) =>
    Buffer.from(
        `satusehat-sandbox:${scope.tenantId}:${scope.legalEntityId}${scope.facilityId && scope.facilityId !== scope.legalEntityId ? ':' + scope.facilityId : ''}`,
    );

export function sealSecret(scope: Scope, key: Uint8Array, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(additionalData(scope));
    const ciphertext = Buffer.concat([
        cipher.update(secret, 'utf8'),
        cipher.final(),
    ]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString(
        'base64',
    );
}

export function sandboxClient(
    scope: Scope,
    key: Uint8Array,
    settings: Connection,
    deadline?: AbortSignal,
) {
    let secret: string;
    try {
        const stored = Buffer.from(settings.secret_ciphertext, 'base64');
        const decipher = createDecipheriv(
            'aes-256-gcm',
            key,
            stored.subarray(0, 12),
        );
        decipher.setAAD(additionalData(scope));
        decipher.setAuthTag(stored.subarray(12, 28));
        secret = Buffer.concat([
            decipher.update(stored.subarray(28)),
            decipher.final(),
        ]).toString('utf8');
    } catch {
        throw new SatusehatFailure('credentials_unreadable');
    }
    return new SatusehatClient(settings.client_id, secret, fetch, deadline);
}

export async function verifyOrganization(client: SatusehatClient, id: string) {
    const organization = await client.read('Organization', id);
    if (organization.active !== true)
        throw new SatusehatFailure(
            'organization_inactive',
            'Organization.active',
        );
    return {
        organization_id: organization.id,
        name: typeof organization.name === 'string' ? organization.name : null,
    };
}

export async function verifyLocation(
    client: SatusehatClient,
    organizationId: string,
    id: string,
) {
    const location = await client.read('Location', id);
    if (
        location.status !== 'active' ||
        location.managingOrganization?.reference !==
            `Organization/${organizationId}`
    )
        throw new SatusehatFailure(
            'location_scope_mismatch',
            'Location.managingOrganization',
        );
    return {
        location_id: location.id,
        name: typeof location.name === 'string' ? location.name : null,
    };
}
