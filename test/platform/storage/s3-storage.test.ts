import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { loadConfig } from '../../../src/platform/config/index.ts';
import {
    createObjectStorage,
    databaseObjectStorage,
    normalizeObjectKey,
    S3ObjectStorage,
} from '../../../src/platform/storage/index.ts';

function startMockS3Server() {
    const objects = new Map<string, { bytes: Uint8Array; type: string }>();
    const server = Bun.serve({
        port: 0,
        async fetch(request) {
            const url = new URL(request.url);
            const path = url.pathname;
            if (request.method === 'PUT') {
                const bytes = new Uint8Array(await request.arrayBuffer());
                objects.set(path, {
                    bytes,
                    type:
                        request.headers.get('content-type') ??
                        'application/octet-stream',
                });
                return new Response(null, {
                    status: 200,
                    headers: { etag: '"mock-etag"' },
                });
            }
            if (request.method === 'HEAD') {
                return new Response(null, {
                    status: objects.has(path) ? 200 : 404,
                });
            }
            if (request.method === 'GET') {
                const found = objects.get(path);
                if (!found) {
                    return new Response(
                        '<Error><Code>NoSuchKey</Code></Error>',
                        {
                            status: 404,
                            headers: { 'content-type': 'application/xml' },
                        },
                    );
                }
                return new Response(new Uint8Array(found.bytes), {
                    status: 200,
                    headers: { 'content-type': found.type },
                });
            }
            if (request.method === 'DELETE') {
                objects.delete(path);
                return new Response(null, { status: 204 });
            }
            return new Response(null, { status: 405 });
        },
    });
    return {
        objects,
        url: `http://127.0.0.1:${server.port}`,
        stop: () => server.stop(true),
    };
}

describe('platform S3 object storage', () => {
    const previousNoProxy = process.env.NO_PROXY;
    const previousLowerNoProxy = process.env.no_proxy;

    beforeAll(() => {
        process.env.NO_PROXY = '127.0.0.1,localhost';
        process.env.no_proxy = '127.0.0.1,localhost';
    });

    afterAll(() => {
        if (previousNoProxy === undefined) delete process.env.NO_PROXY;
        else process.env.NO_PROXY = previousNoProxy;
        if (previousLowerNoProxy === undefined) delete process.env.no_proxy;
        else process.env.no_proxy = previousLowerNoProxy;
    });

    test('normalizes keys safely and blocks traversal or empty keys', () => {
        expect(
            normalizeObjectKey(
                '/clinic-a/',
                '/patients/123/',
                'documents/doc.pdf',
            ),
        ).toBe('clinic-a/patients/123/documents/doc.pdf');
        expect(() => normalizeObjectKey('', '../etc/passwd')).toThrow();
        expect(() => normalizeObjectKey('', 'a\\..\\b')).toThrow();
        expect(() => normalizeObjectKey('/', '')).toThrow();
    });

    test('validates STORAGE_DRIVER and S3_* env config coherently', () => {
        const baseEnv: Record<string, string> = {
            DB_HOST: '127.0.0.1',
            DB_PORT: '5432',
            DB_DATABASE: 'operations_test',
            DB_USERNAME: 'ci',
            DB_PASSWORD: 'ci-password',
            APP_KEY: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
            STORAGE_DRIVER: 'auto',
            S3_ENDPOINT: '',
            S3_BUCKET: '',
            S3_ACCESS_KEY_ID: '',
            S3_SECRET_ACCESS_KEY: '',
            S3_PREFIX: '',
        };
        const autoEmpty = loadConfig(baseEnv);
        expect(autoEmpty.storage).toBeNull();
        expect(createObjectStorage(autoEmpty.storage)).toBe(
            databaseObjectStorage,
        );

        expect(() =>
            loadConfig({
                ...baseEnv,
                STORAGE_DRIVER: 's3',
            }),
        ).toThrow('STORAGE_DRIVER=s3');

        expect(() =>
            loadConfig({
                ...baseEnv,
                STORAGE_DRIVER: 'auto',
                S3_BUCKET: 'my-bucket',
            }),
        ).toThrow('S3_BUCKET, S3_ACCESS_KEY_ID');

        const configured = loadConfig({
            ...baseEnv,
            STORAGE_DRIVER: 's3',
            S3_ENDPOINT: 'https://minio.clinic.local:9000',
            S3_REGION: 'ap-southeast-1',
            S3_BUCKET: 'clinic-docs',
            S3_ACCESS_KEY_ID: 'minio-key',
            S3_SECRET_ACCESS_KEY: 'minio-secret',
            S3_PREFIX: 'tenant-files',
            S3_VIRTUAL_HOSTED_STYLE: 'false',
        });
        expect(configured.storage).toEqual({
            driver: 's3',
            bucket: 'clinic-docs',
            region: 'ap-southeast-1',
            endpoint: 'https://minio.clinic.local:9000',
            accessKeyId: 'minio-key',
            secretAccessKey: 'minio-secret',
            prefix: 'tenant-files',
            virtualHostedStyle: false,
        });
    });

    test('stores, retrieves, checks existence, and deletes objects through Bun native S3Client', async () => {
        const mock = startMockS3Server();
        try {
            const storage = new S3ObjectStorage({
                driver: 's3',
                bucket: 'clinic-docs',
                region: 'auto',
                endpoint: mock.url,
                accessKeyId: 'access-key',
                secretAccessKey: 'secret-key',
                prefix: 'clinic-prefix',
                virtualHostedStyle: false,
            });
            const key = storage.keyFor(
                'tenant-1',
                'patients',
                'p-1',
                'doc.pdf',
            );
            expect(key).toBe('clinic-prefix/tenant-1/patients/p-1/doc.pdf');
            const payload = new TextEncoder().encode('%PDF-1.4\nS3TEST');

            await storage.put(key, payload, 'application/pdf');
            expect(mock.objects.has(`/clinic-docs/${key}`)).toBe(true);
            expect(await storage.exists(key)).toBe(true);
            expect(await storage.get(key)).toEqual(payload);
            expect(
                await storage.get(storage.keyFor('tenant-1', 'missing.pdf')),
            ).toBeNull();

            await storage.delete(key);
            expect(mock.objects.has(`/clinic-docs/${key}`)).toBe(false);
            expect(await storage.exists(key)).toBe(false);
        } finally {
            mock.stop();
        }
    });
});
