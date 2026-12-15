import type { Catalog } from '@operations-metta/ui/i18n';

export const coreEnCatalog = {
    // Core navigation & areas
    'Sys Admin': 'Sys Admin',
    Kasir: 'Cashier',
    Inventory: 'Inventory',
    Pembelian: 'Purchasing',
    Dashboard: 'Dashboard',
    Organisasi: 'Organization',
    'Legal entity': 'Legal entity',
    'Operating unit': 'Operating unit',
    'Hierarki organisasi': 'Organization hierarchy',
    'Buku alamat': 'Address book',
    Pihak: 'Parties',
    Pekerjaan: 'Occupations',
    'Cek data ganda': 'Duplicate check',
    Vendor: 'Vendors',
    'Termin pembayaran': 'Payment terms',
    Akses: 'Access',
    User: 'Users',
    Role: 'Roles',
    'Susun role': 'Security configuration',
    Wilayah: 'Geography',
    Pengaturan: 'Settings',
    'Nomor dokumen': 'Document numbering',
    Cetak: {
        default: 'Reporting',
        action: 'Print',
    },
    'Layout cetak': 'Print layouts',
    'Kop surat': 'Letterheads',
    'Data sharing': 'Data sharing',
    Harga: 'Pricing',
    'Kelompok harga': 'Price groups',
    'Komponen biaya': 'Charge components',
    'Mata uang': 'Currencies',
    Kurs: 'Exchange rates',
    Bank: 'Banking',
    'Rekening bank': 'Bank accounts',
    Kalender: 'Calendars',
    'Template jam kerja': 'Working time templates',
    Pembayaran: 'Payments',
    'Pembayaran Hutang': 'Receivable payments',
    Clerk: 'Clerk',
    'Clerk Start / End': 'Clerk Start / End',
    'Daftar Clerk': 'Clerk list',
    Setup: 'Setup',
    'Jenis bayar': 'Payment methods',
    Merchan: 'Merchants',
    Diskon: 'Discounts',
    'Setelan kasir': 'Cashier settings',
    Barang: 'Items',
    'Satuan barang': 'Item units',
    Transaksi: 'Transactions',
    Amprah: 'Transfer orders',
    Mutasi: 'Transfer shipments',
    'Penerimaan mutasi': 'Transfer receipts',
    'Penyesuaian stok': 'Stock adjustments',
    'Opname stok': 'Stock counts',
    Stok: 'Stock',
    'Kartu stok': 'Item ledger entries',
    'Stok per lokasi': 'Stock by location',
    'Setelan persediaan': 'Inventory setup',
    'Periode persediaan': 'Inventory periods',
    Lokasi: 'Locations',
    'Petugas lokasi': 'Warehouse employees',
    'Kategori barang': 'Item categories',
    'Profil pelacakan': 'Item tracking codes',
    Satuan: 'Units of measure',
    'Alasan penyesuaian': 'Reason codes',
    'Sumber dana': 'Funding sources',
    'Program pengadaan': 'Procurement programs',
    Umum: 'General',
    'Master barang': 'Item master',
    'Master barang & lokasi': 'Items & locations',
    Anggaran: 'Budgets',
    Pengadaan: 'Purchasing',
    'Permintaan pembelian': 'Purchase requisitions',
    'Purchase order': 'Purchase orders',
    'Penerimaan barang': 'Purchase receipts',
    'Faktur & Utang': 'Invoices & Payables',
    'Faktur pembelian': 'Purchase invoices',
    'Nota kredit pembelian': 'Purchase credit memos',
    'Utang vendor': 'Vendor ledger',
    'Pembayaran ke vendor': 'Vendor payments',

    // Shell chrome, navigation & command palette
    Beranda: 'Home',
    'Cari halaman': 'Search pages',
    'Temukan halaman yang dapat Anda buka.': 'Find a page you can open.',
    'Cari halaman…': 'Search pages…',
    'Tidak ada halaman yang cocok.': 'No matching pages found.',
    'Halaman & tugas': 'Pages & tasks',
    'Laporan & analisis': 'Reports & analytics',
    Tugas: 'Tasks',
    Laporan: 'Reports',
    Administrasi: 'Administration',
    'Buka CoMetta': 'Open CoMetta',
    'CoMetta (Ctrl+I)': 'CoMetta (Ctrl+I)',
    'Gunakan tema terang': 'Switch to light theme',
    'Gunakan tema gelap': 'Switch to dark theme',
    'Buka menu profil': 'Open profile menu',
    'Menu utama': 'Main menu',
    'Menu {label}': '{label} menu',
    'Tutup menu': 'Close menu',
    'Ciutkan menu': 'Collapse menu',
    'Sematkan menu': 'Pin menu',
    'Katalog aplikasi': 'App launcher',
    'Buka aplikasi yang tersedia untuk akun Anda.':
        'Open apps available to your account.',
    'Cari aplikasi': 'Search apps',
    'Cari aplikasi…': 'Search apps…',
    'Belum dipasang': 'Not installed',
    'Tidak ada aplikasi yang cocok.': 'No matching apps found.',
    'Dashboard ini belum berisi': 'This dashboard has no content yet',
    'Dashboard {area}': '{area} Dashboard',
    'Ringkasan untuk area ini belum disiapkan. Buka halaman yang Anda perlukan dari menu di kiri.':
        'No summary is configured for this area yet. Open the page you need from the menu on the left.',
    'Halaman tidak ditemukan': 'Page not found',
    'Alamat ini tidak menunjuk halaman mana pun.':
        'This address does not point to any page.',
    'Ke beranda': 'Go home',
    'Ruang kerja belum dapat dibuka': 'Workspace could not be opened',
    'Ruang kerja belum dapat dimuat.': 'Workspace could not be loaded.',
    'Halaman ini belum dapat dimuat.': 'This page could not be loaded.',
    'Coba lagi': 'Retry',
    'Memuat…': 'Loading…',
    Keluar: 'Log out',
    Profil: 'Profile',
    Setelan: 'Settings',
    Bahasa: 'Language',
    'Belum berhasil keluar.': 'Could not log out.',
    'Belum ada halaman yang dapat Anda buka':
        'There are no pages you can open yet',
    'Minta pengelola aplikasi di klinik Anda memberi akses ke halaman yang Anda perlukan.':
        'Ask your workspace administrator to grant access to the pages you need.',
    'Permintaan belum berhasil.': 'The request did not succeed.',
    'Sesi login sudah berakhir. Masuk lagi untuk melanjutkan; isian di layar ini belum hilang.':
        'Your sign-in session has expired. Sign in again to continue; your entries on this screen have not been lost.',
    '{fallback} Terjadi gangguan sistem. Hubungi pengelola aplikasi.':
        '{fallback} A system error occurred. Contact your administrator.',
    'Data ini belum dapat dibuka.': 'This record could not be opened.',
    'Perubahan belum disimpan.': 'Changes were not saved.',
    'Perubahan belum disimpan': 'Changes were not saved',
    'Periksa isian yang ditandai sebelum melanjutkan.':
        'Check the highlighted fields before continuing.',

    // Environment badges
    'Tempat peragaan: angkanya bukan angka sungguhan, dan tidak ada email, webhook, maupun laporan terjadwal yang dikirim.':
        'Demonstration environment: numbers are not real, and no email, webhook, or scheduled reports are sent.',
    'Salinan untuk mencoba-coba: perubahan tidak sampai ke tempat kerja sebenarnya, dan tidak ada email, webhook, maupun laporan terjadwal yang dikirim.':
        'Sandbox copy: changes do not affect the live workspace, and no email, webhook, or scheduled reports are sent.',
    'Bukan tempat kerja yang sebenarnya: tidak ada email, webhook, maupun laporan terjadwal yang dikirim.':
        'Non-production workspace: no email, webhook, or scheduled reports are sent.',

    // Workspace switcher
    'Tempat kerja belum berubah. Coba lagi.':
        'Workspace could not be changed. Try again.',
    'Pilih tempat kerja: {context}': 'Switch workspace: {context}',
    'Tempat kerja': 'Workspace',
    'Daftar transaksi mengikuti legal entity aktif. Unit kerja menjadi pilihan awal transaksi baru. Hak akses Anda tetap berlaku.':
        'Transaction lists follow the active legal entity. Your operating unit becomes the default for new transactions. Your permissions remain the same.',
    'Tempat kerja belum berubah': 'Workspace was not changed',
    'Ruang kerja': 'Tenant',
    'Cari ruang kerja…': 'Search tenants…',
    'Ruang kerja tidak ditemukan.': 'Tenant not found.',
    'Terapkan untuk membuka ruang kerja ini. Setelah itu, pilih legal entity dan unit yang tersedia di dalamnya.':
        'Apply to open this tenant. After that, choose an available legal entity and unit inside it.',
    'Cari legal entity…': 'Search legal entities…',
    'Legal entity tidak ditemukan.': 'Legal entity not found.',
    'Belum ada legal entity yang tersedia.': 'No legal entities available.',
    'Unit kerja': 'Operating unit',
    'Cari unit kerja…': 'Search operating units…',
    'Unit kerja tidak ditemukan.': 'Operating unit not found.',
    'Belum ada unit kerja yang tersedia.': 'No operating units available.',
    'Halaman akan dimuat ulang saat diterapkan. Selesaikan isian yang belum disimpan sebelum berpindah.':
        'The page will reload when applied. Save or finish any pending changes before switching.',
    'Menerapkan…': 'Applying…',
    Terapkan: 'Apply',

    // Login & SSO
    'Masuk ke akun Anda': 'Sign in to your account',
    'Gunakan email dan kata sandi akun Anda.':
        'Use your account email and password.',
    'Belum berhasil masuk': 'Sign-in failed',
    'Belum berhasil masuk.': 'Sign-in failed.',
    'Belum berhasil masuk dengan SSO. Silakan ulangi.':
        'Could not sign in with SSO. Please try again.',
    'Akun ini memakai verifikasi dua langkah, yang belum tersedia di aplikasi ini. Hubungi pengelola aplikasi.':
        'This account uses two-factor authentication, which is not yet supported in this app. Contact your administrator.',
    Email: 'Email',
    'Kata sandi': 'Password',
    Masuk: 'Sign in',
    'Masuk dengan SSO': 'Sign in with SSO',
    'Sembunyikan kata sandi': 'Hide password',
    'Tampilkan kata sandi': 'Show password',
    'Akun SSO ini belum tertaut ke akun mana pun di ruang kerja ini. Masuk dengan email dan kata sandi, lalu tautkan akun SSO dari halaman Profil.':
        'This SSO account is not linked to any account in this workspace yet. Sign in with email and password, then link your SSO account from the Profile page.',
    'Akun SSO ini sudah tertaut, tetapi belum diberi akses ke ruang kerja ini. Hubungi pengelola ruang kerja Anda.':
        'This SSO account is already linked, but has not been granted access to this workspace yet. Contact your workspace administrator.',
    'Proses masuk dengan SSO sudah kedaluwarsa atau dibuka di peramban lain. Silakan ulangi.':
        'The SSO sign-in flow has expired or was started in another browser. Please try again.',
    'Layanan SSO sedang tidak bisa dihubungi. Coba lagi nanti, atau masuk dengan kata sandi.':
        'The SSO service is currently unreachable. Try again later, or sign in with your password.',
    'Masuk dengan SSO dibatalkan.': 'SSO sign-in was cancelled.',
    'Akun SSO ini sudah tertaut ke akun lain, atau akun Anda sudah tertaut ke akun SSO lain.':
        'This SSO account is already linked to another account, or your account is already linked to a different SSO account.',

    // Profile & Preferences
    'Setelan disimpan.': 'Settings saved.',
    'Setelan belum disimpan.': 'Settings were not saved.',
    'Setelan belum disimpan': 'Settings were not saved',
    'Tampilan modal': 'Modal layout',
    'Kartu data diberi jarak di atas dan bawah, tombol data sebelumnya dan berikutnya di luar kartu.':
        'Record cards have top and bottom spacing, with previous/next record buttons outside the card.',
    'Kartu data setinggi area kerja, tombol data sebelumnya dan berikutnya di tepi kartu.':
        'Record cards span full workspace height, with previous/next record buttons along the card edges.',
    'Ikuti legal entity': 'Follow legal entity',
    'Memakai bahasa bawaan legal entity aktif.':
        'Uses the default language of the active legal entity.',
    'Bahasa Indonesia': 'Bahasa Indonesia',
    'Menampilkan layar, menu, dan pesan dalam bahasa Indonesia.':
        'Displays screens, menus, and messages in Indonesian.',
    English: 'English',
    'Menampilkan layar, menu, dan pesan dalam bahasa Inggris.':
        'Displays screens, menus, and messages in English.',
    'Format angka & tanggal': 'Number & date format',
    'Memakai format angka, pemisah ribuan, dan kalender bawaan legal entity aktif.':
        'Uses the default number formatting, thousands separator, and calendar of the active legal entity.',
    'Indonesia (1.234,56)': 'Indonesia (1.234,56)',
    'Titik sebagai pemisah ribuan dan koma sebagai pemisah desimal.':
        'Dot as thousands separator and comma as decimal separator.',
    'English US (1,234.56)': 'English US (1,234.56)',
    'Koma sebagai pemisah ribuan dan titik sebagai pemisah desimal.':
        'Comma as thousands separator and dot as decimal separator.',
    'English UK (1,234.56)': 'English UK (1,234.56)',
    'Koma sebagai pemisah ribuan, titik untuk desimal, dan kalender Inggris.':
        'Comma as thousands separator, dot for decimals, and UK calendar.',
    'Belum berhasil menautkan akun SSO. Silakan ulangi.':
        'Could not link the SSO account. Please try again.',
    'Belum berhasil menautkan akun SSO.': 'Could not link the SSO account.',
    'Tautan akun SSO dilepas.': 'SSO account unlinked.',
    'Tautan akun SSO belum dilepas.': 'Could not unlink the SSO account.',
    Nama: 'Name',
    'Akun SSO': 'SSO account',
    'Akun SSO berhasil ditautkan.': 'SSO account linked successfully.',
    'Akun SSO belum ditautkan': 'SSO account was not linked',
    'Akun ini sudah tertaut ke akun SSO{email}. Anda bisa masuk dengan tombol "Masuk dengan SSO" di halaman masuk.':
        'This account is already linked to SSO account{email}. You can sign in using the "Sign in with SSO" button on the sign-in page.',
    'Lepas tautan': 'Unlink',
    'Akun ini hanya bisa masuk lewat SSO, jadi tautannya tidak bisa dilepas.':
        'This account can only sign in via SSO, so the link cannot be removed.',
    'Akun ini belum punya kata sandi, jadi belum bisa ditautkan ke akun SSO dari sini.':
        'This account does not have a password yet, so it cannot be linked to an SSO account from here.',
    'Tautkan akun SSO perusahaan supaya Anda bisa masuk tanpa mengetik kata sandi. Ketik kata sandi akun ini dulu untuk memastikan ini memang Anda.':
        'Link your company SSO account so you can sign in without typing a password. Enter this account password first to confirm it is you.',
    'Tautkan akun SSO': 'Link SSO account',

    // Legal entity & Organization directory
    'Zona waktu': 'Time zone',
    'Cari zona waktu...': 'Search time zones...',
    'Zona waktu tidak ditemukan.': 'Time zone not found.',
    'Dipakai pengguna yang belum memilih zona waktunya sendiri di profil.':
        'Used by users who have not set their own time zone in their profile.',
    'Bahasa bawaan': 'Default language',
    'Dipakai pengguna yang setelan bahasanya mengikuti legal entity.':
        'Used by users whose language setting follows the legal entity.',
    'Format angka & tanggal bawaan': 'Default number & date format',
    'Dipakai pengguna yang format angka dan kalendernya mengikuti legal entity.':
        'Used by users whose number format and calendar follow the legal entity.',
    'Kode legal entity': 'Legal entity code',
    'Contoh: PT-ERS': 'Example: PT-ERS',
    '2–16 karakter unik.': '2–16 unique characters.',
    'Kode Negara (ISO)': 'Country code (ISO)',
    ID: 'ID',
    'Tipe operating unit': 'Operating unit type',
    'Kode unit': 'Unit code',
    'Contoh: KLN-A': 'Example: KLN-A',
    'Belum diisi': 'Not set',
    'Kode unik untuk membedakan unit yang namanya sama. Gunakan huruf besar, angka, atau tanda hubung. Kode ini juga dikirim ke Finance.':
        'Unique code to distinguish units with the same name. Use uppercase letters, digits, or hyphens. This code is also sent to Finance.',
    'Organisasi dibuat.': 'Organization created.',
    'Organisasi belum dibuat.': 'Organization was not created.',
    'Organisasi belum dibuat': 'Organization was not created',
    'Organisasi diperbarui.': 'Organization updated.',
    'Legal entity baru': 'New legal entity',
    'Operating unit baru': 'New operating unit',
    'Nama Organisasi': 'Organization name',
    'Nama legal entity': 'Legal entity name',
    'Nama operating unit': 'Operating unit name',
    Alamat: 'Address',
    '{count} alamat': '{count} addresses',
    'Informasi kontak': 'Contact information',
    '{count} kontak': '{count} contacts',
    Aktif: 'Active',
    Nonaktif: 'Inactive',
    'Alamat organisasi': 'Organization addresses',
    'Telepon, email, dan kontak lain': 'Phone, email, and other contacts',
    'Cari {target}': 'Search {target}',
    'Cari nama atau kode...': 'Search name or code...',
    Kode: 'Code',
    'Belum ada nomor': 'No number yet',
    'Belum ada organisasi yang cocok.': 'No matching organizations found.',
    'Pilih {target}': 'Select {target}',
    'Pilih organisasi dari daftar untuk melihat atau mengubah rinciannya.':
        'Select an organization from the list to view or edit its details.',

    // Shell shared lookups, print action & party addresses
    'Cari kode atau nama negara…': 'Search country code or name…',
    'Negara tidak ditemukan.': 'Country not found.',
    'Cari {label}…': 'Search {label}…',
    'Cari nama…': 'Search name…',
    '{noun} tidak ditemukan.': '{noun} not found.',
    'Mata uang lokal': 'Local currency',
    'Mata uang asing': 'Foreign currency',
    '{code} (mata uang lokal)': '{code} (local currency)',
    Isi: 'Qty',
    '{code} · isi {qty}': '{code} · qty {qty}',
    'Cari kode mata uang…': 'Search currency code…',
    'Mata uang tidak ditemukan. Pilih Baru untuk menambahkan.':
        'Currency not found. Select New to add one.',
    'Mata uang tidak ditemukan. Tambahkan dulu di Mata uang.':
        'Currency not found. Add it in Currencies first.',
    'Cari satuan…': 'Search unit…',
    'Satuan tidak ditemukan.': 'Unit not found.',
    'Laporan belum bisa dibuat.': 'Report could not be generated.',
    'Dokumen belum bisa dicetak.': 'Document could not be printed.',
    'Laporan belum bisa diunduh.': 'Report could not be downloaded.',
    'Dokumen belum bisa diunduh.': 'Document could not be downloaded.',
    'Pilihan {label}': '{label} options',
    Layout: 'Layout',
    'Memuat layout…': 'Loading layouts…',
    'Layout belum bisa dimuat.': 'Could not load layouts.',
    '· Excel': '· Excel',
    'Unduh Word': 'Download Word',
    'Pihak belum tersimpan.': 'Party could not be saved.',
    Memuat: 'Loading',
    'Memuat {what}…': 'Loading {what}…',
    '{what} belum dapat dimuat.': '{what} could not be loaded.',
    alamat: 'address',
    'informasi kontak': 'contact information',
    'Delete alamat {name}?': 'Delete address {name}?',
    'Delete kontak {value}?': 'Delete contact {value}?',
    'Provinsi / negara bagian': 'Province / state',
    'Kota / kabupaten': 'City / regency',
    'Kecamatan / distrik': 'District',
    'Kelurahan / desa': 'Village',
    'Gedung / blok / lantai': 'Building / block / floor',
    RT: 'RT',
    RW: 'RW',
    'PO Box': 'PO Box',
    Penanda: 'Flags',
    'Alamat ini dipakai juga oleh {count} pihak lain. Perubahan alamatnya berlaku untuk semua pihak itu.':
        'This address is also used by {count} other parties. Changes apply to all of those parties.',
    'Nomor / alamat': 'Number / address',
    Telepon: 'Phone',
    WhatsApp: 'WhatsApp',
    Faks: 'Fax',
    'Nomor WhatsApp': 'WhatsApp number',
    'Cari {label}': 'Search {label}',
    'Belum ada pilihan untuk desa ini.':
        'No options available for this village.',
    'Memuat pilihan wilayah…': 'Loading region options…',
    'Kode pos': 'Postal code',
    'Pilihan wilayah belum dapat dimuat.': 'Could not load region options.',
    'Belum ada pilihan.': 'No options available.',
    'Pilihan ini diisi di Setup alamat. Kosongkan bila tidak ada.':
        'Options are managed in Address setup. Leave blank if none apply.',
    'Alamat belum disimpan.': 'Address could not be saved.',
    'Alamat baru': 'New address',
    Selesai: 'Done',
    'Alamat belum disimpan': 'Address was not saved',
    'Pilih alamat yang sudah tercatat bila tempatnya sama. Alamat itu dipakai bersama, jadi perubahan alamatnya berlaku untuk semua pihak yang memakainya.':
        'Choose an existing address if the location is shared. Shared addresses propagate changes to every linked party.',
    'Pakai alamat yang sudah ada': 'Use existing address',
    'Cari nama atau alamat…': 'Search name or address…',
    'Alamat tidak ditemukan.': 'Address not found.',
    'Alamat ini dipakai bersama pihak lain.':
        'This address is shared with other parties.',
    'Tulis alamat baru': 'Enter new address',
    'Alamat ini dipakai juga oleh': 'This address is also used by',
    'pihak lain. Perubahan alamatnya berlaku untuk semua pihak itu.':
        'other parties. Changes apply to all of those parties.',
    'Keterangan alamat': 'Address label',
    'Contoh: Rumah sesuai KTP': 'Example: Home address',
    Negara: 'Country',
    'Jalan dan nomor': 'Street and number',
    'Satu alamat boleh punya beberapa keperluan, misalnya alamat KTP sekaligus rumah.':
        'An address can serve multiple purposes, such as ID and residential.',
    Keperluan: 'Purposes',
    'Jadikan alamat utama': 'Set as primary address',
    'Alamat privat': 'Private address',
    'Alamat privat dan kontak di alamat ini hanya terlihat oleh pengguna yang diberi izin melihat alamat privat, dan tidak ditawarkan untuk dipakai pihak lain.':
        'Private addresses and contacts are only visible to users with private-address permission and are never suggested to other parties.',
    'Alamat ini tidak ditahan sebagai draft.':
        'This address cannot be kept as a draft.',
    'Wajib diisi.': 'Required.',
    'Pilih minimal satu keperluan alamat.':
        'Select at least one address purpose.',
    'Pilih negara.': 'Select a country.',
    'Alamat ditambahkan.': 'Address added.',
    'Alamat disimpan.': 'Address saved.',
    'Ini alamat utama. Alamat tertua yang tersisa akan menjadi alamat utama.':
        'This is the primary address. The oldest remaining address will become primary.',
    'Alamat ini tidak lagi tercatat untuk pihak ini. Pihak lain yang memakai alamat yang sama tidak terpengaruh.':
        'This address will be removed from this party. Other parties sharing it are not affected.',
    'Alamat dihapus.': 'Address deleted.',
    'Alamat belum dihapus.': 'Address could not be deleted.',
    'Alamat utama diganti.': 'Primary address changed.',
    'Alamat utama belum diganti.': 'Primary address could not be changed.',
    'Belum ada alamat. Pilih Baru untuk mengisi.':
        'No addresses yet. Select New to add one.',
    'Belum ada alamat.': 'No addresses yet.',
    'Jadikan utama': 'Set primary',
    Utama: 'Primary',
    Privat: 'Private',
    'Diubah lewat {owner}': 'Edited via {owner}',
    'pihak pemiliknya': 'its owner party',
    'Milik pihak lain': 'Owned by another party',
    'Laman web': 'Website',
    'Nomor telepon': 'Phone number',
    'Alamat email': 'Email address',
    'Nomor faks': 'Fax number',
    'Alamat laman web': 'Website URL',
    'Kontak belum disimpan.': 'Contact could not be saved.',
    Kontak: 'Contact',
    'Kontak baru': 'New contact',
    'Kontak belum disimpan': 'Contact was not saved',
    Jenis: 'Type',
    'Cari jenis': 'Search types',
    'Jenis tidak ditemukan.': 'Type not found.',
    Keterangan: {
        default: 'Label',
        note: 'Notes',
    },
    'Contoh: Pribadi': 'Example: Personal',
    'Kontak menempel pada satu alamat. Tanpa pilihan, kontak dicatat pada alamat utama.':
        'Contacts attach to an address. If left empty, it attaches to the primary address.',
    'Alamat utama': 'Primary address',
    'Cari alamat': 'Search addresses',
    'Jadikan kontak utama untuk jenis ini':
        'Set as primary contact for this type',
    'Kontak ini tidak ditahan sebagai draft.':
        'This contact cannot be kept as a draft.',
    'Kontak ditambahkan.': 'Contact added.',
    'Kontak disimpan.': 'Contact saved.',
    'Ini kontak utama untuk jenisnya. Kontak lain dengan jenis yang sama akan menjadi utama.':
        'This is the primary contact for its type. Another contact of the same type will become primary.',
    'Kontak ini tidak lagi tercatat untuk pihak ini.':
        'This contact will no longer be listed for this party.',
    'Kontak dihapus.': 'Contact deleted.',
    'Kontak belum dihapus.': 'Contact could not be deleted.',
    'Belum ada kontak. Pilih Baru untuk mengisi.':
        'No contacts yet. Select New to add one.',
    'Belum ada kontak.': 'No contacts yet.',

    // CoMetta copilot pane
    CoMetta: 'CoMetta',
    BETA: 'BETA',
    Rekan: 'Colleague',
    'Ubah lebar panel CoMetta': 'Resize CoMetta panel',
    'Geser untuk mengubah lebar (klik ganda untuk reset)':
        'Drag to resize (double-click to reset)',
    'Riwayat percakapan': 'Conversation history',
    'Opsi lainnya': 'More options',
    'Percakapan baru': 'New conversation',
    'Memori & Persetujuan': 'Memory & Approvals',
    'Baca layar: Aktif': 'Screen context: On',
    'Baca layar: Mati': 'Screen context: Off',
    'Menjalankan {tool}… ({seconds}s)': 'Running {tool}… ({seconds}s)',
    'Sedang berpikir… ({seconds}s)': 'Thinking… ({seconds}s)',
    'Diproses {seconds}s · {steps} langkah':
        'Processed in {seconds}s · {steps} steps',
    'Perkecil panel CoMetta': 'Restore CoMetta panel width',
    'Perbesar panel CoMetta': 'Expand CoMetta panel',
    'Tutup CoMetta (Ctrl+I)': 'Close CoMetta (Ctrl+I)',
    'Tutup CoMetta': 'Close CoMetta',
    'CoMetta sedang tidak tersedia': 'CoMetta is currently unavailable',
    'Layanan tidak merespons saat ini. Coba periksa ulang beberapa saat lagi.':
        'The service is not responding right now. Please check again shortly.',
    'Periksa ulang': 'Check again',
    'Riwayat Percakapan': 'Conversation History',
    'Pilih percakapan sebelumnya untuk melihat atau melanjutkannya.':
        'Choose a previous conversation to view or continue it.',
    Muat: 'Load',
    'Memuat riwayat percakapan...': 'Loading conversation history...',
    'Belum ada riwayat percakapan tersimpan.':
        'No saved conversation history yet.',
    '{count} pesan': '{count} messages',
    'Hapus percakapan': 'Delete conversation',
    'Aturan dan preferensi yang diusulkan asisten perlu persetujuan sebelum diterapkan.':
        'Assistant-proposed rules and preferences require approval before taking effect.',
    'Menunggu Persetujuan ({count})': 'Pending Approval ({count})',
    'Belum ada usulan memori baru.': 'No new memory proposals yet.',
    Pribadi: 'Personal',
    Setujui: 'Approve',
    Tolak: 'Reject',
    'Memori Aktif ({count})': 'Active Memory ({count})',
    'Belum ada memori aktif.': 'No active memories yet.',
    'Hapus memori': 'Delete memory',
    'Lanjutkan chat terakhir': 'Resume last chat',
    'Hai {name}': 'Hi {name}',
    Urungkan: 'Undo',
    'Dipilih: {value}': 'Selected: {value}',
    'Lainnya…': 'Other…',
    Kirim: 'Send',
    'Konfirmasi aksi:': 'Confirm action:',
    'Keputusan: {value}': 'Decision: {value}',
    Disetujui: 'Approved',
    Ditolak: 'Rejected',
    'Terjadi kesalahan saat memproses permintaan.':
        'An error occurred while processing the request.',
    'Dihentikan oleh pengguna': 'Stopped by user',
    'Jawaban membantu': 'Helpful response',
    'Bagus / membantu': 'Good / helpful',
    'Jawaban kurang sesuai': 'Unhelpful response',
    'Kurang sesuai': 'Needs improvement',
    'Tindakan hasil': 'Response actions',
    'Tindakan lainnya': 'More actions',
    Tersalin: 'Copied',
    'Salin teks': 'Copy text',
    'CoMetta tidak tersedia…': 'CoMetta unavailable…',
    'Tulis pesan…': 'Write a message…',
    'Hentikan respons': 'Stop response',
    'Hentikan (Stop)': 'Stop',
    'Kirim pesan': 'Send message',
    'Kirim (Enter)': 'Send (Enter)',
    'Layanan CoMetta sedang tidak tersedia.':
        'CoMetta service is currently unavailable.',
    'Gagal memproses permintaan (HTTP {status}).':
        'Failed to process request (HTTP {status}).',
    'Gagal memproses permintaan.': 'Failed to process request.',
    'Koneksi ke asisten AI terputus.':
        'Connection to the AI assistant was lost.',
    ' · {seconds}s': ' · {seconds}s',

    // Core HTTP validation & authorization errors
    'Not Found': 'Not Found',
    'Unauthenticated.': 'Unauthenticated.',
    'CSRF token mismatch.': 'CSRF token mismatch.',
    'Ganti kata sandi sebelum melanjutkan.':
        'Change your password before continuing.',
    'Tidak diizinkan.': 'Forbidden.',
    'Email atau kata sandi salah.': 'Incorrect email or password.',
    'Terlalu banyak percobaan masuk. Coba lagi dalam {seconds} detik.':
        'Too many sign-in attempts. Try again in {seconds} seconds.',
    'Setelan ini tidak dikenal.': 'Unknown preference.',
    'Pilih salah satu pilihan yang tersedia.':
        'Select one of the available options.',
    'Akun ini tidak ditemukan.': 'Account not found.',
    'Pilih legal entity di tempat kerja sebelum melanjutkan.':
        'Select a legal entity in the workspace before continuing.',
    'Legal entity transaksi harus sama dengan legal entity aktif. Ganti tempat kerja terlebih dahulu.':
        'Transaction legal entity must match the active legal entity. Switch workspace first.',
    'Data ini berada di luar unit kerja yang dapat Anda akses.':
        'This record is outside the operating units you can access.',
    'Tenant tidak tersedia untuk identity ini.':
        'Tenant is not available for this identity.',
    'Perubahanmu belum disimpan karena data ini sudah diubah sejak kamu membukanya. Muat ulang untuk melihat data terbaru, lalu ulangi perubahanmu.':
        'Your changes were not saved because this record changed after you opened it. Reload to view the latest data, then try again.',
    'The given data was invalid.': 'The given data was invalid.',
    'Kode legal entity sudah digunakan pada tenant ini.':
        'This legal entity code is already used in this tenant.',
    'Kode legal entity sudah dipakai legal entity lain dalam bisnis ini.':
        'This legal entity code is already used by another legal entity in this business.',
    'Isi kode legal entity.': 'Enter a legal entity code.',
    'Kode legal entity berisi 2 sampai 16 huruf, angka, atau tanda hubung, dan tidak diawali tanda hubung.':
        'Legal entity code must contain 2 to 16 letters, digits, or hyphens, and cannot start with a hyphen.',
    'Isi kode negara.': 'Enter a country code.',
    'Kode negara terdiri dari 2 huruf, misalnya ID.':
        'Country code must be 2 letters, for example ID.',
    'Isi nama organisasi.': 'Enter an organization name.',
    'Nama organisasi paling banyak 150 karakter.':
        'Organization name may not exceed 150 characters.',
    'Zona waktu hanya untuk legal entity.':
        'Time zone is only applicable to legal entities.',
    'Pilih zona waktu dari daftar.': 'Select a time zone from the list.',
    'Bahasa hanya untuk legal entity.':
        'Language is only applicable to legal entities.',
    'Pilih bahasa dari daftar.': 'Select a language from the list.',
    'Format angka & tanggal hanya untuk legal entity.':
        'Number & date format is only applicable to legal entities.',
    'Pilih format angka & tanggal dari daftar.':
        'Select a number & date format from the list.',
    'Identitas cetak belum dapat diubah dari sini.':
        'Print identity cannot be updated from here yet.',
    'Pilih tipe operating unit.': 'Select an operating unit type.',
    'Pilih tipe operating unit dari daftar.':
        'Select an operating unit type from the list.',
    'Kode unit hanya untuk operating unit.':
        'Unit code is only applicable to operating units.',
    'Isi kode unit untuk Business unit atau Department.':
        'Enter a unit code for Business unit or Department.',
    'Kode unit hanya boleh huruf besar, angka, dan tanda hubung, tanpa spasi.':
        'Unit code may only contain uppercase letters, digits, and hyphens without spaces.',

    // SATUSEHAT navigation & screens
    SATUSEHAT: 'SATUSEHAT',
    Pengiriman: 'Transmissions',
    'Dashboard SATUSEHAT': 'SATUSEHAT Dashboard',
    'Pengiriman Encounter': 'Encounter Transmissions',
    'Pengaturan koneksi': 'Connection settings',
    'Pengaturan koneksi disimpan.': 'Connection settings saved.',
    'Pengaturan koneksi gagal disimpan.':
        'Connection settings could not be saved.',
    'Koneksi Sandbox berhasil untuk {name}.':
        'Sandbox connection succeeded for {name}.',
    'Koneksi Sandbox berhasil.': 'Sandbox connection succeeded.',
    'Koneksi Sandbox gagal diperiksa.': 'Sandbox connection test failed.',
    'Menguji koneksi…': 'Testing connection…',
    'Tes koneksi': 'Test connection',
    'SATUSEHAT Sandbox': 'SATUSEHAT Sandbox',
    'Organization ID': 'Organization ID',
    'Client ID': 'Client ID',
    'Isi hanya jika ingin memperbarui Client Secret.':
        'Fill in only when updating the Client Secret.',
    'Client Secret': 'Client Secret',
    'Aktifkan pengiriman ke Sandbox': 'Enable transmission to Sandbox',
    Fasyankes: 'Healthcare facility',
    'Koneksi legal entity': 'Legal entity connection',
    'Cari fasyankes…': 'Search healthcare facility…',
    'Fasyankes tidak ditemukan.': 'Healthcare facility not found.',
    'Dalam antrean': 'Queued',
    'Sedang dikirim': 'Sending',
    'Menunggu percobaan ulang': 'Waiting for retry',
    'Perlu diperiksa': 'Needs attention',
    'Perlu rekonsiliasi': 'Needs reconciliation',
    'Belum terkirim': 'Not sent yet',
    'Semua status': 'All statuses',
    Terkirim: 'Sent',
    Dibatalkan: 'Cancelled',
    'Kunjungan dibatalkan sebelum dikirim': 'Visit cancelled before sending',
    'Data pasien belum ditemukan': 'Patient record not found',
    'Periksa identitas pasien': 'Verify patient identity details',
    'IHS pasien belum ditemukan': 'Patient IHS number not found',
    'IHS pasien perlu diverifikasi': 'Patient IHS number requires verification',
    'Data nakes belum ditemukan': 'Practitioner record not found',
    'Periksa identitas nakes': 'Verify practitioner identity details',
    'IHS nakes belum ditemukan': 'Practitioner IHS number not found',
    'IHS nakes perlu diverifikasi':
        'Practitioner IHS number requires verification',
    'Lokasi belum dipetakan ke SATUSEHAT':
        'Location has not been mapped to SATUSEHAT',
    'Kode cara pulang belum dipetakan':
        'Discharge disposition code has not been mapped',
    'Pemetaan SNOMED CT diagnosis belum tersedia':
        'Diagnosis SNOMED CT mapping is missing',
    'Pemetaan SNOMED CT keluhan belum tersedia':
        'Complaint SNOMED CT mapping is missing',
    'Pemetaan SNOMED CT kesadaran belum tersedia':
        'Consciousness SNOMED CT mapping is missing',
    'Koneksi fasyankes belum tersedia': 'Facility connection is not configured',
    'Pemeriksa tanda vital belum terhubung ke data nakes':
        'Vital signs performer is not linked to a practitioner record',
    'Periksa hasil kirim data klinis di SATUSEHAT':
        'Review clinical resource transmission status in SATUSEHAT',
    'Pengiriman Sandbox belum aktif': 'Sandbox transmission is not enabled',
    'Periksa ID Encounter di SATUSEHAT': 'Verify Encounter ID in SATUSEHAT',
    'SATUSEHAT sedang tidak dapat dihubungi':
        'SATUSEHAT is currently unreachable',
    'SATUSEHAT menolak data pada percobaan terakhir':
        'SATUSEHAT rejected the payload on the last attempt',
    'Bagian data yang diwajibkan SATUSEHAT belum terisi':
        'Required SATUSEHAT fields are missing',
    'Nilai atau kode data tidak diterima SATUSEHAT':
        'Field value or terminology code was rejected by SATUSEHAT',
    'Data rujukan tidak ditemukan di SATUSEHAT':
        'Referenced resource was not found in SATUSEHAT',
    'Koneksi fasyankes ditolak oleh SATUSEHAT':
        'Facility credentials were rejected by SATUSEHAT',
    'SATUSEHAT membatasi jumlah permintaan':
        'SATUSEHAT rate-limited the request',
    'Data bertentangan dengan catatan SATUSEHAT':
        'Payload conflicts with existing SATUSEHAT record',
    'Pemetaan kode atau petugas lab belum lengkap':
        'Laboratory code or practitioner mapping is incomplete',
    'Pemetaan obat penyebab alergi atau pencatat belum lengkap':
        'Allergy medication or recorder mapping is incomplete',
    'Pemetaan SNOMED CT prognosis belum tersedia':
        'SNOMED CT prognosis mapping is missing',
    'Pemetaan SNOMED CT keadaan saat pulang belum tersedia':
        'SNOMED CT discharge condition mapping is missing',
    'Tanggal kontrol ulang belum diisi': 'Follow-up date is missing',
    'Tujuan rujukan eksternal belum diisi':
        'External referral destination is missing',
    'Penulis rencana perawatan belum terhubung ke data nakes':
        'Care plan author is not linked to a practitioner record',
    'Hasil pemeriksaan lab belum lengkap': 'Laboratory results are incomplete',
    'Hasil lab belum terhubung ke spesimen':
        'Laboratory result is not linked to a specimen',
    'Kode KFA obat belum tersedia': 'The medication has no KFA code',
    'Jumlah atau satuan obat belum dapat dipetakan':
        'Medication quantity or unit could not be mapped',
    'Rute pemberian obat belum dipetakan':
        'Medication route has not been mapped',
    'Aturan waktu pemberian obat belum lengkap':
        'Medication timing instructions are incomplete',
    'Dokter yang meresepkan belum tersedia': 'Prescriber is missing',
    'Petugas penyerahan obat belum terhubung ke data nakes':
        'Medication dispenser is not linked to a practitioner record',
    'Waktu penyiapan atau penyerahan obat belum lengkap':
        'Medication preparation or handover time is missing',
    'Penyerahan obat belum terhubung ke resep SATUSEHAT':
        'Medication dispense is not linked to a SATUSEHAT prescription',
    'Pengeluaran stok untuk penyerahan obat belum tercatat':
        'Medication stock issue is not recorded',
    'Pengiriman obat racikan belum didukung':
        'Transmission of compounded medication is not supported',
    'Pengiriman obat pengganti belum didukung':
        'Transmission of substituted medication is not supported',
    'Pengiriman obat dari beberapa batch belum didukung':
        'Transmission of medication from multiple batches is not supported',
    'Pengkaji resep belum terhubung ke data nakes':
        'Prescription reviewer is not linked to a practitioner record',
    'Pengkajian resep belum terhubung ke resep SATUSEHAT':
        'Prescription review is not linked to a SATUSEHAT prescription',
    'Data vaksin KFA, batch, kedaluwarsa, atau pelaksana imunisasi belum lengkap':
        'Immunization KFA vaccine code, batch, expiry date, or performer is incomplete',
    'Periksa ID Medication di SATUSEHAT': 'Check Medication ID in SATUSEHAT',
    'Tekanan darah sistolik': 'Systolic blood pressure',
    'Tekanan darah diastolik': 'Diastolic blood pressure',
    'Tinggi badan': 'Height',
    'Berat badan': 'Weight',
    'Lingkar perut': 'Waist circumference',
    'Denyut nadi': 'Pulse rate',
    'Frekuensi napas': 'Respiratory rate',
    'Saturasi oksigen': 'Oxygen saturation',
    'Suhu tubuh': 'Body temperature',
    'Tingkat kesadaran': 'Consciousness level',
    'Tanda vital': 'Vital signs',
    'Condition / Diagnosis': 'Condition / Diagnosis',
    'Condition / Keluhan utama': 'Condition / Chief complaint',
    'Condition / Keluhan tambahan': 'Condition / Additional complaint',
    'AllergyIntolerance / Alergi obat':
        'AllergyIntolerance / Medication allergy',
    'Condition / Riwayat penyakit dahulu': 'Condition / Past medical history',
    'Condition / Riwayat penyakit sekarang':
        'Condition / Present illness history',
    'ClinicalImpression / Prognosis': 'ClinicalImpression / Prognosis',
    'Condition / Keadaan saat pulang': 'Condition / Discharge condition',
    'ServiceRequest / Kontrol ulang': 'ServiceRequest / Follow-up',
    'ServiceRequest / Rujukan eksternal': 'ServiceRequest / External referral',
    'Procedure / Tindakan': 'Procedure / Procedure',
    'Procedure / Edukasi': 'Procedure / Education',
    'CarePlan / Rencana rawat': 'CarePlan / Care plan',
    'CarePlan / Instruksi keperawatan': 'CarePlan / Nursing instruction',
    'Composition / Resume medis': 'Composition / Medical summary',
    'MedicationRequest / Resep': 'MedicationRequest / Prescription',
    'MedicationDispense / Penyerahan obat':
        'MedicationDispense / Medication handover',
    'QuestionnaireResponse / Pengkajian resep':
        'QuestionnaireResponse / Prescription review',
    'ServiceRequest / Permintaan lab': 'ServiceRequest / Laboratory order',
    'Specimen / Spesimen lab': 'Specimen / Laboratory specimen',
    'Observation / Hasil lab': 'Observation / Laboratory result',
    'DiagnosticReport / Laporan lab': 'DiagnosticReport / Laboratory report',
    'Observation / KIPI imunisasi': 'Observation / AEFI reaction',
    'Immunization / Imunisasi': 'Immunization / Immunization',
    'Memuat ringkasan pengiriman…': 'Loading transmission summary…',
    'Ringkasan pengiriman gagal dimuat.':
        'Transmission summary could not be loaded.',
    '{status} ({count})': '{status} ({count})',
    'Memuat rincian pengiriman…': 'Loading transmission details…',
    'Rincian pengiriman gagal dimuat.':
        'Transmission details could not be loaded.',
    'Periksa rincian pengiriman': 'Review transmission details',
    NoReg: 'Reg. No.',
    'Status pengiriman': 'Transmission status',
    'Keterangan terakhir': 'Latest note',
    'Data bermasalah': 'Affected resource',
    'Bagian data': 'Data path',
    'Respons SATUSEHAT': 'SATUSEHAT response',
    'HTTP {status}': 'HTTP {status}',
    'Aturan SATUSEHAT': 'SATUSEHAT rule',
    'Rincian data pengiriman': 'Transmitted resources breakdown',
    'Ditolak pada percobaan terakhir': 'Rejected on last attempt',
    'Hasil belum dikonfirmasi': 'Unconfirmed result',
    Diterima: 'Accepted',
    'Belum diterima': 'Not yet accepted',
    'Pengiriman masuk antrean lagi.': 'Transmission re-queued.',
    'Pengiriman belum dapat dijadwalkan ulang.':
        'Transmission could not be re-queued.',
    'Cari nomor registrasi': 'Search registration number',
    'Cari NoReg…': 'Search Reg. No.…',
    'Muat ulang': 'Reload',
    '{count} pengiriman dimuat di Sandbox':
        '{count} Sandbox transmissions loaded',
    'Lihat rincian': 'View details',
    'Tidak ada pengiriman dengan status ini.':
        'No transmissions have this status.',
    'Tidak ada pengiriman yang cocok dengan NoReg ini.':
        'No transmissions match this registration number.',
    'Belum ada pengiriman Encounter.': 'No Encounter transmissions yet.',
    Status: 'Status',
    'Pembaruan terakhir': 'Last updated',
    Percobaan: 'Attempts',
    'Periksa pengiriman ini': 'Review this transmission',
    'aturan {rule}': 'rule {rule}',
    'ID Encounter': 'Encounter ID',
    'Rincian pengiriman SATUSEHAT': 'SATUSEHAT transmission details',
    // Lampiran record (src/platform/attachments/, src/platform/shell/record-attachments.tsx).
    'Simpan dulu record ini untuk melampirkan berkas.':
        'Save this record first to attach files.',
    'Memuat lampiran…': 'Loading attachments…',
    'Lampiran belum bisa dimuat.': 'Attachments could not be loaded.',
    '{name} lebih besar dari {size} MB.': '{name} is larger than {size} MB.',
    'Lampiran ditambahkan.': 'Attachment added.',
    'Lampiran belum ditambahkan.': 'The attachment was not added.',
    'Arsipkan lampiran': 'Archive attachment',
    'Lampiran "{name}" tidak tampil lagi di record ini.':
        'Attachment "{name}" will no longer show on this record.',
    Arsipkan: 'Archive',
    'Lampiran diarsipkan.': 'Attachment archived.',
    'Lampiran belum diarsipkan.': 'The attachment was not archived.',
    'Lampiran belum bisa dibuka.': 'The attachment could not be opened.',
    'Lampiran belum bisa diunduh.': 'The attachment could not be downloaded.',
    'Pilih berkas lampiran': 'Choose attachment files',
    'Lampirkan berkas': 'Attach files',
    'Mengunggah…': 'Uploading…',
    '{types}, paling besar {size} MB per berkas.':
        '{types}, up to {size} MB per file.',
    'Belum ada lampiran.': 'No attachments yet.',
    'Buka {name}': 'Open {name}',
    'Unduh {name}': 'Download {name}',
    'Arsipkan {name}': 'Archive {name}',
    'Pilih berkas PDF, JPG, PNG, DOCX, atau XLSX.':
        'Choose a PDF, JPG, PNG, DOCX, or XLSX file.',
    'Jenis berkas harus PDF, JPG, PNG, DOCX, atau XLSX.':
        'The file must be PDF, JPG, PNG, DOCX, or XLSX.',
    'Ukuran berkas paling besar 10 MB.': 'Files can be at most 10 MB.',
    'Isi berkas tidak cocok dengan jenisnya. Simpan ulang berkasnya lalu unggah lagi.':
        'The file content does not match its type. Save the file again, then upload it again.',
    'Baris dokumen tidak ditemukan.': 'Document line not found.',
    'Isi lampiran ini sudah tidak sama dengan saat diunggah, jadi tidak dikirim. Hubungi admin.':
        'This attachment no longer matches what was uploaded, so it was not sent. Contact your admin.',
    'Nomor vendor terbit saat disimpan.':
        'The vendor number is assigned when saved.',
    Nomor: 'No.',
} as const satisfies Catalog;
