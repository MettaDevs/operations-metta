import type { ReactNode } from 'react';
import type { z } from 'zod';
import type { RecordPageKey } from '../error-action/index.ts';

export const pageUsageCategories = [
    'list',
    'task',
    'report',
    'administration',
    'dashboard',
] as const;
export type PageUsageCategory = (typeof pageUsageCategories)[number];

declare module '@tanstack/react-router' {
    // Menambah field ke tipe milik pustaka hanya bisa lewat `interface`; `type` akan menimpanya.
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
    interface StaticDataRouteOption {
        // Judul halaman di tab peramban.
        title?: string;
        usageCategory?: PageUsageCategory;
    }
}

/**
 * Satu layar. Berkasnya bernama `<fitur>.page.tsx` di folder fiturnya dan meng-export `page`:
 *
 * ```tsx
 * export const page = definePage({
 *     path: '/sysadmin/organization/legal-entities',
 *     previousPaths: ['/settings/legal-entities'],
 *     layout: 'app',
 *     title: 'Legal entity',
 *     validateSearch: z.object({ q: z.string().optional() }),
 *     component: LegalEntitiesPage,
 * });
 * ```
 *
 * `path` adalah URL layar dan ditulis sebagai teks literal, karena scripts/generate-client.ts membacanya tanpa
 * menjalankan halaman. Nama dan folder berkas tidak menentukan URL. `previousPaths` (opsional, juga teks literal) adalah
 * URL lama halaman itu: membukanya dialihkan ke `path` beserta search params-nya, supaya tautan dan bookmark lama tetap
 * jalan. `layout: 'app'` memasang halaman di dalam Shell dan
 * mewajibkan login; `'auth'` untuk halaman sebelum login. `validateSearch` (schema zod) memeriksa search params
 * halaman; di dalam komponen, `getRouteApi(path).useSearch()` memberi nilainya dengan tipe dari schema itu.
 */
export function definePage<
    // Tipe kembalian disimpulkan dari `page`, jadi path literal dan schema search sampai ke route tree lewat dua parameter ini.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
    const TPath extends `/${string}`,
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- alasan yang sama
    TSearch extends z.ZodType | undefined = undefined,
>(page: {
    path: TPath;
    previousPaths?: readonly `/${string}`[];
    layout: 'app' | 'auth';
    title: string;
    usageCategory?: PageUsageCategory;
    validateSearch?: TSearch;
    component: () => ReactNode;
}) {
    return page;
}

/**
 * Satu record yang dapat dibuka sebagai jendela di atas layar mana pun, misalnya dari tombol di kotak error
 * (`ErrorAction` `open`). Ditulis di `.page.tsx` yang sama dengan halamannya, sebagai `export const record`:
 *
 * ```tsx
 * export const record = defineRecordPage({ key: 'core.payment', title: 'Pembayaran', component: PaymentRecord });
 * ```
 *
 * `key` adalah teks literal `<app>.<resource>`, sama dengan securable halamannya: membukanya butuh izin
 * `<key>.read`, dan server hanya menyertakan tombolnya bagi yang memegangnya. scripts/generate-client.ts menuliskan
 * semua kunci ke `src/platform/error-action/record-pages.generated.ts`, jadi kunci yang salah ketik di server gagal
 * typecheck. `component` menerima id record dan tidak membaca params route, karena ia juga tampil di luar route-nya.
 */
export function defineRecordPage(record: {
    key: RecordPageKey;
    title: string;
    component: RecordComponent;
}) {
    return record;
}

export type RecordComponent = (props: { id: string }) => ReactNode;

// Dirakit src/client.tsx dari kunci yang sama dengan record-pages.generated.ts, jadi setiap kunci punya tepat satu record.
export type RecordPages = Record<
    RecordPageKey,
    { title: string; component: RecordComponent }
>;
