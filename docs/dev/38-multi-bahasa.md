# Multi bahasa: layar, dokumen, dan data master

> **Status di repo ini:** rancangan, belum ada kodenya. Tidak ada fungsi teks, katalog terjemahan, atau pilihan bahasa pengguna. Teks layar dan pesan server ditulis langsung dalam bahasa Indonesia, dan `AGENTS.md` bagian Bahasa masih menyatakannya begitu. Rancangan ini disetujui pemilik produk pada 16 November 2026; keputusannya ada di [bagian terakhir](#keputusan). Yang disetujui adalah rancangannya, bukan perintah mengerjakan: tiap langkah di [urutan pengerjaan](#urutan-pengerjaan) tetap menunggu perintahnya sendiri.

Permintaannya: aplikasi bisa dipakai dalam lebih dari satu bahasa sejak awal. Tombol **Tambah baru** tampil sebagai **New** untuk pengguna yang memilih bahasa Inggris, dan dokumen yang dicetak bisa berbeda bahasa serta berbeda tampilan.

## Tiga hal yang berbeda di balik satu permintaan

"Multi bahasa" adalah tiga pekerjaan dengan pemilik, biaya, dan waktu yang berbeda. Business Central memisahkannya dengan tegas, dan pemisahan itu yang diambil di sini.

| Lapis | Yang berubah bahasanya | Siapa yang menerjemahkan | Mengikuti bahasa siapa |
| --- | --- | --- | --- |
| Teks program | Label, tombol, judul, hint, pesan error, nama menu | Tim, ikut rilis | Pengguna yang sedang login |
| Dokumen | Label tetap di cetakan, format angka dan tanggal, tampilan | Tim untuk label bawaan, klinik untuk layout unggahan | Penerima dokumen, bukan pengguna yang mencetak |
| Data master | Nama obat, tindakan, satuan, cara bayar | Klinik, karena itu data mereka | Dokumen yang memuatnya |

Akibat lapis ketiga perlu disampaikan ke peminta sejak awal: sistem hanya menyediakan tempat mengisi terjemahan data. Bila klinik tidak mengisinya, kuitansi berbahasa Inggris tetap memuat nama tindakan berbahasa Indonesia. Business Central berperilaku sama.

## Acuan: cara Business Central melakukannya

Dibaca dari source di [BCApps](https://github.com/microsoft/BCApps), bukan dari dokumentasinya.

- **Teks program ditulis sekali di kode.** Caption field dan `Label '...'` ditulis dalam satu bahasa sumber. Terjemahannya berkas XLIFF per bahasa per app, dinyalakan dengan `"TranslationFile"` di `app.json`. Kode tidak pernah bercabang menurut bahasa. `Label` boleh diberi `Comment` untuk penerjemah dan `Locked` untuk teks yang tidak boleh diterjemahkan.
- **Bahasa adalah milik pengguna dan milik pihak.** Tabel `Language` memuat bahasa yang dikenal. Pengguna punya bahasa pilihan (`Language.SetPreferredLanguageID`). Terpisah dari itu, `Customer` punya `Language Code` dan `Format Region`, dan keduanya disalin ke header dokumen.
- **Dokumen mengikuti pihaknya.** Laporan faktur memasang `CurrReport.Language` dan `CurrReport.FormatRegion` dari header dokumen (`StandardSalesInvoice.Report.al`). Kasir berbahasa Indonesia tetap mencetak faktur berbahasa Inggris untuk pelanggan berbahasa Inggris.
- **Data master diterjemahkan per master, hanya yang sampai ke dokumen.** `Item Translation` berkunci nomor barang, varian, dan `Language Code`. Baris penjualan mengambilnya menurut bahasa di header (`SalesLine.GetItemTranslation`). Master lain yang punya tabel serupa: satuan, termin bayar, cara bayar, cara kirim, negara, dimensi. Master yang tidak pernah tampil di dokumen luar tidak punya.
- **Ada juga tabel terjemahan generik.** Tabel `Translation` di System Application berkunci bahasa, System ID baris, dan nomor field, dibaca lewat `Translation.Get` yang jatuh ke nilai asli bila terjemahan tidak ada. Ia jalan kedua di samping tabel per master, dan Base App tetap memakai tabel per master untuk barang, satuan, dan termin.
- **Tampilan dokumen dipilih terpisah dari isinya.** Satu laporan punya banyak layout; faktur standar membawa beberapa berkas Word dan satu RDLC. `Report Layout Selection` memilih layout per company, dan `Custom Report Selection` memilih layout per pelanggan atau vendor.

## Keadaan repo ini

- Teks layar ditulis langsung di berkas `.tsx` di `src/`, `modules/*/src/`, dan `packages/ui/src/`.
- Server mengirim kalimat jadi. `abort`, `validation`, dan `coded` di `src/platform/http/errors.ts` menerima teks, dan service memanggilnya dengan kalimat bahasa Indonesia. Layar menampilkan `message` itu apa adanya lewat `errorText` di `src/platform/shell/api.ts`.
- Server tidak punya konteks permintaan yang bisa dibaca dari mana saja. Bahasa pengguna tidak dapat diambil di dalam service tanpa dikirim sebagai argumen.
- Format angka dan tanggal memakai `'id-ID'` yang ditulis langsung di layar, dan date picker di `packages/ui/src/components/date-picker.tsx` dikunci ke locale Indonesia.
- Label menu disimpan sebagai satu teks per entri di `apps.navigation`, ditulis migration module.
- Yang sudah berpola benar: `uom_translations` dan `ref_administrative_division_translations` berkunci `locale`, dan `parties.language` sudah ada dengan bawaan `id`. `users` dan `legal_entities` sudah punya `timezone`, tetapi belum punya bahasa.
- Mesin cetak belum ada ([Dokumen cetak, layout, dan ekspor](23-document-rendering.md)). Tabel `report_layouts` dan `report_layout_defaults` belum punya kolom bahasa.

## Rancangan

### Bahasa dan format wilayah

Bahasa ditulis sebagai tag BCP 47 pendek (`id`, `en`), sama dengan isi `parties.language` hari ini. Format wilayah (`id-ID`, `en-GB`) adalah nilai terpisah, seperti `Format Region` di BC: pengguna boleh membaca layar berbahasa Inggris dengan angka `1.234,56`.

| Nilai | Disimpan di | Bawaan |
| --- | --- | --- |
| Bahasa layar pengguna | `users`, di sebelah `timezone` | Kosong, artinya ikut legal entity |
| Bahasa dan format wilayah bawaan | `legal_entities`, di sebelah `timezone` | `id` dan `id-ID` |
| Bahasa dokumen untuk satu pihak | `parties.language`, sudah ada | `id` |

Bahasa yang bisa dipilih adalah bahasa yang katalognya ikut rilis. Tidak ada tabel bahasa per tenant sampai ada kebutuhan membatasinya.

### Teks program lewat satu fungsi

Semua teks yang dibaca pengguna lewat satu fungsi. Kalimat Indonesia tetap ditulis di kode sebagai teks sumber, seperti `Label` di BC:

```tsx
<ActionButton>{t('Tambah baru')}</ActionButton>
toast.success(t('Mata uang {code} tersimpan.', { code }));
```

- **Teks sumber adalah kuncinya.** Katalog per bahasa memetakan kalimat Indonesia ke terjemahannya. Layar tetap terbaca tanpa membuka berkas lain, dan memindahkan layar lama cukup membungkus teks yang sudah ada.
- **Konteks hanya bila perlu.** Bila satu kata Indonesia butuh dua terjemahan, pemanggil memberi konteks sebagai argumen ketiga, padanan `Comment` di BC.
- **Nilai tidak disambung ke dalam kalimat.** Nilai yang berubah masuk sebagai parameter bernama, karena urutan kata berbeda antarbahasa.
- **Terjemahan yang belum ada jatuh ke teks sumber.** Layar tidak pernah menampilkan kunci atau teks kosong.
- **Katalog ikut pemilik teksnya.** Core, tiap module, dan `packages/ui` membawa katalognya sendiri, supaya module tetap bisa dipasang sendirian.
- **Yang tidak diterjemahkan:** istilah teknis yang baku (aturan di `AGENTS.md` bagian Bahasa tetap berlaku), kode dan nomor dokumen, serta teks yang diketik pengguna.

Angka, uang, tanggal, dan waktu diformat lewat satu helper yang membaca format wilayah pengguna. Pemakaian `'id-ID'` langsung di layar hilang bersamaan dengan pemindahan layarnya.

### Pesan dari server

Pesan error dan pesan sukses dari server memakai fungsi yang sama, tetapi tidak langsung menjadi teks. Service menyerahkan teks sumber beserta parameternya, dan penerjemahan terjadi di satu tempat: batas HTTP yang mengubah `HttpFailure` menjadi jawaban. Di titik itu bahasa pengguna sudah diketahui dari sesi.

Akibatnya:

- Service tidak perlu tahu bahasa pengguna, dan tidak ada argumen bahasa yang diteruskan dari route sampai ke dalam.
- Bentuk jawaban error tidak berubah: `message` tetap kalimat jadi, hanya bahasanya ikut pengguna. Layar dan kontrak tidak ikut dirombak.
- Proses tanpa sesi, misalnya worker ekspor, menerima bahasa sebagai argumen, sama dengan aturan konteks pengguna di [mesin cetak](23-document-rendering.md#core-memegang-mesinnya-pemilik-data-memegang-datasetnya).
- Pesan untuk pemanggil di luar runtime (`internal/v1` dan integrasi) tidak diterjemahkan. Pemanggil mesin membaca `code`, bukan kalimat.

### Menu

`apps.navigation` tetap menyimpan label bahasa Indonesia sebagai teks sumber. Shell menerjemahkannya dengan katalog module pemilik menu saat menyusun jawaban `/api/v1/shell`. Migration navigasi yang sudah ada tidak perlu ditulis ulang.

### Dokumen

Masuk ke rancangan mesin cetak saat mesin itu dibangun, bukan dikerjakan terpisah.

- **Bahasa dokumen ditentukan berurutan:** pilihan saat mencetak, lalu `parties.language` penerima, lalu bawaan legal entity. Format wilayah mengikuti aturan yang sama.
- **Label tetap dikirim dataset, sudah dalam bahasa dokumen.** Layout memakai placeholder untuk label, bukan teks yang diketik di Word. Satu layout melayani semua bahasa, seperti laporan BC.
- **Layout boleh dikhususkan per bahasa.** `report_layouts` mendapat kolom bahasa yang boleh kosong. Layout tanpa bahasa berlaku untuk semua; layout berbahasa menang untuk bahasanya. Ini jalan untuk klinik yang mengetik sendiri teks di layout unggahannya.
- **Banyak tampilan untuk satu dokumen sudah tercakup** aturan [layout adalah data tenant](23-document-rendering.md#layout-adalah-data-tenant). Yang ditambahkan hanya dimensi bahasa pada pemilihan layout default.
- **Layout per penerima** (padanan `Custom Report Selection`, misalnya kuitansi khusus satu penjamin) tidak ikut langkah pertama. Dibangun bila ada klinik yang memintanya.
- Angka dan tanggal sudah dikirim mentah dan diformat mesin; yang berubah hanya format wilayahnya ikut dokumen, bukan ikut pengguna.

### Terjemahan data master

Satu tabel terjemahan per master, milik pemilik masternya, dengan pola `uom_translations`: `tenant_id`, id baris induk, `locale`, dan kolom teks yang diterjemahkan. Indeks uniknya parsial pada baris yang belum dihapus.

- Dibuat hanya untuk master yang namanya sampai ke dokumen untuk pihak luar. Master lain tidak mendapat tabel terjemahan.
- Dibaca saat dokumen disusun, menurut bahasa dokumen, dan jatuh ke nama asli bila terjemahannya kosong.
- Layar daftar dan kartu tetap menampilkan nama asli. Yang diterjemahkan untuk pengguna adalah teks program, bukan data klinik.

Tabel generik seperti `Translation` di BC tidak dipilih. Tabel itu milik Core tetapi isinya data module, sehingga module harus menulis ke tabel yang bukan miliknya atau Core harus mengenal field tiap module.

### Penjaga

- `bun run check:ui` menolak teks yang ditulis langsung di JSX dan di properti teks komponen, kecuali lewat fungsi teks. Berkas lama masuk daftar pengecualian yang hanya boleh menyusut.
- Satu pemeriksaan membandingkan teks sumber di kode dengan isi katalog, dan melaporkan teks yang belum punya terjemahan serta terjemahan yang teks sumbernya sudah hilang.
- Sesuai [standar penjaga](25-standar-penjaga-dan-pengujian.md), kedua pemeriksaan dibuktikan gagal lebih dulu pada contoh yang sengaja salah.

## Urutan pengerjaan

1. Fungsi teks, katalog, pilihan bahasa pengguna dan bawaan legal entity, penerjemahan di batas HTTP, dan penjaga dengan daftar pengecualian. Shell dan `packages/ui` dipindah di langkah ini sebagai bukti. `AGENTS.md` bagian Bahasa diubah bersamaan.
2. Layar dan pesan server lama dipindah per module, satu PR per area, sampai daftar pengecualian kosong.
3. Bahasa dan format wilayah dokumen masuk bersama mesin cetak.
4. Tabel terjemahan data master, per master, saat dokumennya dibangun.

Langkah pertama yang menghentikan pertambahan utang: sesudahnya setiap layar baru sudah lewat fungsi teks. Langkah kedua besar tetapi mekanis, dan aplikasi tetap berjalan selama ia setengah jalan karena teks yang belum dipindah tampil dalam bahasa Indonesia seperti hari ini.

## Keputusan

Disetujui pemilik produk pada 16 November 2026, kecuali MB-04 yang masih menunggu jawaban peminta.

| Kode | Pertanyaan | Keputusan |
| --- | --- | --- |
| MB-01 | Bahasa apa yang ikut rilis pertama? | Indonesia dan Inggris |
| MB-02 | Teks sumber di kode tetap bahasa Indonesia, atau berpindah ke bahasa Inggris seperti BC? | Tetap Indonesia. Layar lama cukup dibungkus, dan pengguna terbanyak membaca teks yang ditulis langsung, bukan terjemahan |
| MB-03 | Pesan server diterjemahkan di batas HTTP, atau server mengirim kode dan parameter lalu layar yang merakit kalimat? | Di batas HTTP. Bentuk jawaban dan layar tidak berubah |
| MB-04 | "Multi format" yang diminta berarti banyak tampilan untuk satu dokumen, format angka dan tanggal per wilayah, atau jenis berkas (PDF, Word, Excel)? | **Masih terbuka.** Rancangan ini mencakup ketiganya lewat mesin cetak; perlu dipastikan ke peminta mana yang ditunggu lebih dulu |
| MB-05 | Teks yang disimpan ke database oleh sistem, misalnya keterangan posting dan catatan riwayat, ditulis dalam bahasa apa? | Bahasa bawaan legal entity, karena baris itu dibaca banyak orang dan tidak boleh berubah menurut siapa yang menulisnya |
| MB-06 | Terjemahan data master: satu tabel per master atau satu tabel generik? | Per master, alasannya di atas |
| MB-07 | Konsol di control-plane-metta ikut multi bahasa? | Tidak. Pemakainya operator internal |

## Lihat juga

- [Dokumen cetak, layout, dan ekspor](23-document-rendering.md): mesin yang akan membawa bahasa dan tampilan dokumen
- [Satuan dan konversi](16-units-of-measure.md): pemilik `uom_translations`, pola tabel terjemahan yang ditiru
- [Buku alamat](24-global-address-book.md): pemilik `parties.language`
