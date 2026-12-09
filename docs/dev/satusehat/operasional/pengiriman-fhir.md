# Mekanisme pengiriman FHIR di Operations Metta

> **Revisi dokumen** 2026-11-16 · **Sumber diperiksa** 2026-11-16 · [Tanggal dan versi sumber](../referensi/inventaris-sumber-resmi.md)
>
> **Acuan utama** [Encounter](https://satusehat.kemkes.go.id/platform/docs/id/api-catalogue/integrations/apis/encounter/) (disunting 2023-09-27) · [Endpoint Information](https://satusehat.kemkes.go.id/platform/docs/id/postman-workshop/endpoint-information/) (disunting 2024-11-08) · [Akses Token](https://satusehat.kemkes.go.id/platform/docs/id/api-catalogue/authentication/apis/token/) (disunting 2023-09-27)

[Indeks SATUSEHAT](../README.md) · [Operasional pengiriman](README.md) · [Alur pengiriman rawat jalan](../alur/rawat-jalan.md)

## Menjalankan pengirim Sandbox

Terapkan migration Core dan Healthcare, jalankan aplikasi, lalu jalankan `bun run satusehat:worker` dari akar repo. Pada image gunakan `bun dist/satusehat-worker.js`. Aplikasi dan worker memakai setelan database serta `APP_KEY` yang sama. Worker membuka database runtime dan database lingkungan aktif yang didaftarkan di runtime. Host FHIR dan OAuth pada pengirim ini menunjuk Sandbox.

Endpoint di bawah memakai prefix **`/api/v1/satusehat`**, sesi Operations Metta, legal entity aktif dan token XSRF untuk mutasi. Pakai legal entity uji dan pasien sintetis. Duty **SATUSEHAT · Sysadmin** mengizinkan pengaturan, tes koneksi, cek IHS, pemetaan dan percobaan ulang. Duty **SATUSEHAT · Pemantau** hanya membaca daftar dan rincian pengiriman. Role pemilik tenant dan pengelola akses memperoleh izin Sysadmin. Izin pendaftaran dan pemeriksaan memberi akses Pemantau. Akses pengiriman mengikuti cakupan unit Healthcare.

Pada Pengaturan koneksi, pilih unit kerja yang mewakili fasyankes. Untuk pemanggilan API, gunakan `facility_id` (UUID unit kerja) pada query GET /settings dan body mutasi pengaturan, tes, identitas, lokasi, dan pemetaan kode klinis. Kredensial, Location, dan hasil verifikasi identitas disimpan per fasyankes. Job menyimpan fasyankes pada registrasi dan memakai koneksi yang sama untuk seluruh resource dan retry. Jika legal entity memiliki konfigurasi per fasyankes, unit tanpa koneksi yang sesuai menghasilkan job tertahan. Koneksi legal entity lama tetap berlaku saat legal entity itu belum memiliki konfigurasi per fasyankes.

| Method dan path | Body JSON / hasil |
| --- | --- |
| `GET /settings` | Ringkasan koneksi aktif. Kredensial tidak dikembalikan. |
| `PUT /settings` | `organization_id`, `client_id`, `client_secret`, `enabled`. Buat dengan `enabled: false`, lalu tes koneksi dan petakan lokasi sebelum mengaktifkan pengiriman. Setelah tersimpan, client ID dan secret boleh dilewati bila tetap sama. Organization tetap mengikat data koneksi dan job. |
| `POST /connection/test` | `{}`. Meminta token dan memeriksa bahwa Organization yang dikonfigurasi dapat dibaca dan aktif. |
| `PUT /locations` | `section_id`, `room_id` (boleh `null`), `location_id`. Petakan poli untuk registrasi dan pasangan poli–ruang untuk pemeriksaan. Location harus aktif dan dikelola Organization pada koneksi. |
| `PUT /discharge-statuses/{id}` | `{ "code": "home" }` atau kode lain yang didukung. `null` mengosongkan pemetaan. ID berasal dari master status pulang Healthcare dan izin ubah daftar klinis diperlukan. |
| `POST /patients/{id}/ihs`, `POST /practitioners/{id}/ihs` | `{}` untuk cek otomatis, atau `{ "ihs": "..." }` untuk verifikasi ID. `confirm_fixture: true` tersedia bagi admin untuk memasangkan record sintetis ke dummy resmi di Sandbox. Status `verified`, `not_found`, `invalid_identity`, atau `needs_verification`; gangguan jaringan menjadi HTTP 503. |
| `GET /encounters`, `GET /encounters/{id}` | Daftar job atau detail berdasarkan ID kunjungan lokal. Daftar menerima `q` untuk NoReg, `status` untuk status tertentu atau `pending`, serta `cursor` dan `per_page` untuk batch lanjutan. |
| `GET /encounter-summary` | Jumlah pengiriman per status dalam cakupan unit Healthcare pengguna. |
| `POST /encounters/{id}/retry` | `{}`. Menjadwalkan kembali job yang tertahan. Jika hasil POST sebelumnya belum pasti, worker melakukan pencarian Encounter sebelum pembaruan. |
| `POST /encounters/{id}/reconcile` | `{ "remote_id": "..." }`. Untuk hasil POST yang belum pasti. Cocokkan ID dengan Organization, NoReg dan Patient yang sama, lalu jadwalkan pembaruan. |
| `PUT /encounters/{id}/condition` | `diagnosis_id` lokal dan `condition_id` Sandbox yang sudah ada. Periksa Encounter, Patient dan kode ICD-10 sebelum menjadwalkan finalisasi kembali. |
| `PUT /outpatient-codes` | `facility_id`, `source_kind` (`diagnosis`, `complaint`, atau `consciousness`), `source_value`, `snomed_code`, dan `snomed_display`. Gunakan ICD-10 untuk jenis diagnosis atau teks klinis sumber untuk keluhan dan kesadaran. |

Worker memakai satu identifier NoReg dan satu ID Encounter. Setelah kunjungan selesai, worker mengirim Condition diagnosis dan keluhan serta Observation tanda vital yang tercatat. Pemetaan SNOMED CT atau identitas pengukur yang belum tersedia menahan job. Worker memakai ID balikan tersebut untuk finalisasi Encounter dan referensi Composition. Detail job memuat daftar resource dan ID yang sudah diterima. Kode cara pulang berasal dari master `sim_m_status_pulang.kode_satusehat`. Lihat [matriks rawat jalan](../payload/matriks-rawat-jalan.md#encounter) untuk elemen kondisional.

Penerbitan resep, penyerahan obat, dan perubahan pemeriksaan lab menjadwalkan kunjungan yang sama dalam transaksi lokal. Permintaan HTTP berjalan di worker setelah transaksi lokal selesai. Putus jaringan tidak membatalkan simpan klinis atau serah obat.

- Resep nonracikan mengirim `MedicationRequest` dengan `Medication` di `contained`. Penyerahan nyata mengirim `MedicationDispense` dengan rujukan ke ID resep dari SATUSEHAT. Siapkan kode KFA, satuan, dosis, identitas peresep dan apoteker, serta data batch bila berlaku. Cakupan pengiriman ini mendukung satu batch per baris. Racikan, penggantian obat, beberapa batch pada satu baris, dan koreksi resep setelah terbit masih memerlukan alur tersendiri. [Panduan peresepan dan pengeluaran obat](https://satusehat.kemkes.go.id/platform/docs/id/interoperability/rme-rawat-jalan/)
- Pemeriksaan lab mengirim `ServiceRequest` untuk item order, `Specimen` untuk sampel tercatat, dan `Observation` serta `DiagnosticReport` setelah hasil selesai. Laporan merujuk ID hasil, order dan spesimen yang diterima. Siapkan LOINC, SNOMED CT spesimen, UCUM untuk hasil numerik, dan identitas petugas. [Panduan pemeriksaan penunjang](https://satusehat.kemkes.go.id/platform/docs/id/interoperability/rme-rawat-jalan/)

Beranda SATUSEHAT menampilkan jumlah pengiriman tertunda menurut status. Buka daftar dengan filter status dan pencarian NoReg. Daftar mengambil batch lanjutan saat digulir. Pilih **Lihat rincian** untuk melihat resource yang sudah diterima dan penyebab pengiriman tertahan.

Worker menjadwalkan ulang gangguan sementara. Jika hasil `POST` belum pasti, worker mencari resource berdasarkan referensi dan identifier yang tersimpan. Selama hasil pencarian kosong atau ambigu, status tetap **Hasil belum dikonfirmasi** dan worker mengulangi rekonsiliasi tanpa membuat resource baru.

## Mekanisme pengiriman yang diusulkan

Desain RJ-00 dan RJ-07 memakai NoReg sebagai korelasi kunjungan dan ID FHIR sebagai rujukan balikan. `publishEvent` menjalankan handler dan menyimpan baris outbox di dalam transaksi database. Jadwalkan panggilan jaringan setelah commit. Tetapkan pemilik pemetaan payload dan pencatatan hasil per fasyankes. [Kode event Metta](../../../../src/platform/events/index.ts) · [Backlog pengiriman](../pengujian/backlog-rawat-jalan-tanpa-resep.md#hasil-uji-rj-00-sampai-rj-05)

1. **Catat fakta di transaksi klinik.** Healthcare memegang kunjungan, pemeriksaan, dan resep. Farmasi memegang fakta penyerahan. Gunakan kontrak event yang sudah ada bila isinya cukup. Pembuatan, perubahan status, dan finalisasi Encounter perlu pemicu yang eksplisit. [Aturan API dan event](../../04-api-and-integration.md) · [Event resep](../../../../contracts/events/healthcare.prescription.issued.v1.yaml) · [Event penyerahan](../../../../contracts/events/pharmacy.prescription.dispensed.v1.yaml)
2. **Kirim setelah commit.** Handler event Operations berjalan di transaksi yang sama dengan fakta klinis. Pekerjaan pengiriman HTTP dijadwalkan setelah commit agar gangguan jaringan tidak membatalkan simpan klinis. Pertahankan sumber fakta dan catatan hasil di Operations.
3. **Validasi dan jaga urutan.** Ambil kredensial dan mapping untuk fasyankes yang benar. Periksa referensi, kode terminologi, field wajib, dan waktu. Tahan hanya pekerjaan yang belum punya dependensi. Contohnya, penyerahan obat menunggu ID resep dan resume menunggu ID resource yang dirujuk. Koreksi yang lebih baru tidak boleh tertimpa pengiriman ulang versi lama.
4. **Catat pekerjaan dan hasil per resource.** Identitas pekerjaan memuat lingkup tenant, fasyankes, lingkungan SATUSEHAT, jenis resource, ID sumber, dan versi sumber. Simpan identifier bisnis yang stabil, status, percobaan, waktu, correlation ID, kode hasil, serta ID FHIR yang dikembalikan. Gunakan ID itu untuk referensi dan pembaruan. Jika versi yang sama sudah diterima, pengulangan tidak membuat `POST` baru.
5. **Tangani hasil yang tidak pasti.** Timeout sesudah `POST` bisa berarti server sudah menyimpan data. Jika endpoint mendukung pencarian identifier, cari resource yang cocok dalam lingkup organisasi sebelum mengirim ulang. Jika hasilnya masih tidak pasti atau ganda, tandai untuk rekonsiliasi. Uji dukungan pencarian dan perilaku idempotensi per resource di Sandbox sebelum mengandalkannya.

| Hasil | Tindakan pengirim |
| --- | --- |
| `2xx` | Validasi hasil operasi, ambil ID resource dari body atau header yang didokumentasikan, dan simpan hasil. Jika bentuk kirimnya `Bundle` transaksi, periksa status hasil setiap entry. |
| `401` | Perbarui token dan ulangi sekali. Jika tetap ditolak, periksa status kredensial. |
| `400` atau `422` | Baca `OperationOutcome.issue` bila tersedia. Catat field dan sebab secara aman, perbaiki data atau pemetaan, lalu antrekan ulang versi yang benar. |
| `403` atau `404` | Periksa lingkup organisasi, hak akses, dan referensi yang dipakai. Di SSRME, `403` dengan `CONSENT_REQUIRED` berarti kembali ke alur persetujuan. |
| `409` | Rekonsiliasi konflik identifier atau versi sesuai respons dan resource terkait. |
| `429` atau `5xx` | Jadwalkan ulang dengan jeda bertambah, ikuti `Retry-After` bila tersedia, dan rekonsiliasi jika hasil `POST` tidak pasti. |

Di Pengiriman Encounter, pilih **Lihat rincian** untuk melihat status tiap resource yang sudah diproses, data yang mengalami kendala, field, nomor aturan, serta respons HTTP terakhir jika tersedia. Log umum cukup memuat ID korelasi internal, jenis resource, status, dan kode error yang sudah disaring. NIK, payload pasien, isi `diagnostics` yang memuat data klinis, token, dan tautan SSRME bersifat sensitif. [Katalog Encounter dan respons API](https://satusehat.kemkes.go.id/platform/docs/id/api-catalogue/integrations/apis/encounter/)
