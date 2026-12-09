import { z } from 'zod';

// Menu Shell, mengikuti Shell CoreERP (keputusan pemilik produk, 11 November 2026). Paling atas rail ada katalog
// aplikasi: Sys Admin untuk halaman Core, dan satu aplikasi per module dengan nama dari baris `apps` module itu. Di
// bawahnya rail berisi grup menu aplikasi yang sedang dibuka, satu grup per folder fitur di kode, jadi pembaca menu dan
// pembaca kode memakai susunan yang sama; sidebar berisi halaman grup yang dipilih. Di kode dan di `/api/v1/shell`
// aplikasi itu disebut area. URL halaman berawalan area: `/sysadmin/<folder>/...` untuk Core, `/<module>/<folder>/...`
// untuk module. Selain Sys Admin, Core memegang Kasir (`/billing/...`) yang selalu aktif serta aplikasi Core
// ber-entitlement (`entitledCoreApps`: Inventory `/inventory/...`, Pembelian `/purchasing/...`).
//
// Setiap area dibuka dengan dashboard-nya sendiri sebagai grup pertama; tidak ada dashboard bersama. Dashboard tidak
// membawa permission dan tidak membuat areanya tampil: area hanya tampil bila anggota boleh membuka salah satu halaman
// lain di dalamnya. Entri yang membawa permission hanya tampil bagi anggota yang memegangnya, dan kelompok yang semua
// entrinya tersaring ikut hilang. Ini hanya penyaring tampilan: setiap route tetap memeriksa izinnya sendiri.
//
// Hanya halaman yang sudah ada di repo ini yang masuk menu; test memeriksa setiap href punya halaman. Kelompok menu
// module memakai bentuk yang sama, dibaca dari apps.navigation yang ditulis migration module-nya.
//
// Ikon area dan grup adalah nama ikon lucide (`heart-pulse`). Ikon area module datang dari `apps.icon`, ikon grupnya
// dari `icon` di setiap grup apps.navigation; keduanya ditulis migration module. Server meneruskan namanya apa adanya,
// dan Shell yang menerjemahkannya ke ikon dari daftar yang ia kenal, dengan ikon bawaan bila tidak dikenal
// (src/platform/shell/navigation-icons.ts).
//
// Entri boleh membawa `section`: judul bagian di sidebar, dengan garis pemisah sebelum bagian berikutnya. Dipakai grup
// Setup sebuah aplikasi, yang mengumpulkan halaman pengaturan dari beberapa domain dalam satu rail (pola grup Setup di
// menu module F&O); judul bagiannya mengikuti folder domain di kode, misalnya Penjaminan untuk `coverage/`. Entri
// berjudul sama dikumpulkan menjadi satu bagian di tempat judul itu pertama muncul, karena migration module menambah
// entri di akhir grup dan tidak boleh memecah bagian yang sudah ada.
export const navigationGroupSchema = z.object({
    id: z.string(),
    label: z.string(),
    icon: z.string().optional(),
    items: z.array(
        z.object({
            id: z.string(),
            label: z.string(),
            href: z.string(),
            section: z.string().optional(),
            permission: z.string().optional(),
            keywords: z.array(z.string()).optional(),
        }),
    ),
});
type NavigationGroupEntry = z.infer<typeof navigationGroupSchema>;
type NavigationAreaEntry = {
    id: string;
    label: string;
    icon: string | null;
    groups: NavigationGroupEntry[];
};

export type EntitledCoreAppDefinition = {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly area: NavigationAreaEntry;
};

