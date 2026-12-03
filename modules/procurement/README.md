# Pengadaan

Module pengadaan mengisi sisi _sourcing_: menyiapkan dan memilih vendor sebelum pembelian. Pembelian itu sendiri (purchase order, penerimaan barang, faktur, utang vendor, pembayaran vendor) sudah ada di Core, `src/foundation/purchasing/` ([desain pembelian](../../docs/dev/41-pembelian.md)), dan tidak dibangun ulang di sini.

Acuan fungsionalnya Microsoft Dynamics 365 Business Central dan ekosistemnya.

## Apa yang masuk module ini

Patokan penempatan (keputusan pemilik produk, 26 November 2026): fitur yang juga dibutuhkan klien yang tidak membeli module ini ditaruh di Core (`src/foundation/` atau `src/platform/`). Yang hanya dipakai pengadaan ditaruh di sini.

| Sudah ada                                                   | Tempat                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| Kategori pengadaan (Setup → Pengadaan → Kategori pengadaan) | `src/sourcing/procurement-category/`, tabel `pgd_m_kategori_pengadaan` |
| Jenis vendor (Setup → Vendor → Jenis vendor)                | `src/vendor/vendor-type/`, tabel `pgd_m_jenis_vendor`                  |

Rencana berikutnya, belum dibangun: profil pengadaan vendor dan dokumen legalitasnya, prakualifikasi dan kualifikasi vendor, harga perkiraan sendiri (HPS), dan seleksi penawaran vendor.

## Data

- Awalan tabel `pgd_` (pengadaan), lalu `m_` untuk master dan `tr_` untuk transaksi.
- Kategori pengadaan dan jenis vendor milik tenant, tanpa isi bawaan. Kodenya pendek dan diketik pengguna, unik per tenant tanpa membedakan huruf besar.

## Izin

| Duty                        | Isi                      |
| --------------------------- | ------------------------ |
| `procurement.setup.inquire` | Lihat setelan pengadaan  |
| `procurement.setup.manage`  | Kelola setelan pengadaan |

## Gap

- Menghapus kategori pengadaan dan jenis vendor belum memeriksa pemakaian, karena belum ada data yang merujuknya. Pemeriksaannya ditambah bersama fitur pertama yang memakainya.
- Persetujuan (approval) menunggu mesin workflow Core dipindah dari CoreERP; module ini tidak membuat mesin persetujuan sendiri.
