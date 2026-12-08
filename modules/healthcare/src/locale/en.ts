import type { Catalog } from '@operations-metta/ui/i18n';

export const healthcareEnCatalog = {
    // Error & validation messages (backend boundaries)
    'Tidak diizinkan.': 'Not allowed.',
    'Halaman harus berupa bilangan bulat minimal 1.':
        'Page must be an integer of at least 1.',
    'Jumlah dokumen per halaman harus antara 1 sampai 20.':
        'Documents per page must be between 1 and 20.',
    'Jumlah baris per halaman harus berupa bilangan bulat minimal 1.':
        'Rows per page must be an integer of at least 1.',
    'Pilih atau isi kategori dokumen.': 'Choose or enter a document category.',
    'Kategori dokumen memuat karakter yang tidak diizinkan.':
        'Document category contains disallowed characters.',
    'Kategori dokumen paling panjang 100 karakter.':
        'Document category must be at most 100 characters.',
    'Isi nama dokumen.': 'Enter a document name.',
    'Nama dokumen memuat karakter yang tidak diizinkan.':
        'Document name contains disallowed characters.',
    'Nama dokumen paling panjang 200 karakter.':
        'Document name must be at most 200 characters.',
    'Kunjungan tidak valid.': 'Invalid visit.',
    'Kunjungan tidak ditemukan untuk pasien ini.':
        'Visit not found for this patient.',
    'Pilih berkas PDF, PNG, JPG, atau WebP.':
        'Choose a PDF, PNG, JPG, or WebP file.',
    'Berkas dokumen tidak boleh kosong.': 'Document file must not be empty.',
    'Ukuran dokumen paling besar 5 MB.': 'Document size must not exceed 5 MB.',
    'Format dokumen harus PDF, PNG, JPG, atau WebP.':
        'Document format must be PDF, PNG, JPG, or WebP.',
    'Pilih klaster ILP yang aktif dari daftar.':
        'Select an active ILP cluster from the list.',
    'Pilih siklus hidup yang aktif dari daftar.':
        'Select an active life cycle from the list.',
    'Isian penanda CKG harus berupa nilai benar atau salah.':
        'CKG marker value must be true or false.',
    'Judul observasi wajib diisi.': 'Observation title is required.',
    'Judul observasi maksimal 150 karakter.':
        'Observation title must be at most 150 characters.',
    'Isian ini tidak sah.': 'This input is invalid.',
    'Kunjungan ini sudah dibatalkan.': 'This visit has been cancelled.',
    'Silahkan Klik Tombol Mulai Untuk Memulai Pemeriksaan !':
        'Please click Start Examination first.',
    'Dokumen belum dapat dibuka dari penyimpanan eksternal.':
        'Document cannot yet be opened from external storage.',

    // Examination page & sidebar
    Riwayat: 'History',
    Icare: 'i-Care',
    'Integrasi BPJS i-Care belum dikonfigurasi untuk klinik ini.':
        'BPJS i-Care integration is not configured for this clinic yet.',
    'Ringkasan panel kiri belum dapat dimuat.':
        'Left sidebar summary could not be loaded yet.',
    'Data Pasien': 'Patient Data',
    'Tipe Pasien': 'Patient Type',
    Ruangan: 'Room',
    'Nama Pasien': 'Patient Name',
    NRM: 'MRN',
    'NRM LAMA': 'Old MRN',
    'No. Dokumen RM': 'Medical Record Doc. No.',
    'Golongan Darah': 'Blood Type',
    'E-mail': 'Email',
    'No. Identitas': 'ID Number',
    'No. KK': 'Family Card No.',
    'Nama Ayah / Suami': 'Father / Husband Name',
    'Nama Ibu': 'Mother Name',
    'Tempat / Tanggal Lahir': 'Place / Date of Birth',
    Umur: 'Age',
    '{years} thn {months} bln': '{years} yr {months} mo',
    '{months} bln {days} hr': '{months} mo {days} d',
    'Status Perkawinan': 'Marital Status',
    Agama: 'Religion',
    Pendidikan: 'Education',
    'No. HP': 'Phone Number',
    'Jenis Kelamin': 'Gender',
    'Status di Kartu Keluarga': 'Family Relationship Status',
    Warganegara: 'Nationality',
    Provinsi: 'Province',
    'Kabupaten/Kota': 'Regency/City',
    Kecamatan: 'District',
    'Kelurahan/Desa': 'Subdistrict/Village',
    'Detail kunjungan': 'Visit details',
    NoReg: 'Reg. No.',
    NoBukti: 'Exam. No.',
    'Tanggal kunjungan': 'Visit date',
    Kunjungan: 'Visit',
    Lama: 'Returning',
    'Rujukan dari': 'Referred from',
    Sebelumnya: 'Previous',
    Berikutnya: 'Next',
    '{page} / {totalPages}': '{page} / {totalPages}',

    // Patient history & allergies
    'Riwayat Pasien & Alergi': 'Patient History & Allergies',
    '{count} alergi': '{count} allergies',
    'Memuat riwayat pasien…': 'Loading patient history…',
    'Riwayat pasien belum dapat dimuat.':
        'Patient history could not be loaded yet.',
    'Riwayat Pasien': 'Patient History',
    Pasien: 'Patient',
    Dahulu: 'Past',
    Keluarga: 'Family',
    'Jenis Riwayat': 'History Type',
    'Nama Riwayat': 'History Description',
    Tanggal: 'Date',
    'Belum ada riwayat penyakit.': 'No illness history yet.',
    'Alergi Pasien': 'Patient Allergies',
    'Jenis Alergi': 'Allergy Type',
    'Nama Alergi': 'Allergy Name',
    Obat: 'Medication',
    Makanan: 'Food',
    Udara: 'Airborne',
    'Tidak Ada': 'None',

    // Screening & special diseases & pregnancy risk
    'Riwayat Skrining Pasien': 'Patient Screening History',
    'Memuat riwayat skrining…': 'Loading screening history…',
    'Riwayat skrining belum dapat dimuat.':
        'Screening history could not be loaded yet.',
    No: 'No.',
    Skrining: 'Screening',
    'Tidak ada data riwayat skrining': 'No screening history data',
    'Riwayat Penyakit Khusus': 'Special Diseases History',
    '{count} temuan': '{count} findings',
    'Memuat riwayat penyakit khusus…': 'Loading special diseases history…',
    'Riwayat penyakit khusus belum dapat dimuat.':
        'Special diseases history could not be loaded yet.',
    Warna: 'Color',
    ICDX: 'ICD-10',
    Penyakit: 'Disease',
    'Tidak ada riwayat penyakit khusus.': 'No special diseases history.',
    'Risiko Kehamilan': 'Pregnancy Risk',
    'Skor Ibu (KSPR)': 'Maternal Score (KSPR)',
    Status: 'Status',
    'Belum ada data risiko kehamilan (KIA).':
        'No pregnancy risk (MCH) data yet.',

    // ILP & visual screening
    'Klaster & Siklus Hidup': 'Cluster & Life Cycle',
    '{done} Dari {total} Skrining Sudah Dilakukan':
        '{done} of {total} Screenings Completed',
    Klaster: 'Cluster',
    'Cari klaster…': 'Search cluster…',
    'Klaster tidak ditemukan.': 'Cluster not found.',
    'Siklus Hidup': 'Life Cycle',
    'Cari siklus hidup…': 'Search life cycle…',
    'Siklus hidup tidak ditemukan.': 'Life cycle not found.',
    'Klaster dan siklus hidup berhasil diperbarui.':
        'Cluster and life cycle updated successfully.',
    'Klaster dan siklus hidup belum dapat diperbarui.':
        'Cluster and life cycle could not be updated yet.',
    'Detail Klaster & Skrining': 'Cluster & Screening Details',
    'Ringkasan klaster ILP, siklus hidup, dan hasil skrining visual untuk kunjungan ini.':
        'Summary of ILP cluster, life cycle, and visual screening results for this visit.',
    'Kategori Skrining Visual': 'Visual Screening Category',
    'Tanda Skrining Visual': 'Visual Screening Signs',
    'Belum ditentukan': 'Not specified',
    'Belum ada tanda skrining.': 'No screening signs yet.',
    'Skrining Visual': 'Visual Screening',
    'Detail Skrining Visual': 'Visual Screening Details',
    'Kategori dan tanda triase visual yang tercatat saat pendaftaran.':
        'Visual triage category and signs recorded at registration.',
    'Kategori:': 'Category:',
    'Tanda Skrining': 'Screening Signs',

    // Observation SOAP & CKG
    'Catatan Observasi (SOAP)': 'Observation Notes (SOAP)',
    '{count} catatan': '{count} notes',
    'Buat catatan observasi SOAP baru': 'Create a new SOAP observation note',
    'Pemeriksaan tidak dapat diubah.': 'Examination cannot be modified.',
    'Buat SOAP Observasi Baru': 'Create New SOAP Observation',
    'Riwayat SOAP Kunjungan Ini:': 'SOAP History for This Visit:',
    'Belum ada catatan observasi.': 'No observation notes yet.',
    'S: ': 'S: ',
    'O: ': 'O: ',
    'A: ': 'A: ',
    'P: ': 'P: ',
    'Tambahkan catatan perkembangan observasi untuk kunjungan pemeriksaan ini.':
        'Add an observation progress note for this examination visit.',
    Judul: 'Title',
    'Catatan observasi berhasil disimpan.':
        'Observation note saved successfully.',
    'Catatan observasi belum dapat disimpan.':
        'Observation note could not be saved yet.',
    'CKG (Cek Kesehatan Gratis)': 'CKG (Free Health Check)',
    'Sudah ditandai': 'Marked',
    'Batalkan Penanda CKG': 'Unmark CKG',
    'Tandai Pasien Sudah CKG': 'Mark Patient as CKG Completed',
    'Pasien sudah ditandai CKG': 'Patient is marked as CKG completed',
    'Belum ada data CKG untuk pasien ini.': 'No CKG data for this patient yet.',
    'Pasien ditandai sudah CKG.': 'Patient marked as CKG completed.',
    'Penanda CKG dibatalkan.': 'CKG mark removed.',
    'Penanda CKG belum dapat diperbarui.': 'CKG mark could not be updated yet.',

    // CPPT panel & popup dialog
    'Catatan Perkembangan Pasien Terintegrasi (CPPT)':
        'Integrated Patient Progress Notes (CPPT)',
    'LIHAT CPPT': 'VIEW CPPT',
    'Klik "Simpan" terlebih dahulu agar data terupdate':
        'Click "Save" first to update the data',
    'Riwayat Catatan Perkembangan Pasien Terintegrasi (CPPT)':
        'Integrated Patient Progress Notes (CPPT) History',
    'Print Semua': 'Print All',
    'Print CPPT': 'Print CPPT',
    'Dokumen CPPT belum dapat dicetak.':
        'CPPT document could not be printed yet.',
    '{count} per halaman': '{count} per page',
    'Jumlah baris per halaman': 'Rows per page',
    'Cari…': 'Search…',
    'Cari CPPT...': 'Search CPPT...',
    'Cari CPPT': 'Search CPPT',
    'Memuat riwayat CPPT…': 'Loading CPPT history…',
    'Riwayat CPPT belum dapat dimuat.': 'CPPT history could not be loaded yet.',
    'Belum ada riwayat CPPT.': 'No CPPT history yet.',
    'Halaman {page} dari {totalPages}': 'Page {page} of {totalPages}',
    '({total} entri)': '({total} entries)',
    'Unit & Tanggal': 'Unit & Date',
    'Profesional Pemberi Asuhan (PPA)': 'Care Provider (PPA)',
    Subjektif: 'Subjective',
    'Keluhan Utama': 'Chief Complaint',
    'Keluhan Tambahan': 'Additional Complaint',
    'Riwayat Penyakit Pasien': 'Present Illness History',
    'Riwayat Penyakit Dahulu': 'Past Medical History',
    'Riwayat Penyakit Keluarga': 'Family Medical History',
    Objektif: 'Objective',
    Kesadaran: 'Consciousness',
    Sistole: 'Systolic',
    Diastole: 'Diastolic',
    'Tinggi Badan': 'Height',
    'Berat Badan': 'Weight',
    'Lingkar Perut': 'Waist Circumference',
    'Detak Nadi': 'Pulse Rate',
    Nafas: 'Respiratory Rate',
    'x/menit': 'x/min',
    Oksigenasi: 'Oxygen Saturation',
    Suhu: 'Temperature',
    'Skala Nyeri': 'Pain Scale',
    Asesmen: 'Assessment',
    Perencanaan: 'Plan',
    'diganti {name}': 'replaced with {name}',
    'Terapi Obat': 'Drug Therapy',
    'Terapi Non Obat': 'Non-Drug Therapy',
    Resep: 'Prescription',
    Dokter: 'Doctor',

    // Patient documents
    'Dokumen Pasien': 'Patient Documents',
    '{count} dokumen': '{count} documents',
    'Menampilkan dokumen pasien dari urutan paling lama ke paling baru. Klik lihat untuk membuka file di tab baru.':
        'Displaying patient documents from oldest to newest. Click View to open the file in a new tab.',
    'Tambah Dokumen': 'Add Document',
    'Memuat dokumen pasien…': 'Loading patient documents…',
    'Dokumen pasien belum dapat dimuat.':
        'Patient documents could not be loaded yet.',
    'Belum ada dokumen pasien.': 'No patient documents yet.',
    'Tanggal Upload': 'Upload Date',
    Kategori: 'Category',
    'Nama Dokumen': 'Document Name',
    'Nama File': 'File Name',
    Aksi: 'Actions',
    Lihat: 'View',
    Unduh: 'Download',
    'Hapus dokumen': 'Delete document',
    'Anda tidak memiliki izin mengelola dokumen pasien.':
        'You do not have permission to manage patient documents.',
    'Hapus dokumen pasien': 'Delete patient document',
    'Apakah Anda yakin ingin menghapus dokumen "{name}"?':
        'Are you sure you want to delete document "{name}"?',
    'Dokumen pasien berhasil dihapus.':
        'Patient document deleted successfully.',
    'Dokumen pasien belum dapat dihapus.':
        'Patient document could not be deleted yet.',
    'Tambah Dokumen Pasien': 'Add Patient Document',
    'Unggah berkas pendukung pasien dalam format PDF, PNG, JPG, atau WebP maksimal 5 MB.':
        'Upload supporting patient files in PDF, PNG, JPG, or WebP format up to 5 MB.',
    'Kategori lainnya (ketik sendiri)': 'Other category (enter manually)',
    'Cari kategori…': 'Search category…',
    'Kategori tidak ditemukan.': 'Category not found.',
    'Kategori Khusus': 'Custom Category',
    'Berkas Dokumen': 'Document File',
    'PDF, PNG, JPG, atau WebP maksimal 5 MB': 'PDF, PNG, JPG, or WebP max 5 MB',
    'Mengunggah…': 'Uploading…',
    'Dokumen pasien berhasil diunggah.':
        'Patient document uploaded successfully.',
    'Dokumen pasien belum dapat diunggah.':
        'Patient document could not be uploaded yet.',
    'Dokumen pasien belum dapat diunduh.':
        'Patient document could not be downloaded yet.',
} as const satisfies Catalog;
