import {
    createExcelExport,
    type McpTool,
} from '../../../platform/mcp/index.ts';
import { z } from 'zod';

const salesByTypeRowSchema = z.object({
    tipe_pasien_nama: z.string().nullable(),
    jumlah_transaksi: z.coerce.number(),
    total_penjualan: z.coerce.number(),
});

const topPatientRowSchema = z.object({
    pasien_id: z.string(),
    pasien_nrm: z.string().nullable(),
    pasien_nama: z.string().nullable(),
    tipe_pasien_nama: z.string().nullable(),
    jumlah_transaksi: z.coerce.number(),
    total_idr: z.coerce.number(),
});

const dailySalesRowSchema = z.object({
    tanggal: z.string(),
    jumlah_transaksi: z.coerce.number(),
    total_idr: z.coerce.number(),
});

const patientPaymentRowSchema = z.object({
    kasir_id: z.string(),
    no_bukti: z.string(),
    tanggal: z.string(),
    no_reg: z.string().nullable(),
    pasien_nama: z.string().nullable(),
    tipe_pasien_nama: z.string().nullable(),
    section_nama: z.string().nullable(),
    nilai_idr: z.coerce.number(),
    metode_bayar: z.string().nullable(),
    status: z.string(),
});

const patientPaymentDetailRowSchema = z.object({
    kasir_id: z.string().nullable(),
    group_biaya: z.string(),
    kelompok_jasa_nama: z.string().nullable(),
    jenis_biaya_nama: z.string(),
    qty: z.coerce.number(),
    nilai: z.coerce.number(),
    dokter_nama: z.string().nullable(),
});