// Halaman Core. Satu kelompok per folder kemampuan di src/platform/ dan src/foundation/.
export const sysAdminArea: NavigationAreaEntry = {
    id: 'sysadmin',
    label: 'Sys Admin',
    icon: 'settings',
    groups: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'layout-dashboard',
            items: [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: '/sysadmin/dashboard',
                },
            ],
        },
        {
            id: 'organization',
            label: 'Organisasi',
            icon: 'building-2',
            items: [
                {
                    id: 'legal-entities',
                    label: 'Legal entity',
                    href: '/sysadmin/organization/legal-entities',
                    permission: 'core.organization.read',
                },
                {
                    id: 'operating-units',
                    label: 'Operating unit',
                    href: '/sysadmin/organization/operating-units',
                    permission: 'core.organization.read',
                },
                {
                    id: 'hierarchies',
                    label: 'Hierarki organisasi',
                    href: '/sysadmin/organization/hierarchies',
                    permission: 'core.organization.read',
                },
            ],
        },
        {
            id: 'address-book',
            label: 'Buku alamat',
            icon: 'contact',
            items: [
                {
                    id: 'parties',
                    label: 'Pihak',
                    href: '/sysadmin/address-book/parties',
                    permission: 'core.organization.read',
                },
                {
                    id: 'occupations',
                    label: 'Pekerjaan',
                    href: '/sysadmin/address-book/occupations',
                    permission: 'core.organization.read',
                },
                {
                    id: 'duplicate-check',
                    label: 'Cek data ganda',
                    href: '/sysadmin/address-book/duplicate-check',
                    permission: 'core.organization.read',
                },
                {
                    id: 'vendors',
                    label: 'Vendor',
                    href: '/sysadmin/address-book/vendors',
                    section: 'Vendor',
                    permission: 'core.vendor.read',
                },
                {
                    id: 'payment-terms',
                    label: 'Termin pembayaran',
                    href: '/purchasing/payment-terms',
                    section: 'Vendor',
                    permission: 'core.payment-terms.read',
                },
            ],
        },
        {
            id: 'access',
            label: 'Akses',
            icon: 'shield-check',
            items: [
                {
                    id: 'staff',
                    label: 'User',
                    href: '/sysadmin/access/staff',
                    permission: 'core.access.read',
                },
                {
                    id: 'roles',
                    label: 'Role',
                    href: '/sysadmin/access/roles',
                    permission: 'core.access.read',
                },
                {
                    id: 'security-configuration',
                    label: 'Susun role',
                    href: '/sysadmin/access/security-configuration',
                    permission: 'core.access.read',
                },
            ],
        },
        {
            id: 'geography',
            label: 'Wilayah',
            icon: 'map',
            items: [
                {
                    id: 'address-setup',
                    label: 'Pengaturan',
                    href: '/sysadmin/geography/address-setup',
                    permission: 'core.reference-data.read',
                },
            ],
        },
        {
            id: 'number-sequence',
            label: 'Nomor dokumen',
            icon: 'hash',
            items: [
                {
                    id: 'number-sequences',
                    label: 'Nomor dokumen',
                    href: '/sysadmin/number-sequences',
                    permission: 'core.number-sequence.read',
                },
            ],
        },
        {
            id: 'reporting',
            label: 'Cetak',
            icon: 'file-text',
            items: [
                {
                    id: 'report-layouts',
                    label: 'Layout cetak',
                    href: '/sysadmin/reporting/report-layouts',
                    permission: 'core.report-layout.read',
                },
                {
                    id: 'letterheads',
                    label: 'Kop surat',
                    href: '/sysadmin/reporting/letterheads',
                    permission: 'core.report-layout.read',
                },
            ],
        },
        {
            id: 'data-sharing',
            label: 'Data sharing',
            icon: 'share-2',
            items: [
                {
                    id: 'data-sharing',
                    label: 'Data sharing',
                    href: '/sysadmin/data-sharing',
                    permission: 'core.data-sharing.read',
                },
            ],
        },
        {
            id: 'pricing',
            label: 'Harga',
            icon: 'tag',
            items: [
                {
                    id: 'price-groups',
                    label: 'Kelompok harga',
                    href: '/sysadmin/pricing/price-groups',
                    permission: 'core.price-group.read',
                },
                {
                    id: 'charge-components',
                    label: 'Komponen biaya',
                    href: '/sysadmin/pricing/charge-components',
                    permission: 'core.charge-component.read',
                },
            ],
        },
        {
            id: 'currency',
            label: 'Mata uang',
            icon: 'wallet',
            items: [
                {
                    id: 'currencies',
                    label: 'Mata uang',
                    href: '/sysadmin/currency/currencies',
                    permission: 'core.reference-data.read',
                },
                {
                    id: 'exchange-rates',
                    label: 'Kurs',
                    href: '/sysadmin/currency/exchange-rates',
                    permission: 'core.reference-data.read',
                },
            ],
        },
        {
            id: 'bank',
            label: 'Bank',
            icon: 'landmark',
            items: [
                {
                    id: 'bank-accounts',
                    label: 'Rekening bank',
                    href: '/sysadmin/bank/bank-accounts',
                    permission: 'core.bank-account.read',
                },
            ],
        },
        {
            id: 'calendar',
            label: 'Kalender',
            icon: 'calendar',
            items: [
                {
                    id: 'calendars',
                    label: 'Kalender',
                    href: '/sysadmin/calendar/calendars',
                    permission: 'core.calendar.read',
                },
                {
                    id: 'working-time-templates',
                    label: 'Template jam kerja',
                    href: '/sysadmin/calendar/working-time-templates',
                    permission: 'core.calendar.read',
                },
            ],
        },
    ],
};

