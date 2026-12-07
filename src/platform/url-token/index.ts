import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto';

const UUID_LOWER_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Registry awalan resource bergaya Stripe (pendek, jelas, tidak membocorkan nama tabel atau NoReg).
export const URL_TOKEN_PREFIXES = {
    examination: 'rm',
    patient: 'ps',
    visit: 'rg',
    prescription: 'rx',
    payment: 'pb',
} as const;

export type UrlTokenResource = keyof typeof URL_TOKEN_PREFIXES;

export type UrlTokenScope = {
    tenantId: string;
    resource: UrlTokenResource;
};

export type UrlTokenCodec = {
    encode: (scope: UrlTokenScope & { id: string }) => string;
    decode: (token: string, scope: UrlTokenScope) => string | null;
};

const IV_BYTES = 12;
const UUID_BYTES = 16;
const TAG_BYTES = 16;
const TOTAL_BYTES = IV_BYTES + UUID_BYTES + TAG_BYTES;

function deriveSubkey(appKey: Buffer, purpose: string): Buffer {
    return createHmac('sha256', appKey).update(purpose, 'utf8').digest();
}

function uuidToBytes(uuid: string): Buffer | null {
    if (!UUID_LOWER_RE.test(uuid)) return null;
    const hex = uuid.replaceAll('-', '');
    if (hex.length !== 32) return null;
    return Buffer.from(hex, 'hex');
}

function bytesToUuid(bytes: Buffer): string {
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function buildAad(scope: UrlTokenScope): Buffer {
    return Buffer.from(`${scope.tenantId}:${scope.resource}:v1`, 'utf8');
}

/**
 * Membuat codec token URL deterministik berbasis AES-256-GCM (pola SIV):
 * - Deterministik (IV sintetik dari HMAC) sehingga URL tetap bisa di-bookmark dan di-cache.
 * - Terautentikasi & terikat tenant + jenis resource lewat AAD sehingga token tidak bisa
 *   dimodifikasi atau dipakai ulang lintas tenant maupun lintas resource.
 * - Tanpa tabel atau kolom tambahan di database.
 */
export function createUrlTokenCodec(appKey: Buffer): UrlTokenCodec {
    const encKey = deriveSubkey(appKey, 'operations-metta:url-token:enc:v1');
    const ivKey = deriveSubkey(appKey, 'operations-metta:url-token:iv:v1');

    return {
        encode({ tenantId, resource, id }) {
            const plain = uuidToBytes(id);
            if (!plain) {
                throw new Error(
                    `UrlTokenCodec.encode expects a lowercase UUID, received "${id}".`,
                );
            }
            const prefix = URL_TOKEN_PREFIXES[resource];
            const iv = createHmac('sha256', ivKey)
                .update(`${tenantId}:${resource}:${id}`, 'utf8')
                .digest()
                .subarray(0, IV_BYTES);
            const cipher = createCipheriv('aes-256-gcm', encKey, iv);
            cipher.setAAD(buildAad({ tenantId, resource }));
            const encrypted = Buffer.concat([
                cipher.update(plain),
                cipher.final(),
            ]);
            const tag = cipher.getAuthTag();
            const payload = Buffer.concat([iv, encrypted, tag]).toString(
                'base64url',
            );
            return `${prefix}_${payload}`;
        },

        decode(token, scope) {
            const prefix = `${URL_TOKEN_PREFIXES[scope.resource]}_`;
            if (!token.startsWith(prefix)) return null;
            const body = token.slice(prefix.length);
            if (body.length < 40 || !/^[A-Za-z0-9_-]+$/.test(body)) {
                return null;
            }
            const raw = Buffer.from(body, 'base64url');
            if (raw.length !== TOTAL_BYTES) return null;
            const iv = raw.subarray(0, IV_BYTES);
            const ciphertext = raw.subarray(IV_BYTES, IV_BYTES + UUID_BYTES);
            const tag = raw.subarray(IV_BYTES + UUID_BYTES, TOTAL_BYTES);
            try {
                const decipher = createDecipheriv('aes-256-gcm', encKey, iv);
                decipher.setAAD(buildAad(scope));
                decipher.setAuthTag(tag);
                const plain = Buffer.concat([
                    decipher.update(ciphertext),
                    decipher.final(),
                ]);
                if (plain.length !== UUID_BYTES) return null;
                return bytesToUuid(plain);
            } catch {
                return null;
            }
        },
    };
}
