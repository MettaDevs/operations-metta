---
name: operations-metta-i18n
description: >
  Standar wajib multi-bahasa (`id` sebagai bawaan dan `en`) serta format regional (`id-ID`, `en-US`, `en-GB`) untuk
  setiap komponen UI, class, helper, service domain, route oRPC, halaman `.page.tsx`, modul, dan test di `operations-metta`.
  WAJIB dibaca dan diikuti setiap kali membuat atau mengubah berkas `.tsx`, komponen `@operations-metta/ui`, class/service
  yang menghasilkan pesan kesalahan atau label tindakan, menu navigasi module, maupun fitur baru lewat `bun run new-feature`.
---

# Standar i18n `operations-metta` (`id` + `en`)

Rancangan lengkap dan alasannya ada di [`docs/dev/38-multi-bahasa.md`](../../../docs/dev/38-multi-bahasa.md). Skill ini adalah aturan implementasi yang wajib dipenuhi oleh setiap kode baru dan perubahan kode.

## Prinsip inti

1. **Teks sumber adalah kalimat Indonesia yang alami**, ditulis langsung di `t('...')` atau `HttpFailure`. Jangan pernah memakai kunci abstrak seperti `button.save` atau `errors.required`.
2. **Dua bahasa aktif:** `'id'` (bawaan) dan `'en'`, dengan format regional terpisah `'id-ID'` (bawaan), `'en-US'`, dan `'en-GB'`.
3. **Katalog Inggris (`en`) tinggal bersama pemilik teksnya:**
   - Komponen `@operations-metta/ui`: `packages/ui/src/locale/en.ts` (`uiEnCatalog`)
   - Core (`src/`): `src/platform/i18n/en.ts` (`coreEnCatalog`)
   - Module (`modules/<module>/`): `modules/<module>/src/locale/en.ts` (`export const <module>EnCatalog = { ... } as const satisfies Catalog`), didaftarkan satu kali di `src/main.ts` lewat `registerLocaleCatalog(<module>EnCatalog)` dari `@core/platform/i18n/index.ts`.
