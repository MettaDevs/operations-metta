import * as React from 'react';
import { uiEnCatalog } from './locale/en.ts';

export const supportedLanguages = ['id', 'en'] as const;
export type Language = (typeof supportedLanguages)[number];

export const formatRegions = ['id-ID', 'en-US', 'en-GB'] as const;
export type FormatRegion = (typeof formatRegions)[number];

export type CatalogEntry = string | Record<string, string>;
export type Catalog = Record<string, CatalogEntry>;
export type TranslateParams = Record<string, string | number>;
export type TranslateFn = (
    source: string,
    params?: TranslateParams,
    context?: string,
) => string;

export function normalizeLanguage(value: unknown): Language {
    return value === 'en' ? 'en' : 'id';
}

export function normalizeFormatRegion(
    value: unknown,
    fallbackLanguage: Language = 'id',
): FormatRegion {
    if (value === 'id-ID' || value === 'en-US' || value === 'en-GB')
        return value;
    return fallbackLanguage === 'en' ? 'en-US' : 'id-ID';
}

export function interpolate(
    template: string,
    params?: TranslateParams,
): string {
    if (!params) return template;
    return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key: string) =>
        Object.hasOwn(params, key) ? String(params[key]) : match,
    );
}

function lookupCatalog(
    catalogs: readonly Catalog[],
    source: string,
    context?: string,
): string | undefined {
    for (let index = catalogs.length - 1; index >= 0; index -= 1) {
        const entry = catalogs[index]?.[source];
        if (typeof entry === 'string') return entry;
        if (entry && typeof entry === 'object') {
            if (context && typeof entry[context] === 'string')
                return entry[context];
            if (typeof entry.default === 'string') return entry.default;
        }
    }
    return undefined;
}

export function createTranslator(
    language: Language,
    catalogs: readonly Catalog[] = [],
): TranslateFn {
    if (language === 'id') {
        return (source, params) => interpolate(source, params);
    }
    const merged = [uiEnCatalog, ...catalogs];
    return (source, params, context) => {
        const translated = lookupCatalog(merged, source, context);
        return interpolate(translated ?? source, params);
    };
}

export const defaultTranslator: TranslateFn = createTranslator('id');

export type I18nContextValue = {
    language: Language;
    formatRegion: FormatRegion;
    t: TranslateFn;
};

const I18nContext = React.createContext<I18nContextValue>({
    language: 'id',
    formatRegion: 'id-ID',
    t: defaultTranslator,
});

export function I18nProvider({
    language = 'id',
    formatRegion = 'id-ID',
    catalogs = [],
    children,
}: {
    language?: Language;
    formatRegion?: FormatRegion;
    catalogs?: readonly Catalog[];
    children?: React.ReactNode;
}) {
    const value = React.useMemo<I18nContextValue>(
        () => ({
            language,
            formatRegion,
            t: createTranslator(language, catalogs),
        }),
        [language, formatRegion, catalogs],
    );
    return (
        <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
    );
}

export function useI18n(): I18nContextValue {
    return React.useContext(I18nContext);
}

export function useT(): TranslateFn {
    return React.useContext(I18nContext).t;
}