// Aplikasi Kasir: layar kasir Core (src/foundation/billing/), terpisah dari Sys Admin karena dipakai role kasir
// sehari-hari, bukan admin. Keputusan pemilik produk, 11 November 2026: mesin kasir di Core, layarnya aplikasi sendiri
// di katalog. URL-nya berawalan `/billing/`.
export const billingArea: NavigationAreaEntry = {
    id: 'billing',
    label: 'Kasir',
    icon: 'wallet',
    groups: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'layout-dashboard',
            items: [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: '/billing/dashboard',
                },
            ],
        },
        {
            id: 'payment',
            label: 'Pembayaran',
            icon: 'receipt',
            items: [
                {
                    id: 'payments',
                    label: 'Pembayaran',
                    href: '/billing/payments',
                    permission: 'core.payment.read',
                },
                {
                    id: 'receivable-payments',
                    label: 'Pembayaran Hutang',
                    href: '/billing/receivable-payments',
                    permission: 'core.payment.read',
                },
            ],
        },
        {
            id: 'clerk',
            label: 'Clerk',
            icon: 'wallet',
            items: [
                {
                    id: 'clerk',
                    label: 'Clerk Start / End',
                    href: '/billing/clerk',
                    permission: 'core.clerk.read',
                },
                {
                    id: 'clerks',
                    label: 'Daftar Clerk',
                    href: '/billing/clerks',
                    permission: 'core.clerk.read',
                },
            ],
        },
        {
            id: 'setup',
            label: 'Setup',
            icon: 'settings',
            items: [
                {
                    id: 'payment-methods',
                    label: 'Jenis bayar',
                    href: '/billing/payment-methods',
                    permission: 'core.payment-method.read',
                },
                {
                    id: 'merchants',
                    label: 'Merchan',
                    href: '/billing/merchants',
                    permission: 'core.merchant.read',
                },
                {
                    id: 'discounts',
                    label: 'Diskon',
                    href: '/billing/discounts',
                    permission: 'core.discount.read',
                },
                {
                    id: 'billing-setup',
                    label: 'Setelan kasir',
                    href: '/billing/setup',
                    permission: 'core.billing-setup.read',
                },
            ],
        },
    ],
};

export const satusehatArea: NavigationAreaEntry = {
    id: 'satusehat',
    label: 'SATUSEHAT',
    icon: 'shield-plus',
    groups: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'layout-dashboard',
            items: [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: '/satusehat/dashboard',
                },
            ],
        },
        {
            id: 'encounters',
            label: 'Pengiriman',
            icon: 'clipboard-list',
            items: [
                {
                    id: 'encounters',
                    label: 'Pengiriman Encounter',
                    href: '/satusehat/encounters',
                    permission: 'core.satusehat.read',
                },
            ],
        },
        {
            id: 'settings',
            label: 'Pengaturan',
            icon: 'settings',
            items: [
                {
                    id: 'settings',
                    label: 'Pengaturan koneksi',
                    href: '/satusehat/settings',
                    permission: 'core.satusehat.update',
                },
            ],
        },
    ],
};