4. **Yang tidak diterjemahkan:** istilah teknis baku sesuai [`AGENTS.md`](../../../AGENTS.md#bahasa) (`push`, `pull`, `GET`/`POST`/`PUT`, `scope`, `prefix`, `token`, `signing secret`, `signature`, `body`, `timestamp`, `cursor`, `rate limit`, `ack`, `webhook`, `endpoint`), kode/nomor dokumen, nama yang diketik pengguna, dan pesan endpoint mesin (`/api/internal/*`, `/api/integration/*`).

---

## Aturan per peran berkas / konstruksi kode

### 1. Komponen UI & layar (`.tsx`)

- Impor `useT` (atau `useI18n` bila butuh `language` / `formatRegion`) dari `@operations-metta/ui/i18n`:

```tsx
import { useI18n, useT } from '@operations-metta/ui/i18n';
```

- Bungkus **semua** teks JSX telanjang dan seluruh properti teks pengguna berikut dengan `t(...)`:
  - `title`, `label`, `placeholder`, `focusedPlaceholder`, `description`, `emptyMessage`, `searchPlaceholder`, `confirmLabel`, `operation`, `aria-label`
  - header kolom `DataTable`, label aksi baris, badge status, dialog konfirmasi `useConfirmation`, serta pesan `toast.*`.
- Parameter berubah **selalu memakai placeholder bernama**, tidak pernah disambung string (`+` atau template string tanpa `t`), karena urutan kata berbeda antarbahasa:

```tsx
toast.success(t('Mata uang {code} tersimpan.', { code }));
```

- Homograf (satu kata Indonesia dengan makna Inggris berbeda) diberi argumen ketiga `context`, dengan bentuk objek `{ default: '...', <context>: '...' }` di katalog `en.ts`:

```tsx
t('Cetak', undefined, 'action'); // default: 'Reporting', action: 'Print'
```

- Untuk pemetaan enum/union tetap di komponen atau helper, gunakan `switch` eksplisit yang mengembalikan pemanggilan `t('...')` literal agar `check:i18n` dapat memverifikasi setiap kunci secara statis dan `oxlint` memastikan `switch` lengkap tanpa `as`:

```tsx
function statusLabel(status: Status, t: TranslateFn): string {
    switch (status) {
        case 'active':
            return t('Aktif');
        case 'inactive':
            return t('Nonaktif');
    }
}
```

### 2. Class, helper non-React, dan fungsi murni (`.ts` / `.tsx`)

- **Class atau helper di sisi UI/shared** yang menghasilkan pesan, validasi form, atau formatter tidak boleh menulis kalimat hardcoded atau memanggil hook React di luar komponen. Terima translator lewat parameter bertipe `TranslateFn = defaultTranslator` (dari `@operations-metta/ui/i18n`):

```ts
import { defaultTranslator, type TranslateFn } from '@operations-metta/ui/i18n';

export function buildErrorSummary(
    count: number,
    t: TranslateFn = defaultTranslator,
): string {
    return t('{count} isian belum lengkap.', { count });
}
```

- Jika class UI merender format angka, mata uang, atau tanggal, terima/teruskan `formatRegion: FormatRegion = 'id-ID'` dari `useI18n()` dan gunakan `displayNumber`, `displayAmount`, `parseDisplayNumber`, atau `.toLocaleString(formatRegion, ...)` — **jangan pernah** menulis `'id-ID'` atau `'en-US'` secara statis di layar atau class presenter.

### 3. Class & service backend (`.service.ts`, domain `.ts`)

- **Service tidak menerima argumen bahasa.** Service, domain class, dan repository tetap netral bahasa: lempar `validation(...)`, `abort(...)`, `coded(...)`, `conflict(...)`, atau `refuse(...)` dengan kalimat sumber bahasa Indonesia.
- Terjemahan pesan error HTTP terjadi satu kali di batas HTTP (`src/platform/http/rpc.ts`) lewat `translateHttpFailureBody(...)` berdasarkan `resolveRequestLanguage(request, session, db)`:
  - Urutan prioritas bahasa: `users.language` → `legal_entities.language` → cookie `metta_lang` (halaman sebelum login) → `'id'`.
  - Endpoint `/api/internal/*` dan `/api/integration/*` sengaja dilewati (tetap pesan sumber + `code` stabil).
- **Setiap kali Anda menambah atau mengubah pesan `HttpFailure` atau `refuse` (`action.label`) di class/service**, wajib tambahkan pasangan tepat string Indonesia → terjemahan Inggrisnya ke `src/platform/i18n/en.ts` (atau `modules/<module>/src/locale/en.ts`).
- Untuk pesan penolakan dengan pola variabel berparameter di batas HTTP (seperti rate limit), tambahkan pencocokan pola atau pembangun pesan terstruktur di `translateMessage` (`src/platform/i18n/index.ts`).
- Untuk proses latar belakang atau ekspor dokumen tanpa sesi HTTP (seperti worker ekspor), terima `language: Language` dan `formatRegion: FormatRegion` secara eksplisit di lapisan rendering/ekspor.

### 4. Halaman baru, navigation module, dan allowlist

- Jangan pernah menambahkan berkas `.tsx` baru ke `scripts/check-ui-i18n-allowlist.json` — berkas baru **langsung wajib** memenuhi `bun run check:ui`.
- Saat memigrasikan layar lama yang masih ada di `scripts/check-ui-i18n-allowlist.json`, selesaikan seluruh literal `.tsx`-nya lalu hapus path berkas tersebut dari allowlist agar daftar terus menyusut menuju nol.
- `apps.navigation` di migration module tetap menyimpan label Indonesia sebagai teks sumber. Shell (`src/platform/access/shell.routes.ts`) menerjemahkan `navigation` dan `uninstalled_apps` saat merakit `GET /api/v1/shell`, jadi semua judul area, grup, dan item menu baru wajib masuk katalog `en.ts`.

---

## Pemeriksaan wajib sebelum selesai

1. `bun run check:ui` — memastikan 0 teks JSX telanjang maupun properti UI string literal pada berkas baru dan berkas yang sudah dimigrasi.
2. `bun run check:i18n` — memastikan setiap panggilan `t('...')` literal ada di katalog `en` dan daftar parameter `{...}` cocok 100%.
3. `bun run check:boundaries`, `bun run lint`, `bun run typecheck`, dan `bun run format:check`.
4. Test untuk perilaku baru harus membuktikan setidaknya teks default (`id`) dan terjemahan (`en`) serta format regional bila menyentuh angka/tanggal/UI.
