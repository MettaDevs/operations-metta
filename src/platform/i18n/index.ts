import {
    createTranslator,
    normalizeFormatRegion,
    normalizeLanguage,
    type Catalog,
    type FormatRegion,
    type Language,
    type TranslateFn,
} from '@operations-metta/ui/i18n';
import { z } from 'zod';
import type { Database } from '../database/index.ts';
import { coreEnCatalog } from './en.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const registeredCatalogs: Catalog[] = [];

/** Daftarkan kamus Inggris tambahan (mis. menu & error module) dari berkas proses `src/main.ts`. */
export function registerLocaleCatalog(catalog: Catalog): void {
    registeredCatalogs.push(catalog);
}

/** Daftar kamus bawaan Core + terregistrasi untuk dipasok ke `<I18nProvider>` di layar. */
export const coreLocaleCatalogs: readonly Catalog[] = [coreEnCatalog];

export function allLocaleCatalogs(): readonly Catalog[] {
    return [coreEnCatalog, ...registeredCatalogs];
}

export function coreTranslator(language: Language): TranslateFn {
    return createTranslator(language, allLocaleCatalogs());
}

/** Baca preferensi UI non-autentikasi (`metta_lang`) dari header `Cookie` untuk halaman sebelum masuk (`/login`). */
export function languageFromCookieHeader(
    cookieHeader: string | null,
): Language | null {
    if (!cookieHeader) return null;
    const match = /(?:^|;\s*)metta_lang=(id|en)(?:;|$)/.exec(cookieHeader);
    return match?.[1] ? normalizeLanguage(match[1]) : null;
}

const legalEntityLocaleSchema = z.object({
    language: z.string(),
    format_region: z.string(),
});

export async function readLegalEntityLocale(
    db: Database,
    legalEntityId: string | null | undefined,
): Promise<{ language: Language; format_region: FormatRegion } | null> {
    if (!legalEntityId) return null;
    const row = await db.one(
        legalEntityLocaleSchema,
        'select language, format_region from legal_entities where organization_id = $1 limit 1',
        [legalEntityId],
    );
    if (!row) return null;
    const language = normalizeLanguage(row.language);
    return {
        language,
        format_region: normalizeFormatRegion(row.format_region, language),
    };
}

export async function resolveUserLocale(
    db: Database,
    input: {
        userLanguage?: Language | null;
        preferenceLanguage?: string;
        preferenceFormatRegion?: string;
        legalEntityId?: string | null;
    },
): Promise<{ language: Language; format_region: FormatRegion }> {
    const entity =
        input.userLanguage == null ||
        !input.preferenceFormatRegion ||
        input.preferenceFormatRegion === 'inherit'
            ? await readLegalEntityLocale(db, input.legalEntityId)
            : null;
    const explicitLanguage =
        input.userLanguage ??
        (input.preferenceLanguage === 'id' || input.preferenceLanguage === 'en'
            ? input.preferenceLanguage
            : null);
    const language = explicitLanguage ?? entity?.language ?? 'id';
    const formatRegion =
        input.preferenceFormatRegion === 'id-ID' ||
        input.preferenceFormatRegion === 'en-US' ||
        input.preferenceFormatRegion === 'en-GB'
            ? input.preferenceFormatRegion
            : (entity?.format_region ?? normalizeFormatRegion(null, language));
    return { language, format_region: formatRegion };
}

export async function resolveRequestLanguage(
    request: Request,
    session: {
        user?: { language?: Language | null } | null;
        data?: { workspace?: { legal_entity_id?: string | null } };
    } | null,
    db?: Database,
): Promise<Language> {
    const userLanguage = session?.user?.language;
    if (userLanguage === 'id' || userLanguage === 'en') {
        return userLanguage;
    }
    if (session?.user) {
        const entity =
            db && session.data?.workspace?.legal_entity_id
                ? await readLegalEntityLocale(
                      db,
                      session.data.workspace.legal_entity_id,
                  )
                : null;
        return entity?.language ?? 'id';
    }
    return languageFromCookieHeader(request.headers.get('cookie')) ?? 'id';
}

const rateLimitMessagePattern =
    /^Terlalu banyak percobaan masuk\. Coba lagi dalam (\d+) detik\.$/;

// Penolakan barang tanpa stok di dokumen stok (item-ledger.posting.ts), yang menyebut kode barangnya.
const nonStockItemMessagePattern =
    /^Barang (.+) berjenis (jasa|non persediaan) dan tidak punya stok, jadi tidak bisa dipakai di dokumen stok\.$/;

export function translateMessage(text: string, t: TranslateFn): string {
    const nonStock = nonStockItemMessagePattern.exec(text);
    if (nonStock?.[1]) {
        return nonStock[2] === 'jasa'
            ? t(
                  'Barang {code} berjenis jasa dan tidak punya stok, jadi tidak bisa dipakai di dokumen stok.',
                  { code: nonStock[1] },
              )
            : t(
                  'Barang {code} berjenis non persediaan dan tidak punya stok, jadi tidak bisa dipakai di dokumen stok.',
                  { code: nonStock[1] },
              );
    }
    const rateLimit = rateLimitMessagePattern.exec(text);
    if (rateLimit?.[1]) {
        return t(
            'Terlalu banyak percobaan masuk. Coba lagi dalam {seconds} detik.',
            { seconds: rateLimit[1] },
        );
    }
    return t(text);
}

export function translateHttpFailureBody(
    body: object,
    language: Language,
): object {
    if (language === 'id' || !isRecord(body)) return body;
    const t = coreTranslator(language);
    const next: Record<string, unknown> = { ...body };
    let translatedFirstError: string | null = null;
    let totalErrors = 0;

    if (isRecord(body.errors)) {
        const translatedErrors: Record<string, string[]> = {};
        for (const [field, raw] of Object.entries(body.errors)) {
            if (!Array.isArray(raw)) continue;
            const mapped = raw
                .filter((entry): entry is string => typeof entry === 'string')
                .map((entry) => translateMessage(entry, t));
            translatedErrors[field] = mapped;
            if (translatedFirstError === null && mapped[0]) {
                translatedFirstError = mapped[0];
            }
            totalErrors += mapped.length;
        }
        next.errors = translatedErrors;
    }

    if (typeof body.message === 'string') {
        if (translatedFirstError !== null && totalErrors > 0) {
            const remaining = totalErrors - 1;
            next.message =
                remaining > 0
                    ? `${translatedFirstError} (and ${remaining} more ${remaining === 1 ? 'error' : 'errors'})`
                    : translatedFirstError;
        } else {
            next.message = translateMessage(body.message, t);
        }
    }

    if (isRecord(body.error) && typeof body.error.message === 'string') {
        next.error = {
            ...body.error,
            message: translateMessage(body.error.message, t),
        };
    }

    if (Array.isArray(body.actions)) {
        next.actions = body.actions.map((action) =>
            isRecord(action) && typeof action.label === 'string'
                ? { ...action, label: translateMessage(action.label, t) }
                : action,
        );
    }

    return next;
}
