import { z } from 'zod';
import type { S3StorageConfig } from '../storage/index.ts';

const environmentSchema = z.object({
    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive(),
    DB_DATABASE: z.string().min(1),
    DB_USERNAME: z.string().min(1),
    DB_PASSWORD: z.string().min(1),
    APP_KEY: z.string().min(1),
    APP_PREVIOUS_KEYS: z.literal('').default(''),
    SESSION_DRIVER: z.literal('database').default('database'),
    SESSION_ENCRYPT: z.literal('false').default('false'),
    CACHE_STORE: z.literal('database').default('database'),
    CACHE_PREFIX: z.string().default('laravel-cache-'),
    COREERP_LICENSE_REQUIRED: z.literal('false').default('false'),
    // Domain dasar alamat lingkungan: `<tenant>.<BASE_DOMAIN>` dan `<tenant>.<kind>.<BASE_DOMAIN>`. Kosong berarti
    // alamat tidak dipakai dan semua request memakai database runtime, seperti di test dan server satu lingkungan.
    BASE_DOMAIN: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^([a-z0-9-]+(\.[a-z0-9-]+)*)?$/)
        .default(''),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().positive().default(8000),
    // Folder hasil build peramban (manifest.json dan berkas ber-hash), relatif ke folder kerja proses.
    CLIENT_DIR: z.string().min(1).default('dist/client'),
    // Awalan __Host- membuat peramban menolak cookie ini bila dikirim tanpa Secure, dengan Domain, atau dari subdomain
    // lain, sehingga lingkungan di subdomain sebelah tidak bisa menimpa sesi (USENIX Security 2021, "Can I Take Your
    // Subdomain?"). localhost dan *.localhost dianggap aman oleh peramban, jadi Secure tetap berlaku di laptop.
    SESSION_COOKIE: z.string().default('__Host-session'),
    SESSION_LIFETIME: z.coerce.number().int().positive().default(120),
    SESSION_SECURE_COOKIE: z.enum(['true', 'false']).default('false'),
    SESSION_LOTTERY_HITS: z.coerce.number().int().min(0).default(2),
    SESSION_LOTTERY_OUT_OF: z.coerce.number().int().positive().default(100),
    DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    DB_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(1000).default(80),
    // Database referensi read-only bersama (SNOMED CT, ICD-10, SDKI, KFA, glosarium) untuk deployment SaaS multi-tenant.
    // Kosong berarti memakai database tenant/runtime masing-masing (mode on-prem atau single-DB).
    REFERENCE_DB_DATABASE: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().min(1).optional(),
    ),
    TRACE_FILE: z.string().optional(),
    SESSION_BACKEND: z.enum(['database', 'valkey']).default('database'),
    VALKEY_HOST: z.string().min(1).default('valkey'),
    VALKEY_PORT: z.coerce.number().int().positive().default(6379),
    SESSION_KEY_PREFIX: z.string().default('coreerp-session:'),
    // Worker lingkungan (src/worker.ts): alamat proses agen control plane, id host runtime yang dicetak
    // `add-runtime-host`, berkas kunci privat RSA (PEM) pasangan kunci publik yang didaftarkan, dan jeda antar-claim
    // saat antrean kosong. Proses http tidak membacanya.
    CONTROL_PLANE_URL: z.url().optional(),
    WORKER_HOST_ID: z.uuid().optional(),
    WORKER_PRIVATE_KEY_PATH: z.string().min(1).optional(),
    WORKER_POLL_SECONDS: z.coerce.number().int().min(1).max(3600).default(10),
    // Seberapa sering worker melaporkan rilis dan keadaan lingkungan host ini ke control plane.
    WORKER_REPORT_SECONDS: z.coerce
        .number()
        .int()
        .min(30)
        .max(86400)
        .default(300),
    // Rilis yang dijalankan image ini; diisi saat image dibangun (build arg RELEASE).
    OPERATIONS_RELEASE: z.string().min(1).max(80).default('unreleased'),
    // Pelaporan kesalahan ke Sentry. Kosong berarti mati, dan itu bawaannya.
    SENTRY_DSN: z.url().optional(),
    SENTRY_ENVIRONMENT: z.string().min(1).optional(),
    SENTRY_RELEASE: z.string().min(1).optional(),
    // Masuk lewat SSO perusahaan (penyedia OIDC). Isi ketiganya, atau kosongkan ketiganya untuk mematikan SSO: rute
    // /sso/* lalu dijawab 404 dan halaman masuk hanya menampilkan kata sandi. Alamat balik tidak disetel, karena
    // diturunkan dari BASE_DOMAIN: https://<BASE_DOMAIN>/sso/callback.
    SSO_ISSUER: z.url().optional(),
    SSO_CLIENT_ID: z.string().min(1).optional(),
    SSO_CLIENT_SECRET: z.string().min(1).optional(),
    // Gotenberg yang mengubah dokumen cetak Word menjadi PDF (src/platform/reporting/). Kosong berarti cetak hanya bisa
    // diunduh sebagai Word. Tenggatnya menutup start dingin LibreOffice yang terukur sekitar 13 detik.
    RENDERER_URL: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.url().optional(),
    ),
    RENDERER_TIMEOUT_SECONDS: z.coerce
        .number()
        .int()
        .min(5)
        .max(300)
        .default(30),
    // Object storage S3-native (AWS S3, Cloudflare R2, MinIO, RustFS, Ceph, dsb.) untuk dokumen pasien di luar
    // disk/database server. Pada mode auto, jika S3_* dikosongkan maka dokumen disimpan ke tabel database.
    STORAGE_DRIVER: z.enum(['auto', 's3', 'database']).default('auto'),
    S3_ENDPOINT: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.url().optional(),
    ),
    S3_REGION: z.string().trim().min(1).default('auto'),
    S3_BUCKET: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().trim().min(1).optional(),
    ),
    S3_ACCESS_KEY_ID: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().trim().min(1).optional(),
    ),
    S3_SECRET_ACCESS_KEY: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().trim().min(1).optional(),
    ),
    S3_PREFIX: z.string().trim().default(''),
    S3_VIRTUAL_HOSTED_STYLE: z.enum(['true', 'false']).default('false'),
});