export const inventoryArea: NavigationAreaEntry = {
    id: 'inventory',
    label: 'Inventory',
    icon: 'package',
    groups: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'layout-dashboard',
            items: [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: '/inventory/dashboard',
                },
            ],
        },
        {
            id: 'item',
            label: 'Barang',
            icon: 'package',
            items: [
                {
                    id: 'items',
                    label: 'Barang',
                    href: '/inventory/items',
                    permission: 'core.inventory-item.read',
                },
                {
                    id: 'item-units',
                    label: 'Satuan barang',
                    href: '/inventory/item-units',
                    permission: 'core.inventory-item.read',
                },
            ],
        },
        {
            id: 'transaction',
            label: 'Transaksi',
            icon: 'clipboard-list',
            items: [
                {
                    id: 'transfer-orders',
                    label: 'Amprah',
                    href: '/inventory/transfer-orders',
                    permission: 'core.inventory-transfer.read',
                },
                {
                    id: 'transfer-shipments',
                    label: 'Mutasi',
                    href: '/inventory/transfer-shipments',
                    permission: 'core.inventory-transfer.read',
                },
                {
                    id: 'transfer-receipts',
                    label: 'Penerimaan mutasi',
                    href: '/inventory/transfer-receipts',
                    permission: 'core.inventory-transfer.read',
                },
                {
                    id: 'adjustments',
                    label: 'Penyesuaian stok',
                    href: '/inventory/adjustments',
                    permission: 'core.inventory-adjustment.read',
                },
                {
                    id: 'stock-counts',
                    label: 'Opname stok',
                    href: '/inventory/stock-counts',
                    permission: 'core.inventory-count.read',
                },
            ],
        },
        {
            id: 'stock',
            label: 'Stok',
            icon: 'file-text',
            items: [
                {
                    id: 'item-ledger-entries',
                    label: 'Kartu stok',
                    href: '/inventory/item-ledger-entries',
                    permission: 'core.inventory-stock.read',
                },
                {
                    id: 'stock-by-location',
                    label: 'Stok per lokasi',
                    href: '/inventory/stock-by-location',
                    permission: 'core.inventory-report.read',
                },
            ],
        },
        {
            id: 'setup',
            label: 'Setup',
            icon: 'settings',
            items: [
                {
                    id: 'setup',
                    label: 'Setelan persediaan',
                    href: '/inventory/setup',
                    section: 'Umum',
                    permission: 'core.inventory-setup.read',
                },
                {
                    id: 'inventory-periods',
                    label: 'Periode persediaan',
                    href: '/inventory/periods',
                    section: 'Umum',
                    permission: 'core.inventory-period.read',
                },
                {
                    id: 'locations',
                    label: 'Lokasi',
                    href: '/inventory/locations',
                    section: 'Lokasi',
                    permission: 'core.inventory-location.read',
                },
                {
                    id: 'warehouse-employees',
                    label: 'Petugas lokasi',
                    href: '/inventory/warehouse-employees',
                    section: 'Lokasi',
                    permission: 'core.inventory-location.read',
                },
                {
                    id: 'item-categories',
                    label: 'Kategori barang',
                    href: '/inventory/item-categories',
                    section: 'Master barang',
                    permission: 'core.inventory-category.read',
                },
                {
                    id: 'item-tracking-codes',
                    label: 'Profil pelacakan',
                    href: '/inventory/item-tracking-codes',
                    section: 'Master barang',
                    permission: 'core.inventory-tracking.read',
                },
                {
                    id: 'units-of-measure',
                    label: 'Satuan',
                    href: '/inventory/units-of-measure',
                    section: 'Master barang',
                    permission: 'core.inventory-unit.read',
                },
                {
                    id: 'reason-codes',
                    label: 'Alasan penyesuaian',
                    href: '/inventory/reason-codes',
                    section: 'Master barang',
                    permission: 'core.inventory-reason.read',
                },
                {
                    id: 'funding-sources',
                    label: 'Sumber dana',
                    href: '/inventory/funding-sources',
                    section: 'Anggaran',
                    permission: 'core.inventory-funding-source.read',
                },
                {
                    id: 'procurement-programs',
                    label: 'Program pengadaan',
                    href: '/inventory/procurement-programs',
                    section: 'Anggaran',
                    permission: 'core.inventory-procurement-program.read',
                },
            ],
        },
    ],
};

export const purchasingArea: NavigationAreaEntry = {
    id: 'purchasing',
    label: 'Pembelian',
    icon: 'truck',
    groups: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'layout-dashboard',
            items: [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: '/purchasing/dashboard',
                },
            ],
        },
        {
            id: 'order',
            label: 'Pengadaan',
            icon: 'clipboard-list',
            items: [
                {
                    id: 'requisitions',
                    label: 'Permintaan pembelian',
                    href: '/purchasing/requisitions',
                    permission: 'core.purchase-requisition.read',
                },
                {
                    id: 'orders',
                    label: 'Purchase order',
                    href: '/purchasing/orders',
                    permission: 'core.purchase-order.read',
                },
                {
                    id: 'receipts',
                    label: 'Penerimaan barang',
                    href: '/purchasing/receipts',
                    permission: 'core.purchase-receipt.read',
                },
            ],
        },
        {
            id: 'payable',
            label: 'Faktur & Utang',
            icon: 'receipt',
            items: [
                {
                    id: 'invoices',
                    label: 'Faktur pembelian',
                    href: '/purchasing/invoices',
                    permission: 'core.purchase-invoice.read',
                },
                {
                    id: 'credit-memos',
                    label: 'Nota kredit pembelian',
                    href: '/purchasing/credit-memos',
                    permission: 'core.purchase-credit-memo.read',
                },
                {
                    id: 'vendor-ledger',
                    label: 'Utang vendor',
                    href: '/purchasing/vendor-ledger',
                    permission: 'core.purchase-invoice.read',
                },
                {
                    id: 'vendor-payments',
                    label: 'Pembayaran ke vendor',
                    href: '/purchasing/vendor-payments',
                    permission: 'core.vendor-payment.read',
                },
            ],
        },
        {
            id: 'setup',
            label: 'Setup',
            icon: 'settings',
            items: [
                {
                    id: 'vendors',
                    label: 'Vendor',
                    href: '/sysadmin/address-book/vendors',
                    section: 'Vendor',
                    permission: 'core.vendor.read',
                },
                {
                    id: 'payment-terms',
                    label: 'Termin pembayaran',
                    href: '/purchasing/payment-terms',
                    section: 'Vendor',
                    permission: 'core.payment-terms.read',
                },
                {
                    id: 'items',
                    label: 'Barang',
                    href: '/inventory/items',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-item.read',
                },
                {
                    id: 'item-units',
                    label: 'Satuan barang',
                    href: '/inventory/item-units',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-item.read',
                },
                {
                    id: 'locations',
                    label: 'Lokasi',
                    href: '/inventory/locations',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-location.read',
                },
                {
                    id: 'units-of-measure',
                    label: 'Satuan',
                    href: '/inventory/units-of-measure',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-unit.read',
                },
                {
                    id: 'funding-sources',
                    label: 'Sumber dana',
                    href: '/inventory/funding-sources',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-funding-source.read',
                },
                {
                    id: 'procurement-programs',
                    label: 'Program pengadaan',
                    href: '/inventory/procurement-programs',
                    section: 'Master barang & lokasi',
                    permission: 'core.inventory-procurement-program.read',
                },
            ],
        },
    ],
};

