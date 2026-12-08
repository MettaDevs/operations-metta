import { S3Client } from 'bun';

export const storageDrivers = ['s3', 'database'] as const;
export type StorageDriver = (typeof storageDrivers)[number];

export type S3StorageConfig = {
    driver: 's3';
    bucket: string;
    region: string;
    endpoint?: string;
    accessKeyId: string;
    secretAccessKey: string;
    prefix: string;
    virtualHostedStyle: boolean;
};

export type ObjectStorage = {
    readonly driver: StorageDriver;
    readonly bucket: string | null;
    keyFor(...segments: string[]): string;
    put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
    get(key: string): Promise<Uint8Array | null>;
    delete(key: string): Promise<void>;
    exists(key: string): Promise<boolean>;
};

export function normalizeObjectKey(
    prefix: string,
    ...segments: string[]
): string {
    const clean = (part: string) =>
        part
            .replace(/\\/g, '/')
            .split('/')
            .map((segment) => segment.trim())
            .filter((segment) => {
                if (!segment || segment === '.') return false;
                if (segment === '..') {
                    throw new Error('Object storage key must not traverse.');
                }
                return true;
            });
    const combined = [
        ...clean(prefix),
        ...segments.flatMap((part) => clean(part)),
    ];
    if (combined.length === 0) {
        throw new Error('Object storage key must not be empty.');
    }
    return combined.join('/');
}

function isNotFoundS3Error(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;
    const code = Reflect.get(error, 'code');
    if (code === 'NoSuchKey' || code === 'NotFound' || code === '404') {
        return true;
    }
    const name = Reflect.get(error, 'name');
    if (name === 'S3Error') {
        const message = Reflect.get(error, 'message');
        if (typeof message === 'string' && /404|nosuchkey/i.test(message)) {
            return true;
        }
    }
    return false;
}

export class S3ObjectStorage implements ObjectStorage {
    readonly driver = 's3' as const;
    readonly bucket: string;
    private readonly prefix: string;
    private readonly client: S3Client;

    constructor(config: S3StorageConfig) {
        this.bucket = config.bucket;
        this.prefix = config.prefix;
        this.client = new S3Client({
            bucket: config.bucket,
            region: config.region,
            endpoint: config.endpoint,
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
            virtualHostedStyle: config.virtualHostedStyle,
        });
    }

    keyFor(...segments: string[]): string {
        return normalizeObjectKey(this.prefix, ...segments);
    }

    async put(
        key: string,
        bytes: Uint8Array,
        contentType: string,
    ): Promise<void> {
        const normalized = normalizeObjectKey('', key);
        try {
            await this.client.write(normalized, bytes, { type: contentType });
        } catch {
            throw new Error('Operasi penyimpanan eksternal gagal.');
        }
    }

    async get(key: string): Promise<Uint8Array | null> {
        const normalized = normalizeObjectKey('', key);
        try {
            const file = this.client.file(normalized);
            if (!(await file.exists())) return null;
            return await file.bytes();
        } catch (error) {
            if (isNotFoundS3Error(error)) return null;
            throw new Error('Operasi penyimpanan eksternal gagal.');
        }
    }

    async delete(key: string): Promise<void> {
        const normalized = normalizeObjectKey('', key);
        try {
            await this.client.delete(normalized);
        } catch (error) {
            if (!isNotFoundS3Error(error)) {
                throw new Error('Operasi penyimpanan eksternal gagal.');
            }
        }
    }

    async exists(key: string): Promise<boolean> {
        const normalized = normalizeObjectKey('', key);
        try {
            return await this.client.exists(normalized);
        } catch (error) {
            if (isNotFoundS3Error(error)) return false;
            throw new Error('Operasi penyimpanan eksternal gagal.');
        }
    }
}

export const databaseObjectStorage: ObjectStorage = {
    driver: 'database',
    bucket: null,
    keyFor(...segments: string[]): string {
        return normalizeObjectKey('', ...segments);
    },
    async put(): Promise<void> {
        throw new Error(
            'Object storage eksternal belum dikonfigurasi pada mode database.',
        );
    },
    async get(): Promise<Uint8Array | null> {
        return null;
    },
    async delete(): Promise<void> {
        // Mode database menyimpan payload pada tabel relasional yang menghapus barisnya secara lunak.
    },
    async exists(): Promise<boolean> {
        return false;
    },
};

export function createObjectStorage(
    config: S3StorageConfig | null | undefined,
): ObjectStorage {
    if (!config) return databaseObjectStorage;
    return new S3ObjectStorage(config);
}
