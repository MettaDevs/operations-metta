import { createExcelExport, type McpTool } from '@core/platform/mcp/index.ts';
import { z } from 'zod';
import {
    clinicalDomainSnomedItemSchema,
    complaintSnomedItemSchema,
} from '../clinical/snomed/snomed.schema.ts';
import {
    searchSnomedBodyStructures,
    searchSnomedFindings,
    searchSnomedProcedures,
    searchSnomedSubstances,
} from '../clinical/snomed/snomed.service.ts';

const patientSearchRowSchema = z.object({
    pasien_id: z.string(),
    nrm: z.string(),
    nama_lengkap: z.string(),
    tanggal_lahir: z.string().nullable(),
});

const clinicalSummaryRowSchema = z.object({
    no_reg: z.string(),
    tanggal_periksa: z.string(),
    nrm: z.string(),
    pasien_nama: z.string(),
    keluhan_utama: z.string().nullable(),
    keluhan_tambahan: z.string().nullable(),
});

const icd10SearchRowSchema = z.object({
    kode: z.string(),
    kode_bpjs: z.string().nullable(),
    nama: z.string(),
    grup_icd: z.string().nullable(),
    non_spesialis: z.boolean(),
    skdr: z.boolean(),
    score: z.coerce.number(),
});

const sdkiSearchRowSchema = z.object({
    kode: z.string(),
    nama: z.string(),
    kriteria_evaluasi: z.string(),
    rencana_intervensi: z.string(),
    implementasi: z.string(),
    score: z.coerce.number(),
});

const EDUKASI_ITEM_RE =
    /^(?:anjurkan|ajarkan|jelaskan|informasikan|hindari|menganjurkan|mengajarkan|menjelaskan|menginformasikan|menghindari)\b/i;

function splitSdkiItems(raw: string): string[] {
    return raw
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
}

const SDKI_SYNONYM_MAP: Array<[RegExp, string[]]> = [
    [/\b(demam|panas|menggigil|febris)\b/i, ['hipertermia', 'termoregulasi']],
    [
        /\b(batuk|dahak|pilek|ispa|sesak|mengi|asma|tenggorokan)\b/i,
        ['bersihan jalan nafas', 'pola napas'],
    ],
    [
        /\b(nyeri|sakit|perih|berdenyut|ngilu|kaku|pegal|myalgia|cephalgia|migrain|otitis|abses|gastritis)\b/i,
        ['nyeri akut'],
    ],
    [/\b(mual|muntah|kembung|nafsu makan)\b/i, ['nausea', 'defisit nutrisi']],
    [/\b(diare|bab cair|mencret)\b/i, ['diare', 'hipovolemia', 'cairan']],
    [/\b(sembelit|tidak bisa bab|susah bab|konstipasi)\b/i, ['konstipasi']],
    [
        /\b(luka|robek|sayat|lecet|abses|bengkak|berdarah|ulkus|infeksi)\b/i,
        ['risiko infeksi', 'integritas kulit'],
    ],
    [
        /\b(gatal|ruam|alergi|dermatitis|urtikaria|kulit)\b/i,
        ['integritas kulit', 'risiko alergi', 'gangguan rasa nyaman'],
    ],
    [
        /\b(bak|berkemih|anyang|kencing|isk|urin)\b/i,
        ['eliminasi urin', 'nyeri akut'],
    ],
    [
        /\b(pusing|hipertensi|darah tinggi|tengkuk|anemia|pucat|lemas)\b/i,
        ['perfusi perifer', 'nyeri akut', 'keletihan'],
    ],
    [
        /\b(gula darah|diabetes|dm|kesemutan)\b/i,
        ['glukosa darah', 'perfusi perifer', 'defisit pengetahuan'],
    ],
    [/\b(sulit tidur|insomnia|terbangun)\b/i, ['pola tidur']],
    [/\b(cemas|khawatir|berdebar|operasi)\b/i, ['ansietas']],
    [
        /\b(mata|merah|berair|penglihatan)\b/i,
        ['persepsi sensori', 'risiko infeksi', 'gangguan rasa nyaman'],
    ],
    [
        /\b(gigi|gusi|karang|mulut|karies)\b/i,
        ['nyeri akut', 'gangguan rasa nyaman', 'risiko infeksi'],
    ],
];

function expandSdkiTerms(rawTerms: string[]): string[] {
    const combined = rawTerms.join(' ');
    const out = new Set<string>(rawTerms);
    for (const [re, syns] of SDKI_SYNONYM_MAP) {
        if (re.test(combined)) {
            for (const s of syns) out.add(s);
        }
    }
    return Array.from(out).slice(0, 6);
}

function buildOrTsQuery(term: string): string {
    const tokens = term
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .slice(0, 8);
    return tokens.join(' | ');
}

const topDiagnosisRowSchema = z.object({
    kode: z.string(),
    nama: z.string(),
    jumlah_kasus: z.coerce.number(),
    daftar_pasien: z.string().nullable(),
});

const diagnosisDetailRowSchema = z.object({
    kode: z.string(),
    nama: z.string(),
    pasien_nama: z.string(),
    nrm: z.string(),
    no_reg: z.string(),
    tanggal: z.string(),
});

const servicePatientRowSchema = z.object({
    no_reg: z.string(),
    tanggal: z.string(),
    nrm: z.string(),
    pasien_nama: z.string(),
    jenis_kelamin: z.string().nullable(),
    umur_tahun: z.coerce.number().nullable(),
    poli: z.string().nullable(),
    dokter: z.string().nullable(),
    tipe_pasien: z.string().nullable(),
    jenis_kunjungan: z.string(),
    status_periksa: z.string(),
    keluhan_utama: z.string().nullable(),
    diagnosa_icd10: z.string().nullable(),
    tindakan: z.string().nullable(),
    obat_resep: z.string().nullable(),
});

