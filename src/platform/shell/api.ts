import { createORPCClient, ORPCError } from '@orpc/client';
import type { JsonifiedClient } from '@orpc/openapi-client';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import type { RouterClient } from '@orpc/server';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { defaultTranslator, type TranslateFn } from '@operations-metta/ui/i18n';
import { z } from 'zod';
import type { Router } from '../../main.ts';
import { errorActionSchema, type ErrorAction } from '../error-action/index.ts';
import contract from './api-contract.generated.json';

type ErrorBody = {
    message?: unknown;
    errors?: Record<string, string[]>;
    actions?: unknown;
    error?: { code?: unknown; message?: unknown; field?: unknown };
};

function errorBody(value: unknown): ErrorBody {
    return value !== null && typeof value === 'object' ? value : {};
}

// Aksi yang tidak dikenal peramban ini, misalnya kunci halaman dari server yang lebih baru, dibuang seluruhnya; pesannya
// tetap tampil dan menyebut dokumennya.
const errorActionsSchema = z.array(errorActionSchema).catch([]);

/**
 * Kegagalan dari API, padanan `CoreApiError` CoreERP: pesan pertama dari validasi (422), atau pesan
 * `{ error: { code, message } }`, beserta status, error per field, kodenya, dan aksi yang membuka record penyebabnya.
 */
export class ApiError extends ORPCError<'API_ERROR', ErrorBody> {
    readonly errors: Record<string, string[]>;
    readonly errorCode: string | null;
    readonly actions: readonly ErrorAction[];

    constructor(status: number, body: unknown) {
        const data = errorBody(body);
        const firstError = data.errors
            ? Object.values(data.errors)[0]?.[0]
            : undefined;
        super('API_ERROR', {
            status,
            data,
            message:
                typeof firstError === 'string'
                    ? firstError
                    : typeof data.error?.message === 'string'
                      ? data.error.message
                      : typeof data.message === 'string' && data.message
                        ? data.message
                        : 'Permintaan belum berhasil.',
        });
        this.errors = data.errors ?? {};
        this.actions = errorActionsSchema.parse(data.actions ?? []);
        this.errorCode =
            typeof data.error?.code === 'string' ? data.error.code : null;
    }
}

function cookie(name: string): string | null {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(
        document.cookie,
    );
    return match?.[1] ? decodeURIComponent(match[1]) : null;
}

// Impor JSON melebarkan method dan path menjadi string biasa, jadi bentuk minifyContractRouter diperiksa sekali saat
// modul dimuat. Hanya empat field route ini yang dibaca OpenAPILink.
const contractSchema = z.record(
    z.string(),
    z.object({
        '~orpc': z.object({
            errorMap: z.object({}),
            meta: z.object({}),
            route: z.object({
                method: z
                    .enum(['HEAD', 'GET', 'POST', 'PUT', 'DELETE', 'PATCH'])
                    .optional(),
                path: z.templateLiteral(['/', z.string()]).optional(),
                inputStructure: z.enum(['compact', 'detailed']).optional(),
                outputStructure: z.enum(['compact', 'detailed']).optional(),
            }),
        }),
    }),
);

// Sesi dan CSRF memakai mekanisme yang sudah ada di src/platform/identity/: cookie sesi ikut terkirim, dan permintaan
// yang mengubah data membawa header X-XSRF-TOKEN dari cookie XSRF-TOKEN, seperti axios di layar CoreERP.
const link = new OpenAPILink(contractSchema.parse(contract), {
    url: () => window.location.origin,
    headers: () => {
        const token = cookie('XSRF-TOKEN');
        return {
            accept: 'application/json',
            ...(token ? { 'x-xsrf-token': token } : {}),
        };
    },
    fetch: (request, init) =>
        globalThis.fetch(request, { ...init, credentials: 'same-origin' }),
    customErrorResponseBodyDecoder: (body, response) =>
        new ApiError(response.status, body),
});

// Klien bertipe dari router oRPC di src/main.ts: input dan output setiap procedure datang dari sana, tidak ditulis
// ulang di layar.
export const api: JsonifiedClient<RouterClient<Router>> =
    createORPCClient(link);
export const orpc = createTanstackQueryUtils(api);

// Body jawaban sebuah procedure, untuk tipe data di layar.
export type ApiBody<K extends keyof typeof api> = Awaited<
    ReturnType<(typeof api)[K]>
>['body'];

export type ShellData = ApiBody<'shell'>;

export const shellQuery = orpc.shell.queryOptions({
    select: (response) => response.body,
    staleTime: 60_000,
});

export function isSessionExpired(caught: unknown): boolean {
    return (
        caught instanceof ApiError &&
        (caught.status === 401 || caught.status === 419)
    );
}

export function errorText(
    caught: unknown,
    fallback: string,
    t: TranslateFn = defaultTranslator,
): string {
    if (isSessionExpired(caught))
        return t(
            'Sesi login sudah berakhir. Masuk lagi untuk melanjutkan; isian di layar ini belum hilang.',
        );
    if (caught instanceof ApiError)
        return caught.status >= 500
            ? t(
                  '{fallback} Terjadi gangguan sistem. Hubungi pengelola aplikasi.',
                  { fallback },
              )
            : caught.message || fallback;
    // eslint-disable-next-line no-console -- satu-satunya jejak kesalahan di luar API yang bisa dibaca dari peramban.
    console.error(`[errorText] ${fallback}`, caught);
    return fallback;
}