export const billingMcpTools: McpTool[] = [
    {
        name: 'report_sales_summary',
        description:
            'Laporan ringkasan penjualan kasir (status diposting) dikelompokkan per tipe pasien SEKALIGUS peringkat pasien dengan total belanja (spend) tertinggi (`top_pasien`). SELALU gunakan tool ini untuk pertanyaan omzet, total penjualan, atau "siapa yang paling banyak spend/bayar" — JANGAN memanggil `billing_patient_payments` satu per satu untuk banyak pasien.',
        inputSchema: {
            type: 'object',
            properties: {
                period: {
                    type: 'string',
                    enum: ['today', 'this_month', 'this_year', 'all_time'],
                    description:
                        'Periode cepat jika tanggal spesifik tidak disebutkan (bawaan: this_month).',
                },
                date_from: {
                    type: 'string',
                    description:
                        'Opsional: tanggal mulai YYYY-MM-DD (menggantikan period)',
                },
                date_to: {
                    type: 'string',
                    description:
                        'Opsional: tanggal akhir YYYY-MM-DD (default sama dengan date_from)',
                },
                tipe_pasien: {
                    type: 'string',
                    description:
                        'Opsional: filter nama tipe pasien (mis. Umum, BPJS, WNA)',
                },
                limit: {
                    type: 'integer',
                    description:
                        'Jumlah maksimal top pasien (default 10, maks 50)',
                },
                include_transactions: {
                    type: 'boolean',
                    description:
                        'Opsional: true untuk menyertakan daftar detail transaksi (tanggal, no_bukti, no_reg, pasien_nama, tipe_pasien, poli, metode_bayar, nilai_idr) sekaligus dalam 1 panggilan (maks 100 baris).',
                },
                export_excel: {
                    type: 'boolean',
                    description:
                        'Opsional: true untuk langsung membuat file Excel (.xlsx) dari database (berisi daftar transaksi atau rekap tipe pasien) dan mengembalikan `markdown_link` tanpa perlu menyalin baris satu per satu.',
                },
            },
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['core.payment.read'],
        async execute({ db, tenantId }, args) {
            const todayStr = new Date().toISOString().slice(0, 10);
            const period = String(
                args.period ?? (args.date_from ? 'custom' : 'this_month'),
            );
            let dateFrom: string;
            let dateTo: string;
            if (args.date_from) {
                dateFrom = String(args.date_from);
                dateTo = String(args.date_to ?? dateFrom);
            } else if (period === 'today') {
                dateFrom = todayStr;
                dateTo = todayStr;
            } else if (period === 'this_year') {
                dateFrom = `${todayStr.slice(0, 4)}-01-01`;
                dateTo = todayStr;
            } else if (period === 'all_time') {
                dateFrom = '2000-01-01';
                dateTo = todayStr;
            } else {
                dateFrom = `${todayStr.slice(0, 7)}-01`;
                dateTo = todayStr;
            }
            const tipeFilter = args.tipe_pasien
                ? String(args.tipe_pasien).trim()
                : null;
            const limit = Math.min(
                50,
                Math.max(1, Number(args.limit ?? 10) || 10),
            );

            const byType = tipeFilter
                ? await db.rows(
                      salesByTypeRowSchema,
                      `SELECT tipe_pasien_nama, COUNT(*)::int AS jumlah_transaksi, SUM(nilai)::numeric AS total_penjualan
                       FROM v_ai_penjualan_kasir
                       WHERE tenant_id = $1::uuid
                         AND status = 'diposting'
                         AND tanggal >= $2::date
                         AND tanggal <= $3::date
                         AND LOWER(COALESCE(tipe_pasien_nama, '')) = LOWER($4)
                       GROUP BY tipe_pasien_nama
                       ORDER BY total_penjualan DESC`,
                      [tenantId, dateFrom, dateTo, tipeFilter],
                  )
                : await db.rows(
                      salesByTypeRowSchema,
                      `SELECT tipe_pasien_nama, COUNT(*)::int AS jumlah_transaksi, SUM(nilai)::numeric AS total_penjualan
                       FROM v_ai_penjualan_kasir
                       WHERE tenant_id = $1::uuid
                         AND status = 'diposting'
                         AND tanggal >= $2::date
                         AND tanggal <= $3::date
                       GROUP BY tipe_pasien_nama
                       ORDER BY total_penjualan DESC`,
                      [tenantId, dateFrom, dateTo],
                  );

            const topPatients = await db.rows(
                topPatientRowSchema,
                `SELECT pasien_id::text AS pasien_id, pasien_nrm, pasien_nama, tipe_pasien_nama,
                        COUNT(*)::int AS jumlah_transaksi, SUM(nilai)::numeric AS total_idr
                 FROM v_ai_penjualan_kasir
                 WHERE tenant_id = $1::uuid
                   AND status = 'diposting'
                   AND tanggal >= $2::date
                   AND tanggal <= $3::date
                   AND pasien_id IS NOT NULL
                 GROUP BY pasien_id, pasien_nrm, pasien_nama, tipe_pasien_nama
                 ORDER BY total_idr DESC
                 LIMIT $4`,
                [tenantId, dateFrom, dateTo, limit],
            );

            const grandTotal = byType.reduce(
                (acc, r) => acc + r.total_penjualan,
                0,
            );
            const grandCount = byType.reduce(
                (acc, r) => acc + r.jumlah_transaksi,
                0,
            );

            const wantExcel = Boolean(args.export_excel);
            const includeTransactions =
                Boolean(args.include_transactions) || wantExcel;
            const dailyBreakdown = await db.rows(
                dailySalesRowSchema,
                `SELECT tanggal::text AS tanggal, COUNT(*)::int AS jumlah_transaksi, SUM(nilai)::numeric AS total_idr
                 FROM v_ai_penjualan_kasir
                 WHERE tenant_id = $1::uuid
                   AND status = 'diposting'
                   AND tanggal >= $2::date
                   AND tanggal <= $3::date
                 GROUP BY tanggal
                 ORDER BY tanggal DESC
                 LIMIT 60`,
                [tenantId, dateFrom, dateTo],
            );
            const transactions = includeTransactions
                ? await db.rows(
                      patientPaymentRowSchema,
                      `SELECT kasir_id::text AS kasir_id, no_bukti, tanggal::text AS tanggal,
                              no_reg, pasien_nama, tipe_pasien_nama,
                              section_nama, nilai::numeric AS nilai_idr,
                              metode_bayar, status
                       FROM v_ai_penjualan_kasir
                       WHERE tenant_id = $1::uuid
                         AND status = 'diposting'
                         AND tanggal >= $2::date
                         AND tanggal <= $3::date
                       ORDER BY tanggal DESC, no_bukti DESC
                       LIMIT 100`,
                      [tenantId, dateFrom, dateTo],
                  )
                : undefined;

            const excel =
                wantExcel && transactions && transactions.length > 0
                    ? createExcelExport(
                          `penjualan-${dateFrom}-sd-${dateTo}.xlsx`,
                          'Penjualan Kasir',
                          [
                              'Tanggal',
                              'No. Bukti',
                              'No. Reg',
                              'Pasien',
                              'Tipe',
                              'Poli',
                              'Metode Bayar',
                              'Nilai (IDR)',
                              'Status',
                          ],
                          transactions.map((t) => [
                              t.tanggal,
                              t.no_bukti,
                              t.no_reg ?? '',
                              t.pasien_nama ?? '',
                              t.tipe_pasien_nama ?? '',
                              t.section_nama ?? '',
                              t.metode_bayar ?? '',
                              t.nilai_idr,
                              t.status,
                          ]),
                          tenantId,
                      )
                    : null;

            return {
                period,
                date_from: dateFrom,
                date_to: dateTo,
                total_transaksi: grandCount,
                grand_total_idr: grandTotal,
                breakdown_per_tipe_pasien: byType.map((r) => ({
                    tipe_pasien: r.tipe_pasien_nama,
                    jumlah_transaksi: r.jumlah_transaksi,
                    total_idr: r.total_penjualan,
                })),
                breakdown_harian: dailyBreakdown,
                top_pasien: topPatients.map((p) => ({
                    pasien_id: p.pasien_id,
                    nrm: p.pasien_nrm,
                    nama: p.pasien_nama,
                    tipe_pasien: p.tipe_pasien_nama,
                    jumlah_transaksi: p.jumlah_transaksi,
                    total_idr: p.total_idr,
                })),
                ...(transactions ? { transactions } : {}),
                ...(excel ? { excel } : {}),
            };
        },
    },
    {
        name: 'billing_patient_payments',
        description:
            'Lihat daftar transaksi pembayaran kasir milik satu pasien berdasarkan pasien_id.',
        inputSchema: {
            type: 'object',
            properties: {
                pasien_id: {
                    type: 'string',
                    description:
                        'UUID pasien dari hasil healthcare_patient_search',
                },
            },
            required: ['pasien_id'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['core.payment.read'],
        async execute({ db, tenantId }, args) {
            const pasienId = String(args.pasien_id ?? '').trim();
            const rows = await db.rows(
                patientPaymentRowSchema,
                `SELECT k.id::text AS kasir_id, k.no_bukti, k.tanggal::text AS tanggal, tk.sumber_nomor AS no_reg, tk.pasien_nama,
                        tk.tipe_pasien_nama, tk.section_nama, k.nilai::numeric AS nilai_idr,
                        jb.nama AS metode_bayar, k.status
                 FROM kasir k
                 JOIN tagihan_kasir tk
                   ON tk.tenant_id = k.tenant_id
                  AND tk.sumber_dokumen_id = k.sumber_dokumen_id
                 LEFT JOIN kasir_detail kd
                   ON kd.tenant_id = k.tenant_id
                  AND kd.kasir_id = k.id
                 LEFT JOIN jenis_bayar jb
                   ON jb.tenant_id = kd.tenant_id
                  AND jb.id = kd.jenis_bayar_id
                 WHERE k.tenant_id = $1::uuid
                   AND tk.pasien_id = $2::uuid
                 ORDER BY k.tanggal DESC, k.no_bukti DESC`,
                [tenantId, pasienId],
            );
            const details = await db.rows(
                patientPaymentDetailRowSchema,
                `SELECT tkd.kasir_id::text AS kasir_id, tkd.group_biaya, tkd.kelompok_jasa_nama,
                        tkd.jenis_biaya_nama, tkd.qty::numeric AS qty, tkd.nilai::numeric AS nilai,
                        tkd.dokter_nama
                 FROM tagihan_kasir_detail tkd
                 JOIN tagihan_kasir tk
                   ON tk.tenant_id = tkd.tenant_id
                  AND tk.sumber_dokumen_id = tkd.tagihan_sumber_dokumen_id
                 WHERE tkd.tenant_id = $1::uuid
                   AND tk.pasien_id = $2::uuid
                   AND tkd.deleted_at IS NULL
                 ORDER BY tkd.tanggal DESC, tkd.group_biaya ASC`,
                [tenantId, pasienId],
            );
            const detailsByKasir = new Map<
                string,
                z.output<typeof patientPaymentDetailRowSchema>[]
            >();
            for (const d of details) {
                if (!d.kasir_id) continue;
                const list = detailsByKasir.get(d.kasir_id) ?? [];
                list.push(d);
                detailsByKasir.set(d.kasir_id, list);
            }
            const totalIdr = rows.reduce((acc, r) => acc + r.nilai_idr, 0);
            return {
                count: rows.length,
                total_idr: totalIdr,
                payments: rows.map((r) => ({
                    ...r,
                    items: detailsByKasir.get(r.kasir_id) ?? [],
                })),
            };
        },
    },
];
