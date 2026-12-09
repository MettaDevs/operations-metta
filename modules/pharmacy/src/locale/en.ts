import type { Catalog } from '@operations-metta/ui/i18n';

export const pharmacyEnCatalog = {
    'Pengkajian resep {number}': 'Prescription review {number}',
    'Pengkajian resep {number} disimpan.':
        'Prescription review {number} saved.',
    'Pengkajian resep belum disimpan': 'Prescription review not saved',
    'Pengkajian resep belum disimpan.': 'Prescription review was not saved.',
    'Pengkajian resep belum dapat dimuat.':
        'Prescription review could not be loaded.',
    'Memuat pengkajian resep…': 'Loading prescription review…',
    'Isi standar aman': 'Fill safe defaults',
    'Isi seluruh butir sesuai standar aman.':
        'Fill all items with safe defaults.',
    'Resep ini sudah dibatalkan sehingga pengkajian bersifat baca saja.':
        'This prescription has been cancelled, so the review is read-only.',
    'Anda hanya memiliki akses lihat untuk pengkajian resep.':
        'You only have view access for prescription review.',
    'No resep': 'Prescription No.',
    Diterbitkan: 'Issued at',
    Dokter: 'Doctor',
    'Ruangan / unit asal': 'Originating section / unit',
    Pasien: 'Patient',
    NRM: 'MRN',
    'Tanggal lahir': 'Date of birth',
    Pengkaji: 'Reviewer',
    '{years} th': '{years} yr',
    '1. Persyaratan Administrasi': '1. Administrative Requirements',
    '2. Persyaratan Farmasetik': '2. Pharmaceutical Requirements',
    '3. Persyaratan Klinis': '3. Clinical Requirements',
    'Apakah nama, umur, jenis kelamin, berat badan dan tinggi badan pasien sudah sesuai?':
        'Are the patient name, age, sex, weight, and height appropriate?',
    'Apakah nama, nomor ijin, alamat dan paraf dokter sudah sesuai?':
        'Are the doctor name, license number, address, and signature appropriate?',
    'Apakah tanggal resep sudah sesuai?':
        'Is the prescription date appropriate?',
    'Apakah ruangan/unit asal resep sudah sesuai?':
        'Is the originating section/unit of the prescription appropriate?',
    'Apakah nama obat, bentuk dan kekuatan sediaan sudah sesuai?':
        'Are the medication name, dosage form, and strength appropriate?',
    'Apakah dosis dan jumlah obat sudah sesuai?':
        'Are the dose and medication quantity appropriate?',
    'Apakah stabilitas obat sudah sesuai?':
        'Is the medication stability appropriate?',
    'Apakah aturan dan cara penggunaan obat sudah sesuai?':
        'Are the dosage instructions and route of administration appropriate?',
    'Apakah ketepatan indikasi, dosis, dan waktu penggunaan obat sudah sesuai?':
        'Are the indication, dose, and timing of medication appropriate?',
    'Apakah terdapat duplikasi pengobatan?':
        'Is there any therapeutic duplication?',
    'Apakah terdapat Alergi dan Reaksi Obat yang Tidak Dikehendaki (ROTD)?':
        'Are there any allergies or adverse drug reactions (ADRs)?',
    'Apakah terdapat kontraindikasi pengobatan?':
        'Are there any medication contraindications?',
    'Apakah terdapat interaksi obat?': 'Are there any drug interactions?',
    Sesuai: 'Appropriate',
    'Tidak Sesuai': 'Inappropriate',
    Ya: 'Yes',
    Tidak: 'No',
    'Catatan pengkajian': 'Review notes',
    'Catatan tambahan hasil pengkajian resep (opsional, maksimal 500 karakter).':
        'Additional prescription review notes (optional, max 500 characters).',
    'Pilih Sesuai atau Tidak Sesuai.': 'Choose Appropriate or Inappropriate.',
    'Pilih Ya atau Tidak.': 'Choose Yes or No.',
    'Catatan paling banyak 500 karakter.':
        'Notes must be at most 500 characters.',
    'Muat ulang resep ini, lalu ulangi perubahanmu.':
        'Reload this prescription, then try your changes again.',
    'Isi semua butir pengkajian resep terlebih dahulu.':
        'Complete all prescription review items first.',
    'Resep ini sudah dibatalkan.': 'This prescription has been cancelled.',
} as const satisfies Catalog;