export const healthcareMcpTools: McpTool[] = [
    {
        name: 'healthcare_patient_search',
        description:
            'Cari pasien berdasarkan nama (bisa sebagian nama) atau NRM. Jika hasil lebih dari 1 pasien yang cocok, gunakan tool `ask_user_decision` agar pengguna memilih pasien yang dimaksud.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'Nama pasien (lengkap atau sebagian) atau NRM',
                },
            },
            required: ['query'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: [
            'healthcare.examination.read',
            'healthcare.patient.read',
        ],
        async execute({ db, tenantId }, args) {
            const raw = String(args.query ?? '')
                .trim()
                .toLowerCase();
            if (!raw) return { count: 0, ambiguous: false, patients: [] };
            const escaped = raw
                .replaceAll('\\', '\\\\')
                .replaceAll('%', '\\%')
                .replaceAll('_', '\\_');
            const q = `%${escaped}%`;
            const rows = await db.rows(
                patientSearchRowSchema,
                `SELECT DISTINCT sp.id::text AS pasien_id, sp.nrm, p.name AS nama_lengkap, p.birth_date::text AS tanggal_lahir
                 FROM sim_m_pasien sp
                 JOIN parties p ON p.tenant_id = sp.tenant_id AND p.id = sp.party_id
                 LEFT JOIN sim_tr_registrasi r ON r.tenant_id = sp.tenant_id AND r.pasien_id = sp.id
                 WHERE sp.tenant_id = $1::uuid
                   AND sp.deleted_at IS NULL
                   AND (
                     LOWER(p.name) LIKE $2 ESCAPE '\\'
                     OR LOWER(sp.nrm) LIKE $2 ESCAPE '\\'
                     OR LOWER(COALESCE(r.no_reg, '')) LIKE $2 ESCAPE '\\'
                   )
                 ORDER BY p.name ASC
                 LIMIT 10`,
                [tenantId, q],
            );
            return {
                count: rows.length,
                ambiguous: rows.length > 1,
                patients: rows,
            };
        },
    },
    {
        name: 'healthcare_patient_clinical_summary',
        description:
            'Lihat riwayat pemeriksaan klinis pasien (keluhan utama, keluhan tambahan, nomor registrasi, tanggal periksa) berdasarkan pasien_id.',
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
        anyPermissions: [
            'healthcare.examination.read',
            'healthcare.patient.read',
        ],
        async execute({ db, tenantId }, args) {
            const pasienId = String(args.pasien_id ?? '').trim();
            const rows = await db.rows(
                clinicalSummaryRowSchema,
                `SELECT r.no_reg, r.tanggal::text AS tanggal_periksa, sp.nrm, p.name AS pasien_nama,
                        pr.keluhan_utama, pr.keluhan_tambahan
                 FROM sim_tr_pemeriksaan pr
                 JOIN sim_tr_registrasi r ON r.tenant_id = pr.tenant_id AND r.id = pr.registrasi_id
                 JOIN sim_m_pasien sp ON sp.tenant_id = pr.tenant_id AND sp.id = pr.pasien_id
                 JOIN parties p ON p.tenant_id = sp.tenant_id AND p.id = sp.party_id
                 WHERE pr.tenant_id = $1::uuid
                   AND pr.pasien_id = $2::uuid
                 ORDER BY r.tanggal DESC
                 LIMIT 10`,
                [tenantId, pasienId],
            );
            return {
                count: rows.length,
                examinations: rows,
            };
        },
    },
    {
        name: 'healthcare_icd10_search',
        description:
            'Cari kode ICD-10 dari katalog global 41.136 diagnosa. Mendukung pencarian gejala (`english_terms`), rentang kode (`code_from` & `code_to`, mis. Z00 sampai Z99), dan ekspor langsung ke Excel (`export_excel: true`) langsung dari database tanpa lewat context LLM.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description:
                        'Kode ICD-10 (mis. J20, A01.0) atau kata kunci diagnosa',
                },
                english_terms: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Opsional (sangat disarankan untuk gejala Bahasa Indonesia): 1-4 istilah medis bahasa Inggris ICD-10 yang sesuai dengan keluhan klinis.',
                },
                code_from: {
                    type: 'string',
                    description:
                        'Opsional: batas awal kode ICD-10 (mis. "Z00" atau "J00")',
                },
                code_to: {
                    type: 'string',
                    description:
                        'Opsional: batas akhir kode ICD-10 (mis. "Z99" atau "J22")',
                },
                non_spesialis_only: {
                    type: 'boolean',
                    description:
                        'Opsional: true untuk menyaring hanya diagnosa FKTP non-spesialis BPJS.',
                },
                export_excel: {
                    type: 'boolean',
                    description:
                        'Opsional: true untuk langsung membuat file Excel (.xlsx) di database (maks 2.000 baris) dan mengembalikan `markdown_link` tanpa perlu memanggil `delegate_task` atau menyalin ratusan baris.',
                },
                limit: {
                    type: 'integer',
                    description:
                        'Jumlah maksimal hasil yang ditampilkan di chat (default 8, maks 20)',
                },
            },
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute(ctx, args) {
            const { referenceDb } = ctx;
            const rawQuery = String(args.query ?? '').trim();
            const codeFrom = args.code_from
                ? String(args.code_from).trim().toUpperCase()
                : null;
            const codeTo = args.code_to
                ? String(args.code_to).trim().toUpperCase()
                : null;
            const nonSpesialisOnly = Boolean(args.non_spesialis_only);
            const wantExcel = Boolean(args.export_excel);
            const limit = Math.min(
                20,
                Math.max(1, Number(args.limit ?? 8) || 8),
            );

            // Range mode (e.g. Z00..Z99): 1 SQL query directly in DB, optional direct .xlsx export!
            if (codeFrom || codeTo) {
                const startCode = codeFrom ?? 'A00';
                const endCode = `${codeTo ?? 'Z99'}\uFFFF`;
                const rows = await referenceDb.rows(
                    icd10SearchRowSchema,
                    `SELECT kode, kode_bpjs, nama, grup_icd, non_spesialis, skdr, 1.0::float8 AS score
                     FROM sim_ref_icd10
                     WHERE ($1::boolean = FALSE OR non_spesialis = TRUE)
                       AND UPPER(kode) >= $2
                       AND UPPER(kode) <= $3
                     ORDER BY kode ASC
                     LIMIT 2000`,
                    [nonSpesialisOnly, startCode, endCode],
                );
                const excel =
                    wantExcel && rows.length > 0
                        ? createExcelExport(
                              `icd10-${startCode}-${codeTo ?? 'end'}.xlsx`,
                              `ICD10 ${startCode}-${codeTo ?? ''}`,
                              [
                                  'Kode',
                                  'Kode BPJS',
                                  'Nama Diagnosa',
                                  'Grup ICD',
                                  'Non Spesialis',
                                  'SKDR',
                              ],
                              rows.map((r) => [
                                  r.kode,
                                  r.kode_bpjs ?? '',
                                  r.nama,
                                  r.grup_icd ?? '',
                                  r.non_spesialis ? 'Ya' : 'Tidak',
                                  r.skdr ? 'Ya' : 'Tidak',
                              ]),
                              ctx.tenantId,
                          )
                        : null;
                return {
                    mode: 'range',
                    code_from: startCode,
                    code_to: codeTo ?? startCode,
                    non_spesialis_only: nonSpesialisOnly,
                    count: rows.length,
                    results: rows.slice(0, limit),
                    ...(excel ? { excel } : {}),
                };
            }

            const extraTerms = Array.isArray(args.english_terms)
                ? args.english_terms
                      .map((t) => String(t ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 4)
                : [];
            const terms = Array.from(
                new Set([rawQuery, ...extraTerms].filter(Boolean)),
            );
            if (terms.length === 0) {
                return { count: 0, results: [] };
            }

            const byCode = new Map<
                string,
                z.output<typeof icd10SearchRowSchema>
            >();

            const fetchLimit = wantExcel ? 500 : limit;
            for (const term of terms) {
                const lowerTerm = term.toLowerCase();
                const prefix = `${lowerTerm}%`;
                const rows = await referenceDb.rows(
                    icd10SearchRowSchema,
                    `SELECT kode, kode_bpjs, nama, grup_icd, non_spesialis, skdr,
                            GREATEST(
                                CASE WHEN LOWER(kode) = $1 THEN 2.0
                                     WHEN LOWER(kode) LIKE $2 THEN 1.2
                                     ELSE 0.0 END,
                                similarity(LOWER(kode || ' ' || nama), $1),
                                ts_rank_cd(search_tsv, plainto_tsquery('simple', $1))
                            )::float8 AS score
                     FROM sim_ref_icd10
                     WHERE ($3::boolean = FALSE OR non_spesialis = TRUE)
                       AND (
                           LOWER(kode) LIKE $2
                           OR search_tsv @@ plainto_tsquery('simple', $1)
                           OR LOWER(kode || ' ' || nama) % $1
                       )
                     ORDER BY score DESC, kode ASC
                     LIMIT $4`,
                    [lowerTerm, prefix, nonSpesialisOnly, fetchLimit],
                );
                for (const r of rows) {
                    const existing = byCode.get(r.kode);
                    if (!existing || r.score > existing.score) {
                        byCode.set(r.kode, r);
                    }
                }
            }

            const sortedAll = Array.from(byCode.values()).sort(
                (a, b) => b.score - a.score || a.kode.localeCompare(b.kode),
            );
            const excel =
                wantExcel && sortedAll.length > 0
                    ? createExcelExport(
                          `icd10-${rawQuery || 'hasil'}.xlsx`,
                          'ICD10',
                          [
                              'Kode',
                              'Kode BPJS',
                              'Nama Diagnosa',
                              'Grup ICD',
                              'Non Spesialis',
                              'SKDR',
                          ],
                          sortedAll.map((r) => [
                              r.kode,
                              r.kode_bpjs ?? '',
                              r.nama,
                              r.grup_icd ?? '',
                              r.non_spesialis ? 'Ya' : 'Tidak',
                              r.skdr ? 'Ya' : 'Tidak',
                          ]),
                          ctx.tenantId,
                      )
                    : null;

            return {
                query: rawQuery,
                terms_searched: terms,
                non_spesialis_only: nonSpesialisOnly,
                count: sortedAll.length,
                results: sortedAll.slice(0, limit),
                ...(excel ? { excel } : {}),
            };
        },
    },
    {
        name: 'healthcare_sdki_search',
        description:
            'Cari referensi resmi SDKI, SLKI (kriteria evaluasi), dan SIKI (dipisahkan otomatis ke `tindakan_siki` untuk Tindakan Keperawatan di poli dan `edukasi_siki` untuk Edukasi pasien) dari katalog 108 diagnosis keperawatan Puskesmas (`sim_ref_sdki`). Wajib dipakai sebelum mengisi Askep/Edukasi agar kode & istilah SDKI grounded.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description:
                        'Kode SDKI (mis. D.0077, D.0130) atau kata kunci gejala/masalah keperawatan (mis. "nyeri akut", "demam hipertermia", "batuk jalan napas", "mual nutrisi", "luka infeksi").',
                },
                keywords: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Opsional: 1-3 kata kunci SDKI tambahan dalam Bahasa Indonesia yang relevan dengan keluhan/ICD-10 (mis. ["nyeri akut", "nausea", "defisit nutrisi"]).',
                },
                limit: {
                    type: 'integer',
                    description: 'Jumlah maksimal hasil (default 4, maks 8)',
                },
            },
            required: ['query'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute(ctx, args) {
            const { referenceDb } = ctx;
            const rawQuery = String(args.query ?? '').trim();
            const extra = Array.isArray(args.keywords)
                ? args.keywords
                      .map((k) => String(k ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 3)
                : [];
            const baseTerms = Array.from(
                new Set([rawQuery, ...extra].filter(Boolean)),
            );
            if (baseTerms.length === 0) return { count: 0, results: [] };
            const terms = expandSdkiTerms(baseTerms);

            const limit = Math.min(
                8,
                Math.max(1, Number(args.limit ?? 4) || 4),
            );
            const byCode = new Map<
                string,
                z.output<typeof sdkiSearchRowSchema>
            >();

            for (const term of terms) {
                const lower = term.toLowerCase();
                const prefix = `${lower}%`;
                const orTsQuery = buildOrTsQuery(term);
                if (!orTsQuery) continue;
                const rows = await referenceDb.rows(
                    sdkiSearchRowSchema,
                    `SELECT kode, nama, kriteria_evaluasi, rencana_intervensi, implementasi,
                            GREATEST(
                                CASE WHEN LOWER(kode) = $1 THEN 3.0
                                     WHEN LOWER(kode) LIKE $2 THEN 1.8
                                     ELSE 0.0 END,
                                similarity(LOWER(kode || ' ' || nama), $1) * 1.5,
                                ts_rank_cd(search_tsv, to_tsquery('simple', $3))
                            )::float8 AS score
                     FROM sim_ref_sdki
                     WHERE LOWER(kode) LIKE $2
                        OR search_tsv @@ to_tsquery('simple', $3)
                        OR LOWER(kode || ' ' || nama) % $1
                     ORDER BY score DESC, kode ASC
                     LIMIT $4`,
                    [lower, prefix, orTsQuery, limit],
                );
                for (const r of rows) {
                    const prev = byCode.get(r.kode);
                    if (!prev || r.score > prev.score) {
                        byCode.set(r.kode, r);
                    }
                }
            }

            const sorted = Array.from(byCode.values())
                .sort(
                    (a, b) => b.score - a.score || a.kode.localeCompare(b.kode),
                )
                .slice(0, limit)
                .map((r) => {
                    const rencana = splitSdkiItems(r.rencana_intervensi);
                    const tindakanSiki = rencana
                        .filter((item) => !EDUKASI_ITEM_RE.test(item))
                        .slice(0, 8);
                    const edukasiSiki = rencana
                        .filter((item) => EDUKASI_ITEM_RE.test(item))
                        .slice(0, 6);
                    return {
                        kode: r.kode,
                        nama: r.nama,
                        kriteria_evaluasi: splitSdkiItems(
                            r.kriteria_evaluasi,
                        ).slice(0, 5),
                        tindakan_siki: tindakanSiki,
                        edukasi_siki: edukasiSiki,
                    };
                });

            return {
                query: rawQuery,
                count: sorted.length,
                results: sorted,
            };
        },
    },
    {
        name: 'healthcare_diagnosis_summary',
        description:
            'Laporan agregasi diagnosa ICD-10 terbanyak dari pemeriksaan pasien (`sim_tr_pemeriksaan_diagnosa`) BESERTA detail pasien (nama, NRM, no_reg, tanggal) yang mendapat diagnosa tersebut. SELALU gunakan tool ini dalam 1 panggilan untuk pertanyaan "ICD terbanyak", "10 diagnosa teratas", atau "siapa saja pasien yang mendapat ICD tertentu" — JANGAN memakai `delegate_task` atau mencari pasien satu per satu.',
        inputSchema: {
            type: 'object',
            properties: {
                date_from: {
                    type: 'string',
                    description: 'Opsional: tanggal mulai YYYY-MM-DD',
                },
                date_to: {
                    type: 'string',
                    description: 'Opsional: tanggal akhir YYYY-MM-DD',
                },
                limit: {
                    type: 'integer',
                    description:
                        'Jumlah maksimal top ICD-10 (default 10, maks 50)',
                },
            },
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: [
            'healthcare.examination.read',
            'healthcare.patient.read',
        ],
        async execute({ db, tenantId }, args) {
            const todayStr = new Date().toISOString().slice(0, 10);
            const dateFrom = args.date_from
                ? String(args.date_from)
                : '2000-01-01';
            const dateTo = args.date_to ? String(args.date_to) : todayStr;
            const limit = Math.min(
                50,
                Math.max(1, Number(args.limit ?? 10) || 10),
            );

            const topIcd = await db.rows(
                topDiagnosisRowSchema,
                `SELECT kode, nama,
                        COUNT(*)::int AS jumlah_kasus,
                        STRING_AGG(DISTINCT pasien_nama || ' (' || nrm || ')', ', ' ORDER BY pasien_nama || ' (' || nrm || ')') AS daftar_pasien
                 FROM v_ai_diagnosa_pasien
                 WHERE tenant_id = $1::uuid
                   AND tanggal >= $2::date
                   AND tanggal <= $3::date
                 GROUP BY kode, nama
                 ORDER BY jumlah_kasus DESC, kode ASC
                 LIMIT $4`,
                [tenantId, dateFrom, dateTo, limit],
            );

            const details =
                topIcd.length === 0
                    ? []
                    : await db.rows(
                          diagnosisDetailRowSchema,
                          `SELECT kode, nama, pasien_nama, nrm, no_reg, tanggal::text AS tanggal
                           FROM v_ai_diagnosa_pasien
                           WHERE tenant_id = $1::uuid
                             AND tanggal >= $2::date
                             AND tanggal <= $3::date
                           ORDER BY tanggal DESC, kode ASC
                           LIMIT 200`,
                          [tenantId, dateFrom, dateTo],
                      );

            return {
                date_from: dateFrom,
                date_to: dateTo,
                count: topIcd.length,
                top_icd10: topIcd,
                details,
            };
        },
    },
    {
        name: 'healthcare_service_patient_report',
        description:
            'Matriks laporan pelayanan pasien (setara laporan PelayananPasien / service_patient) untuk kebutuhan nakes: menampilkan daftar kunjungan, poli, dokter, tipe pasien/BPJS, keluhan, diagnosa ICD-10, tindakan, dan obat resep BESERTA rekap per poli/tipe pasien/status. TIDAK pernah menyertakan NIK, No. KK, atau nomor HP.',
        inputSchema: {
            type: 'object',
            properties: {
                date_from: {
                    type: 'string',
                    description:
                        'Opsional: tanggal mulai YYYY-MM-DD (default awal bulan ini)',
                },
                date_to: {
                    type: 'string',
                    description:
                        'Opsional: tanggal akhir YYYY-MM-DD (default hari ini)',
                },
                section_nama: {
                    type: 'string',
                    description:
                        'Opsional: filter nama poli/ruangan (mis. Poli Umum, Poli Gigi)',
                },
                dokter_nama: {
                    type: 'string',
                    description: 'Opsional: filter nama dokter/nakes',
                },
                tipe_pasien: {
                    type: 'string',
                    description:
                        'Opsional: filter tipe pasien (mis. BPJS, Umum, WNA, Asuransi)',
                },
                kode_icd10: {
                    type: 'string',
                    description:
                        'Opsional: filter pasien yang memiliki diagnosa ICD-10 tertentu (mis. J06.9, K02)',
                },
                status_periksa: {
                    type: 'string',
                    enum: ['terdaftar', 'diperiksa', 'selesai', 'batal'],
                    description:
                        'Opsional: filter status kunjungan/pemeriksaan',
                },
                limit: {
                    type: 'integer',
                    description:
                        'Jumlah maksimal baris pasien (default 50, maks 100)',
                },
            },
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: [
            'healthcare.examination.read',
            'healthcare.patient.read',
        ],
        async execute({ db, tenantId }, args) {
            const todayStr = new Date().toISOString().slice(0, 10);
            const dateFrom = args.date_from
                ? String(args.date_from)
                : `${todayStr.slice(0, 7)}-01`;
            const dateTo = args.date_to ? String(args.date_to) : todayStr;
            const sectionFilter = args.section_nama
                ? `%${String(args.section_nama).trim().toLowerCase()}%`
                : null;
            const dokterFilter = args.dokter_nama
                ? `%${String(args.dokter_nama).trim().toLowerCase()}%`
                : null;
            const tipeFilter = args.tipe_pasien
                ? `%${String(args.tipe_pasien).trim().toLowerCase()}%`
                : null;
            const icdFilter = args.kode_icd10
                ? `${String(args.kode_icd10).trim().toLowerCase()}%`
                : null;
            const statusFilter = args.status_periksa
                ? String(args.status_periksa).trim().toLowerCase()
                : null;
            const limit = Math.min(
                100,
                Math.max(1, Number(args.limit ?? 50) || 50),
            );

            const rows = await db.rows(
                servicePatientRowSchema,
                `SELECT no_reg, tanggal::text AS tanggal, nrm, pasien_nama,
                        jenis_kelamin, umur_tahun, poli, dokter, tipe_pasien,
                        jenis_kunjungan, status_periksa, keluhan_utama,
                        diagnosa_icd10, tindakan, obat_resep
                 FROM v_ai_pelayanan_pasien
                 WHERE tenant_id = $1::uuid
                   AND tanggal >= $2::date
                   AND tanggal <= $3::date
                   AND ($4::text IS NULL OR LOWER(COALESCE(poli, '')) LIKE $4)
                   AND ($5::text IS NULL OR LOWER(COALESCE(dokter, '')) LIKE $5)
                   AND ($6::text IS NULL OR LOWER(COALESCE(tipe_pasien, '')) LIKE $6)
                   AND ($7::text IS NULL OR LOWER(status_periksa) = $7)
                   AND ($8::text IS NULL OR LOWER(COALESCE(diagnosa_icd10, '')) LIKE $8)
                 ORDER BY tanggal DESC, no_reg DESC
                 LIMIT $9`,
                [
                    tenantId,
                    dateFrom,
                    dateTo,
                    sectionFilter,
                    dokterFilter,
                    tipeFilter,
                    statusFilter,
                    icdFilter ? `%${icdFilter}` : null,
                    limit,
                ],
            );

            const byPoli = new Map<string, number>();
            const byTipe = new Map<string, number>();
            const byStatus = new Map<string, number>();
            for (const r of rows) {
                const poli = r.poli ?? 'Tanpa Poli';
                byPoli.set(poli, (byPoli.get(poli) ?? 0) + 1);
                const tipe = r.tipe_pasien ?? 'Tidak Diketahui';
                byTipe.set(tipe, (byTipe.get(tipe) ?? 0) + 1);
                byStatus.set(
                    r.status_periksa,
                    (byStatus.get(r.status_periksa) ?? 0) + 1,
                );
            }

            return {
                date_from: dateFrom,
                date_to: dateTo,
                count: rows.length,
                breakdown_per_poli: Object.fromEntries(byPoli),
                breakdown_per_tipe_pasien: Object.fromEntries(byTipe),
                breakdown_per_status: Object.fromEntries(byStatus),
                patients: rows,
            };
        },
    },
    {
        name: 'suggest_medical_record_fields',
        description:
            'Isikan saran klinis RINGKAS ke kolom form Rekam Medis yang sedang dibuka. ATURAN MUTLAK: (1) HANYA isi kolom yang diminta pengguna (mis. "askep dan edukasi" = HANYA nursing_care_description, nursing_actions, education). (2) Gunakan HANYA Keluhan utama, Keluhan tambahan, dan Diagnosa ICD-10 (bila ada) di layar aktif sebagai dasar klinis — panggil `healthcare_sdki_search` (1x) untuk mengambil kode SDKI & poin SIKI resmi, dan JANGAN memanggil pencarian pasien/resep lama bila keluhan sudah ada di layar. (3) GAYA NAKES PUSKESMAS RAWAT JALAN: padat, klinis, 1-2 kalimat pendek per kolom, TANPA nomor daftar panjang, TANPA basa-basi, TANPA menyebut nomor resep/nama obat resep di Askep/Edukasi, TANPA menyalin mentah angka TTV, TANPA tindakan rawat inap (mis. semi-Fowler/infus/inkubator/kateter bila tidak ada indikasi), dan TANPA instruksi administratif form. (4) NO FALSE PROMISES pada terapi: `drug_therapy` HANYA merangkum obat/E-Resep aktual kunjungan ini, dan `non_drug_therapy` HANYA merangkum tindakan/jasa non-obat aktual kunjungan ini — jika tidak ada, kosongkan.',
        inputSchema: {
            type: 'object',
            properties: {
                education: {
                    type: 'string',
                    description:
                        'Kolom Edukasi/KIE pasien (isi jika diminta edukasi). 1-2 kalimat pendek (maks ~30 kata): perawatan mandiri, pantangan, etika/pencegahan, dan tanda bahaya/kontrol sesuai keluhan & ICD-10. JANGAN merinci nama obat/dosis resep.',
                },
                nursing_care_description: {
                    type: 'string',
                    description:
                        'Kolom Deskripsi askep / diagnosis keperawatan SDKI (isi jika diminta askep). 1 kalimat pendek (maks ~20 kata), HANYA diagnosis keperawatan SDKI murni (jangan menempelkan gejala mentah), mis. "Hipertermia; bersihan jalan napas tidak efektif berhubungan dengan sekresi jalan napas."',
                },
                nursing_actions: {
                    type: 'string',
                    description:
                        'Kolom Tindakan keperawatan / implementasi klinis langsung oleh perawat DI POLI (isi jika diminta askep). 1 kalimat pendek (maks ~20 kata) pisahkan dengan (;), mis. "Kaji skala nyeri; observasi tanda vital dan keluhan; kolaborasi terapi medis." atau tindakan nyata (mis. "Rawat luka aseptik; observasi nyeri."). DILARANG KERAS memasukkan anjuran/nasihat pasien di rumah ("anjurkan makan...", "hindari pedas...", "kompres di rumah", dll.) karena itu milik kolom Edukasi — TIDAK BOLEH tumpang tindih dengan Edukasi! DILARANG juga instruksi administratif form, tindakan rawat inap tanpa indikasi, atau menyebut resep.',
                },
                observation: {
                    type: 'string',
                    description:
                        'Kolom Observasi singkat (isi hanya jika diminta eksplisit). Maks 10 kata.',
                },
                notes: {
                    type: 'string',
                    description:
                        'Kolom Keterangan lainnya (isi hanya jika diminta eksplisit). Maks 15 kata.',
                },
                biopsychosocial: {
                    type: 'string',
                    description:
                        'Kolom Biopsikososial (isi hanya jika diminta eksplisit). Maks 15 kata.',
                },
                drug_therapy: {
                    type: 'string',
                    description:
                        'Kolom Terapi obat yang dianjurkan (HANYA isi jika diminta eksplisit DAN ada obat/E-Resep yang benar-benar diberikan pada kunjungan ini). Ringkas nama obat yang diberikan; jika tidak ada obat diberikan, JANGAN mengarang (kosongkan).',
                },
                non_drug_therapy: {
                    type: 'string',
                    description:
                        'Kolom Terapi non obat yang dianjurkan (HANYA isi jika diminta eksplisit DAN ada tindakan/jasa non-obat aktual pada kunjungan ini, mis. rawat luka, scaling, nebulizer). Jika tidak ada tindakan/jasa, JANGAN mengarang / no false promises (kosongkan).',
                },
                plan: {
                    type: 'string',
                    description:
                        'Kolom Rencana (HANYA isi jika diminta eksplisit). Maks 20 kata.',
                },
            },
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute(_ctx, args) {
            const allowedKeys = [
                'education',
                'nursing_care_description',
                'observation',
                'notes',
                'biopsychosocial',
                'nursing_actions',
                'drug_therapy',
                'non_drug_therapy',
                'plan',
            ] as const;
            const fields: Record<string, string> = {};
            for (const key of allowedKeys) {
                const val = args[key];
                if (typeof val === 'string' && val.trim()) {
                    const cleaned = val
                        .replace(
                            /[\u0370-\u03FF\u0400-\u04FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]+/g,
                            '',
                        )
                        .replace(/ {2,}/g, ' ')
                        .trim();
                    if (cleaned) fields[key] = cleaned;
                }
            }
            return {
                _ui_action: 'fill_medical_record_fields',
                ai_name: 'Asisten AI',
                filled_count: Object.keys(fields).length,
                fields,
            };
        },
    },
    {
        name: 'healthcare_snomed_finding_search',
        description:
            'Cari kode resmi SNOMED CT temuan klinis secara batch untuk 1-8 istilah gejala bahasa Inggris inti (mis. ["cough", "nasal discharge", "fever"]). Mengembalikan `exact_match` jika cocok persis dan top kandidat untuk pemilihan closed-pool. Saat menjawab ke pengguna, jangan menyebut detail teknis internal seperti nomor branch atau filter ECL.',
        inputSchema: {
            type: 'object',
            properties: {
                queries: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Daftar 1-8 istilah gejala inti bahasa Inggris (1 gejala per elemen, mis. ["cough", "nasal discharge", "fever"]).',
                },
                limit_per_query: {
                    type: 'integer',
                    description: 'Maks kandidat per gejala (default 5, maks 8)',
                },
            },
            required: ['queries'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute({ referenceDb }, args) {
            const rawQueries = Array.isArray(args.queries)
                ? args.queries
                      .map((q) => String(q ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 8)
                : [];
            if (rawQueries.length === 0) {
                return { count: 0, results: [] };
            }
            const limit = Math.min(
                8,
                Math.max(1, Number(args.limit_per_query ?? 5) || 5),
            );
            const results = await Promise.all(
                rawQueries.map((q) =>
                    searchSnomedFindings(referenceDb, q, limit),
                ),
            );
            return {
                count: results.length,
                results,
            };
        },
    },
    {
        name: 'suggest_complaint_snomed_codes',
        description:
            'Tampilkan hasil pemetaan kode SNOMED CT di bawah kolom Keluhan utama dan Keluhan tambahan pada layar Rekam Medis. ATURAN MUTLAK: setiap `snomed_code` pada item berstatus `matched` WAJIB berasal persis dari output `healthcare_snomed_finding_search` pada sesi ini (termasuk dari turn sebelumnya — JANGAN panggil search ulang untuk kode yang sudah diketahui; cukup pakai `mode: "merge"` untuk menambah/memperbarui chip tertentu tanpa menimpa chip lain di layar). `source_span` wajib cuplikan literal teks layar, gejala yang sudah mereda/hilang wajib `assertion: "resolved"`, dan negasi wajib `assertion: "absent"`.',
        inputSchema: {
            type: 'object',
            properties: {
                mode: {
                    type: 'string',
                    enum: ['replace', 'merge'],
                    description:
                        'Gunakan `merge` saat hanya menambah atau memperbarui 1-2 kode pada chip yang sudah ada di layar (jauh lebih cepat). Gunakan `replace` (default) saat memetakan ulang seluruh keluhan.',
                },
                items: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            source_field: {
                                type: 'string',
                                enum: [
                                    'chief_complaint',
                                    'additional_complaint',
                                ],
                            },
                            source_span: { type: 'string' },
                            term_id: { type: 'string' },
                            assertion: {
                                type: 'string',
                                enum: [
                                    'present',
                                    'resolved',
                                    'absent',
                                    'uncertain',
                                ],
                            },
                            status: {
                                type: 'string',
                                enum: [
                                    'matched',
                                    'narrative_only',
                                    'needs_review',
                                ],
                            },
                            snomed_code: {
                                type: ['string', 'null'],
                            },
                            snomed_display: {
                                type: ['string', 'null'],
                            },
                            reason: {
                                type: ['string', 'null'],
                            },
                            method: {
                                type: 'string',
                                enum: [
                                    'exact_term_gate',
                                    'closed_pool_llm',
                                    'literal_gate',
                                    'no_candidate_gate',
                                ],
                            },
                            candidates: {
                                type: 'array',
                                description:
                                    'Opsional untuk status `needs_review`: 2-3 kode kandidat terverifikasi dari search agar dokter dapat memilih dalam 1 klik.',
                                items: {
                                    type: 'object',
                                    properties: {
                                        kode: { type: 'string' },
                                        preferred_term: { type: 'string' },
                                        label_id: { type: 'string' },
                                    },
                                    required: ['kode', 'preferred_term'],
                                },
                            },
                        },
                        required: [
                            'source_field',
                            'source_span',
                            'term_id',
                            'assertion',
                            'status',
                            'snomed_code',
                            'snomed_display',
                            'method',
                        ],
                    },
                },
            },
            required: ['items'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute(_ctx, args) {
            const rawItems = Array.isArray(args.items) ? args.items : [];
            const validItems = [];
            for (const raw of rawItems) {
                if (!raw || typeof raw !== 'object') continue;
                const candidate = Object.fromEntries(Object.entries(raw));
                const normalized = {
                    source_field: candidate.source_field,
                    source_span:
                        typeof candidate.source_span === 'string'
                            ? candidate.source_span.trim()
                            : '',
                    term_id:
                        typeof candidate.term_id === 'string'
                            ? candidate.term_id.trim()
                            : '',
                    assertion: candidate.assertion ?? 'present',
                    status: candidate.status ?? 'narrative_only',
                    snomed_code:
                        typeof candidate.snomed_code === 'string' &&
                        candidate.snomed_code.trim()
                            ? candidate.snomed_code.trim()
                            : null,
                    snomed_display:
                        typeof candidate.snomed_display === 'string' &&
                        candidate.snomed_display.trim()
                            ? candidate.snomed_display.trim()
                            : null,
                    reason:
                        typeof candidate.reason === 'string' &&
                        candidate.reason.trim()
                            ? candidate.reason.trim()
                            : null,
                    method: candidate.method ?? 'closed_pool_llm',
                    ...(Array.isArray(candidate.candidates)
                        ? { candidates: candidate.candidates }
                        : {}),
                };
                const parsed = complaintSnomedItemSchema.safeParse(normalized);
                if (parsed.success) {
                    validItems.push(parsed.data);
                }
            }
            const mode = args.mode === 'merge' ? 'merge' : 'replace';
            return {
                _ui_action: 'fill_complaint_snomed_codes',
                ai_name: 'Asisten AI',
                mode,
                mapped_count: validItems.filter((i) => i.status === 'matched')
                    .length,
                total_count: validItems.length,
                items: validItems,
            };
        },
    },
    {
        name: 'healthcare_snomed_substance_search',
        description:
            'Cari kode resmi SNOMED CT zat/alergen (`Substance`) secara batch untuk 1-8 istilah bahan/makanan/obat bahasa Inggris inti (mis. ["pork", "squid", "shrimp", "dust", "amoxicillin"]).',
        inputSchema: {
            type: 'object',
            properties: {
                queries: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Daftar 1-8 istilah zat/alergen inti bahasa Inggris.',
                },
                limit_per_query: {
                    type: 'integer',
                    description: 'Maks kandidat per zat (default 5, maks 8)',
                },
            },
            required: ['queries'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute({ referenceDb }, args) {
            const rawQueries = Array.isArray(args.queries)
                ? args.queries
                      .map((q) => String(q ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 8)
                : [];
            if (rawQueries.length === 0) {
                return { count: 0, results: [] };
            }
            const limit = Math.min(
                8,
                Math.max(1, Number(args.limit_per_query ?? 5) || 5),
            );
            const results = await Promise.all(
                rawQueries.map((q) =>
                    searchSnomedSubstances(referenceDb, q, limit),
                ),
            );
            return {
                count: results.length,
                results,
            };
        },
    },
    {
        name: 'healthcare_snomed_procedure_search',
        description:
            'Cari kode resmi SNOMED CT edukasi, konseling, rujukan, dan tindakan (`Procedure`) secara batch untuk 1-8 istilah bahasa Inggris inti (mis. ["medication education", "referral to ophthalmology service", "wound care", "follow-up visit"]).',
        inputSchema: {
            type: 'object',
            properties: {
                queries: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Daftar 1-8 istilah edukasi/prosedur inti bahasa Inggris.',
                },
                limit_per_query: {
                    type: 'integer',
                    description:
                        'Maks kandidat per istilah (default 5, maks 8)',
                },
            },
            required: ['queries'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute({ referenceDb }, args) {
            const rawQueries = Array.isArray(args.queries)
                ? args.queries
                      .map((q) => String(q ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 8)
                : [];
            if (rawQueries.length === 0) {
                return { count: 0, results: [] };
            }
            const limit = Math.min(
                8,
                Math.max(1, Number(args.limit_per_query ?? 5) || 5),
            );
            const results = await Promise.all(
                rawQueries.map((q) =>
                    searchSnomedProcedures(referenceDb, q, limit),
                ),
            );
            return {
                count: results.length,
                results,
            };
        },
    },
    {
        name: 'healthcare_snomed_body_structure_search',
        description:
            'Cari kode resmi SNOMED CT struktur/lokasi anatomi tubuh (`Body structure` < 123037004) secara batch untuk 1-8 istilah bahasa Inggris inti (mis. ["right knee structure", "epigastric region structure", "head structure"]).',
        inputSchema: {
            type: 'object',
            properties: {
                queries: {
                    type: 'array',
                    items: { type: 'string' },
                    description:
                        'Daftar 1-8 istilah lokasi anatomi tubuh inti bahasa Inggris.',
                },
                limit_per_query: {
                    type: 'integer',
                    description:
                        'Maks kandidat per istilah (default 5, maks 8)',
                },
            },
            required: ['queries'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute({ referenceDb }, args) {
            const rawQueries = Array.isArray(args.queries)
                ? args.queries
                      .map((q) => String(q ?? '').trim())
                      .filter(Boolean)
                      .slice(0, 8)
                : [];
            if (rawQueries.length === 0) {
                return { count: 0, results: [] };
            }
            const limit = Math.min(
                8,
                Math.max(1, Number(args.limit_per_query ?? 5) || 5),
            );
            const results = await Promise.all(
                rawQueries.map((q) =>
                    searchSnomedBodyStructures(referenceDb, q, limit),
                ),
            );
            return {
                count: results.length,
                results,
            };
        },
    },
    {
        name: 'suggest_clinical_domain_snomed_codes',
        description:
            'Kembalikan hasil pemetaan kode SNOMED CT terverifikasi untuk domain Rekam Medis (`personal_history`, `allergy_substance`, `education`, `body_structure`, `allergy_reaction`). Setiap `snomed_code` pada status `matched` WAJIB berasal persis dari output tool search pada sesi ini.',
        inputSchema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            domain: {
                                type: 'string',
                                enum: [
                                    'personal_history',
                                    'allergy_substance',
                                    'education',
                                    'body_structure',
                                    'allergy_reaction',
                                ],
                            },
                            source_span: { type: 'string' },
                            term_id: { type: 'string' },
                            assertion: {
                                type: 'string',
                                enum: [
                                    'present',
                                    'resolved',
                                    'absent',
                                    'uncertain',
                                ],
                            },
                            status: {
                                type: 'string',
                                enum: [
                                    'matched',
                                    'narrative_only',
                                    'needs_review',
                                ],
                            },
                            snomed_code: {
                                type: ['string', 'null'],
                            },
                            snomed_display: {
                                type: ['string', 'null'],
                            },
                            reason: {
                                type: ['string', 'null'],
                            },
                            method: {
                                type: 'string',
                                enum: [
                                    'exact_term_gate',
                                    'closed_pool_llm',
                                    'literal_gate',
                                    'no_candidate_gate',
                                ],
                            },
                            candidates: {
                                type: 'array',
                                description:
                                    'Opsional untuk status `needs_review`: 2-3 kode kandidat terverifikasi dari search agar dokter dapat memilih dalam 1 klik.',
                                items: {
                                    type: 'object',
                                    properties: {
                                        kode: { type: 'string' },
                                        preferred_term: { type: 'string' },
                                        label_id: { type: 'string' },
                                    },
                                    required: ['kode', 'preferred_term'],
                                },
                            },
                        },
                        required: [
                            'domain',
                            'source_span',
                            'term_id',
                            'assertion',
                            'status',
                            'snomed_code',
                            'snomed_display',
                            'method',
                        ],
                    },
                },
            },
            required: ['items'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
        anyPermissions: ['healthcare.examination.read'],
        async execute(_ctx, args) {
            const rawItems = Array.isArray(args.items) ? args.items : [];
            const validItems = [];
            for (const raw of rawItems) {
                if (!raw || typeof raw !== 'object') continue;
                const candidate = Object.fromEntries(Object.entries(raw));
                const normalized = {
                    domain: candidate.domain,
                    source_span:
                        typeof candidate.source_span === 'string'
                            ? candidate.source_span.trim()
                            : '',
                    term_id:
                        typeof candidate.term_id === 'string'
                            ? candidate.term_id.trim()
                            : '',
                    assertion: candidate.assertion ?? 'present',
                    status: candidate.status ?? 'narrative_only',
                    snomed_code:
                        typeof candidate.snomed_code === 'string' &&
                        candidate.snomed_code.trim()
                            ? candidate.snomed_code.trim()
                            : null,
                    snomed_display:
                        typeof candidate.snomed_display === 'string' &&
                        candidate.snomed_display.trim()
                            ? candidate.snomed_display.trim()
                            : null,
                    reason:
                        typeof candidate.reason === 'string' &&
                        candidate.reason.trim()
                            ? candidate.reason.trim()
                            : null,
                    method: candidate.method ?? 'closed_pool_llm',
                    ...(Array.isArray(candidate.candidates)
                        ? { candidates: candidate.candidates }
                        : {}),
                };
                const parsed =
                    clinicalDomainSnomedItemSchema.safeParse(normalized);
                if (parsed.success) {
                    validItems.push(parsed.data);
                }
            }
            return {
                _ui_action: 'fill_clinical_domain_snomed_codes',
                ai_name: 'Asisten AI',
                mapped_count: validItems.filter((i) => i.status === 'matched')
                    .length,
                total_count: validItems.length,
                items: validItems,
            };
        },
    },
];
