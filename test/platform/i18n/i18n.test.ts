import { describe, expect, test } from 'bun:test';
import {
    coreTranslator,
    languageFromCookieHeader,
    resolveRequestLanguage,
    translateHttpFailureBody,
} from '../../../src/platform/i18n/index.ts';

describe('core i18n helpers', () => {
    test('languageFromCookieHeader reads only id or en from metta_lang cookie', () => {
        expect(languageFromCookieHeader(null)).toBeNull();
        expect(
            languageFromCookieHeader('other=1; metta_lang=en; foo=bar'),
        ).toBe('en');
        expect(languageFromCookieHeader('metta_lang=id')).toBe('id');
        expect(languageFromCookieHeader('metta_lang=fr')).toBeNull();
    });

    test('coreTranslator translates context-sensitive labels and falls back to source', () => {
        const en = coreTranslator('en');
        expect(en('Cetak')).toBe('Reporting');
        expect(en('Cetak', undefined, 'action')).toBe('Print');
        expect(en('Tidak dikenal')).toBe('Tidak dikenal');

        const id = coreTranslator('id');
        expect(id('Keluar')).toBe('Keluar');
    });

    test('resolveRequestLanguage prioritizes user > legal entity > cookie > default id', async () => {
        const fakeRequest = new Request('http://localhost/login', {
            headers: { cookie: 'metta_lang=en' },
        });
        expect(
            await resolveRequestLanguage(fakeRequest, {
                user: { language: 'id' },
                data: { workspace: { legal_entity_id: 'le-1' } },
            }),
        ).toBe('id');
        expect(
            await resolveRequestLanguage(fakeRequest, {
                user: { language: 'en' },
            }),
        ).toBe('en');
        expect(await resolveRequestLanguage(fakeRequest, null)).toBe('en');
        expect(
            await resolveRequestLanguage(
                new Request('http://localhost/login'),
                null,
            ),
        ).toBe('id');
    });

    test('translateHttpFailureBody translates validation errors, summary messages, and rate limit waits in en', () => {
        const body = {
            message: 'Isi kode legal entity.',
            errors: {
                company_code: ['Isi kode legal entity.'],
                name: ['Isi nama organisasi.'],
            },
        };
        expect(translateHttpFailureBody(body, 'id')).toEqual(body);
        expect(translateHttpFailureBody(body, 'en')).toEqual({
            message: 'Enter a legal entity code. (and 1 more error)',
            errors: {
                company_code: ['Enter a legal entity code.'],
                name: ['Enter an organization name.'],
            },
        });

        expect(
            translateHttpFailureBody(
                {
                    message:
                        'Terlalu banyak percobaan masuk. Coba lagi dalam 42 detik.',
                },
                'en',
            ),
        ).toEqual({
            message: 'Too many sign-in attempts. Try again in 42 seconds.',
        });
    });

    test('translateHttpFailureBody translates the non-stock item refusal with its item code in en', () => {
        const refusal = (type: string) => ({
            errors: {
                'lines.0.item_id': [
                    `Barang UPAH-01 berjenis ${type} dan tidak punya stok, jadi tidak bisa dipakai di dokumen stok.`,
                ],
            },
        });
        expect(translateHttpFailureBody(refusal('jasa'), 'id')).toEqual(
            refusal('jasa'),
        );
        expect(translateHttpFailureBody(refusal('jasa'), 'en')).toMatchObject({
            errors: {
                'lines.0.item_id': [
                    'Item UPAH-01 is a service item and has no stock, so it cannot be used on stock documents.',
                ],
            },
        });
        expect(
            translateHttpFailureBody(refusal('non persediaan'), 'en'),
        ).toMatchObject({
            errors: {
                'lines.0.item_id': [
                    'Item UPAH-01 is a non-inventory item and has no stock, so it cannot be used on stock documents.',
                ],
            },
        });
    });
});
