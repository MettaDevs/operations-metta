import type { Catalog } from '@operations-metta/ui/i18n';

// Katalog Inggris module Pengadaan: menu, layar, dan pesan server module ini. Didaftarkan di `src/main.ts`.
export const procurementEnCatalog = {
    // Navigasi
    Pengadaan: 'Procurement',
    'Kategori pengadaan': 'Procurement categories',
    'Jenis vendor': 'Vendor types',

    // Kategori pengadaan
    'Kategori pengadaan baru': 'New procurement category',
    'Kategori pengadaan diperbarui.': 'Procurement category updated.',
    'Kategori pengadaan dibuat.': 'Procurement category created.',
    'Kategori pengadaan belum disimpan.': 'Procurement category was not saved.',
    'Kategori pengadaan belum disimpan': 'Procurement category not saved',
    'Kategori pengadaan dihapus.': 'Procurement category deleted.',
    'Kategori pengadaan belum dihapus.':
        'Procurement category was not deleted.',
    'Delete kategori {name}?': 'Delete category {name}?',
    'Kategori tidak bisa dipilih lagi untuk vendor atau permintaan pengadaan.':
        'The category can no longer be selected for vendors or procurement requests.',
    'Cari kategori pengadaan': 'Search procurement categories',
    'Cari kode atau nama kategori...': 'Search by category code or name...',
    'Belum ada kategori pengadaan yang cocok. Pilih Baru untuk menambahkan.':
        'No matching procurement categories. Choose New to add one.',
    'Belum ada kategori pengadaan yang cocok.':
        'No matching procurement categories.',
    '{count} kategori dimuat': '{count} categories loaded',
    'Isi kode kategori.': 'Enter a category code.',
    'Isi nama kategori.': 'Enter a category name.',
    'Kode ini sudah dipakai kategori lain.':
        'This code is already used by another category.',

    // Jenis vendor
    'Jenis vendor baru': 'New vendor type',
    'Jenis vendor diperbarui.': 'Vendor type updated.',
    'Jenis vendor dibuat.': 'Vendor type created.',
    'Jenis vendor belum disimpan.': 'Vendor type was not saved.',
    'Jenis vendor belum disimpan': 'Vendor type not saved',
    'Jenis vendor dihapus.': 'Vendor type deleted.',
    'Jenis vendor belum dihapus.': 'Vendor type was not deleted.',
    'Delete jenis vendor {name}?': 'Delete vendor type {name}?',
    'Jenis vendor ini tidak bisa dipilih lagi untuk vendor.':
        'This vendor type can no longer be selected for vendors.',
    'Cari jenis vendor': 'Search vendor types',
    'Cari kode atau nama jenis vendor...':
        'Search by vendor type code or name...',
    'Belum ada jenis vendor yang cocok. Pilih Baru untuk menambahkan.':
        'No matching vendor types. Choose New to add one.',
    'Belum ada jenis vendor yang cocok.': 'No matching vendor types.',
    '{count} jenis vendor dimuat': '{count} vendor types loaded',
    'Isi kode jenis vendor.': 'Enter a vendor type code.',
    'Isi nama jenis vendor.': 'Enter a vendor type name.',
    'Kode ini sudah dipakai jenis vendor lain.':
        'This code is already used by another vendor type.',

    // Bersama dua layar
    Buka: 'Open',
    'Semua status': 'All statuses',
    'Cari status': 'Search status',
    'Status tidak ditemukan.': 'Status not found.',
    Status: 'Status',
    'Hasil diperbarui otomatis saat filter diubah.':
        'Results update automatically when filters change.',
} as const satisfies Catalog;
