import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActionButton } from '../src/components/action-button.tsx';
import {
    createSaveFeedback,
    FormErrorSummary,
} from '../src/components/form-feedback.tsx';
import {
    createTranslator,
    I18nProvider,
    normalizeFormatRegion,
    normalizeLanguage,
    type Catalog,
} from '../src/i18n.tsx';

describe('UI i18n runtime', () => {
    test('normalizes supported languages and regional formats safely', () => {
        expect(normalizeLanguage('en')).toBe('en');
        expect(normalizeLanguage('id')).toBe('id');
        expect(normalizeLanguage('fr')).toBe('id');
        expect(normalizeLanguage(null)).toBe('id');

        expect(normalizeFormatRegion('id-ID', 'en')).toBe('id-ID');
        expect(normalizeFormatRegion('en-GB', 'id')).toBe('en-GB');
        expect(normalizeFormatRegion('unknown', 'en')).toBe('en-US');
        expect(normalizeFormatRegion(undefined, 'id')).toBe('id-ID');
    });

    test('resolves context variants, extension catalogs, and placeholder interpolation', () => {
        const extra: Catalog = {
            Simpan: 'Save record',
            Kembali: {
                default: 'Back',
                return: 'Return',
            },
            'Periksa {count} baris': 'Check {count} rows',
        };
        const tId = createTranslator('id', [extra]);
        expect(tId('Simpan')).toBe('Simpan');
        expect(tId('Periksa {count} baris', { count: 3 })).toBe(
            'Periksa 3 baris',
        );

        const tEn = createTranslator('en', [extra]);
        expect(tEn('Simpan')).toBe('Save record');
        expect(tEn('Baru')).toBe('New');
        expect(tEn('Kembali')).toBe('Back');
        expect(tEn('Kembali', undefined, 'return')).toBe('Return');
        expect(tEn('Periksa {count} baris', { count: 3 })).toBe('Check 3 rows');
    });

    test('renders ActionButton and FormErrorSummary in Indonesian by default and English under I18nProvider', () => {
        const indonesianMarkup = renderToStaticMarkup(
            React.createElement(
                'div',
                null,
                React.createElement(ActionButton, {
                    action: 'save',
                    type: 'button',
                }),
                React.createElement(ActionButton, { action: 'cancel' }),
            ),
        );
        expect(indonesianMarkup).toContain('Simpan');
        expect(indonesianMarkup).toContain('Batal');

        const englishTranslator = createTranslator('en');
        const feedback = createSaveFeedback({
            operation: 'Save failed',
            message: 'Fix highlighted fields.',
            errors: { name: 'Required' },
            t: englishTranslator,
        });
        const englishMarkup = renderToStaticMarkup(
            React.createElement(
                I18nProvider,
                { language: 'en', formatRegion: 'en-US' },
                React.createElement(ActionButton, {
                    action: 'save',
                    type: 'button',
                }),
                React.createElement(ActionButton, { action: 'cancel' }),
                React.createElement(FormErrorSummary, { feedback }),
            ),
        );
        expect(englishMarkup).toContain('Save');
        expect(englishMarkup).toContain('Cancel');
        expect(englishMarkup).toContain('Check 1 fields that need fixing');
        expect(englishMarkup).toContain('Collapse message');
    });
});