export const sharedMasterPaths: ReadonlySet<string> = new Set([
    '/sysadmin/address-book/vendors',
    '/purchasing/payment-terms',
    '/inventory/items',
    '/inventory/item-units',
    '/inventory/locations',
    '/inventory/units-of-measure',
    '/inventory/funding-sources',
    '/inventory/procurement-programs',
]);

export const entitledCoreApps: readonly EntitledCoreAppDefinition[] = [
    {
        id: 'inventory',
        name: 'Inventory',
        description:
            'Pengelolaan barang, stok per lokasi, mutasi, penyesuaian, dan opname stok.',
        area: inventoryArea,
    },
    {
        id: 'purchasing',
        name: 'Pembelian',
        description:
            'Permintaan pembelian, purchase order, penerimaan barang, faktur, nota kredit, dan pembayaran ke vendor.',
        area: purchasingArea,
    },
];
// Aplikasi milik Core di katalog, berurutan seperti di rail.
export const coreAreas: NavigationAreaEntry[] = [
    sysAdminArea,
    billingArea,
    satusehatArea,
];

export type NavigationItem = {
    id: string;
    label: string;
    href: string;
    section: string | null;
    keywords?: string[];
};
export type NavigationGroup = {
    id: string;
    label: string;
    icon: string | null;
    items: NavigationItem[];
};
export type NavigationArea = Omit<NavigationItem, 'section' | 'keywords'> & {
    icon: string | null;
    groups: NavigationGroup[];
};

// Tautan area menuju halaman pertama yang tersisa, yaitu dashboard area, supaya tidak pernah menunjuk halaman yang
// tersaring. Tautan itu juga halaman awal pengguna bila area ini yang dipilih (src/platform/shell/home.ts).
export function visibleNavigation(
    areas: NavigationAreaEntry[],
    permissions: Set<string>,
): NavigationArea[] {
    return areas.flatMap((area) => {
        const opensAPage = area.groups.some((group) =>
            group.items.some(
                (item) =>
                    item.permission !== undefined &&
                    permissions.has(item.permission),
            ),
        );
        if (!opensAPage) return [];
        const groups = area.groups.flatMap((group) => {
            const items = group.items
                .filter(
                    (item) =>
                        item.permission === undefined ||
                        permissions.has(item.permission),
                )
                .map(({ id, label, href, section, keywords }) => ({
                    id,
                    label,
                    href,
                    section: section ?? null,
                    ...(keywords?.length ? { keywords } : {}),
                }));
            const sectionOrder = [
                ...new Set(items.map((item) => item.section)),
            ];
            items.sort(
                (a, b) =>
                    sectionOrder.indexOf(a.section) -
                    sectionOrder.indexOf(b.section),
            );
            return items.length
                ? [
                      {
                          id: group.id,
                          label: group.label,
                          icon: group.icon ?? null,
                          items,
                      },
                  ]
                : [];
        });
        const first = groups[0]?.items[0];
        return first
            ? [
                  {
                      id: area.id,
                      label: area.label,
                      icon: area.icon,
                      href: first.href,
                      groups,
                  },
              ]
            : [];
    });
}
