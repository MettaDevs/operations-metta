import { describe, expect, test } from 'bun:test';
import { createTranslator } from '@operations-metta/ui/i18n';
import { procurementEnCatalog } from '../../src/locale/en.ts';

// Katalog Inggris module Pengadaan: teks sumber Indonesia tetap untuk `id`, diterjemahkan untuk `en`.
describe('procurement English catalog', () => {
    test('translates menus, screen text with parameters, and server messages in en only', () => {
        const id = createTranslator('id', [procurementEnCatalog]);
        const en = createTranslator('en', [procurementEnCatalog]);
        expect(id('Jenis vendor')).toBe('Jenis vendor');
        expect(en('Jenis vendor')).toBe('Vendor types');
        expect(en('Pengadaan')).toBe('Procurement');
        expect(en('{count} kategori dimuat', { count: 3 })).toBe(
            '3 categories loaded',
        );
        expect(id('{count} kategori dimuat', { count: 3 })).toBe(
            '3 kategori dimuat',
        );
        expect(en('Kode ini sudah dipakai jenis vendor lain.')).toBe(
            'This code is already used by another vendor type.',
        );
    });
});