// Cukup untuk membuka koneksi database, tanpa APP_KEY dan setelan server: dipakai migrate dan dev:setup.
export const databaseSettingsSchema = environmentSchema.pick({
    DB_HOST: true,
    DB_PORT: true,
    DB_DATABASE: true,
    DB_USERNAME: true,
    DB_PASSWORD: true,
});
export type DatabaseSettings = z.infer<typeof databaseSettingsSchema>;

export function loadConfig(
    environment: Record<string, string | undefined> = process.env,
) {
    const values = environmentSchema.parse(environment);
    const key = values.APP_KEY.startsWith('base64:')
        ? Buffer.from(values.APP_KEY.slice(7), 'base64')
        : Buffer.from(values.APP_KEY);
    if (key.length !== 32) {
        throw new Error('APP_KEY must contain a 32-byte AES-256 key.');
    }
    return {
        ...values,
        key,
        sso: ssoSettings(values),
        storage: storageSettings(values),
        renderer: values.RENDERER_URL
            ? {
                  url: values.RENDERER_URL,
                  timeoutMs: values.RENDERER_TIMEOUT_SECONDS * 1000,
              }
            : null,
    };
}

export type SsoSettings = {
    issuer: string;
    clientId: string;
    clientSecret: string;
};

function storageSettings(
    values: z.infer<typeof environmentSchema>,
): S3StorageConfig | null {
    if (values.STORAGE_DRIVER === 'database') return null;
    const {
        S3_ENDPOINT,
        S3_REGION,
        S3_BUCKET,
        S3_ACCESS_KEY_ID,
        S3_SECRET_ACCESS_KEY,
        S3_PREFIX,
        S3_VIRTUAL_HOSTED_STYLE,
    } = values;
    const anyConfigured = Boolean(
        S3_ENDPOINT ||
        S3_BUCKET ||
        S3_ACCESS_KEY_ID ||
        S3_SECRET_ACCESS_KEY ||
        S3_PREFIX,
    );
    if (values.STORAGE_DRIVER === 'auto' && !anyConfigured) return null;
    if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
        throw new Error(
            values.STORAGE_DRIVER === 's3'
                ? 'Isi S3_BUCKET, S3_ACCESS_KEY_ID, dan S3_SECRET_ACCESS_KEY saat STORAGE_DRIVER=s3.'
                : 'Isi S3_BUCKET, S3_ACCESS_KEY_ID, dan S3_SECRET_ACCESS_KEY bersamaan, atau kosongkan ketiganya.',
        );
    }
    return {
        driver: 's3',
        bucket: S3_BUCKET,
        region: S3_REGION,
        endpoint: S3_ENDPOINT,
        accessKeyId: S3_ACCESS_KEY_ID,
        secretAccessKey: S3_SECRET_ACCESS_KEY,
        prefix: S3_PREFIX,
        virtualHostedStyle: S3_VIRTUAL_HOSTED_STYLE === 'true',
    };
}

function ssoSettings(
    values: z.infer<typeof environmentSchema>,
): SsoSettings | null {
    const { SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET } = values;
    if (!SSO_ISSUER && !SSO_CLIENT_ID && !SSO_CLIENT_SECRET) return null;
    if (!SSO_ISSUER || !SSO_CLIENT_ID || !SSO_CLIENT_SECRET)
        throw new Error(
            'Isi SSO_ISSUER, SSO_CLIENT_ID, dan SSO_CLIENT_SECRET bersamaan, atau kosongkan ketiganya.',
        );
    // Alamat balik diturunkan dari domain dasar, jadi SSO tanpa domain dasar tidak punya alamat balik.
    if (!values.BASE_DOMAIN)
        throw new Error('SSO membutuhkan BASE_DOMAIN untuk alamat baliknya.');
    return {
        issuer: SSO_ISSUER,
        clientId: SSO_CLIENT_ID,
        clientSecret: SSO_CLIENT_SECRET,
    };
}

export type Config = ReturnType<typeof loadConfig>;
