import PizZip from 'pizzip';
import type { McpTool } from './index.ts';

type StoredExport = {
    tenantId: string;
    filename: string;
    bytes: Uint8Array;
    expiresAt: number;
};

const EXPORT_TTL_MS = 15 * 60 * 1000;
const MAX_STORED_EXPORTS = 50;
const exportsStore = new Map<string, StoredExport>();

function pruneExports(): void {
    const now = Date.now();
    for (const [id, entry] of exportsStore.entries()) {
        if (entry.expiresAt <= now) exportsStore.delete(id);
    }
    while (exportsStore.size > MAX_STORED_EXPORTS) {
        const oldestKey = exportsStore.keys().next().value;
        if (!oldestKey) break;
        exportsStore.delete(oldestKey);
    }
}

function escapeXml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

function toExcelCell(
    value: unknown,
): string | number | boolean | null | undefined {
    if (
        value === null ||
        value === undefined ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
    ) {
        return value;
    }
    return String(value);
}

function colLetter(index: number): string {
    let n = index + 1;
    let out = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        out = String.fromCharCode(65 + rem) + out;
        n = Math.floor((n - 1) / 26);
    }
    return out;
}

function sanitizeSheetName(raw: string): string {
    const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim();
    return (cleaned || 'Laporan').slice(0, 31);
}

function sanitizeFilename(raw: string): string {
    const base = raw
        .trim()
        .replace(/\.xlsx$/i, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${(base || 'laporan').slice(0, 80)}.xlsx`;
}

export function buildXlsxBytes(
    sheetName: string,
    headers: string[],
    rows: (string | number | boolean | null | undefined)[][],
): Uint8Array {
    const safeSheet = escapeXml(sanitizeSheetName(sheetName));
    const allRows: (string | number | boolean | null | undefined)[][] = [
        headers,
        ...rows,
    ];

    const colWidths = headers.map((h, colIdx) => {
        let maxLen = h.length;
        for (const r of rows) {
            const v = r[colIdx];
            const len = v === null || v === undefined ? 0 : String(v).length;
            if (len > maxLen) maxLen = len;
        }
        return Math.min(50, Math.max(12, maxLen + 3));
    });

    const colsXml = colWidths
        .map(
            (w, idx) =>
                `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
        )
        .join('');

    const rowsXml = allRows
        .map((row, rIdx) => {
            const rowNum = rIdx + 1;
            const isHeader = rIdx === 0;
            const cellsXml = row
                .map((val, cIdx) => {
                    const ref = `${colLetter(cIdx)}${rowNum}`;
                    if (val === null || val === undefined || val === '') {
                        return `<c r="${ref}"${isHeader ? ' s="1"' : ''}/>`;
                    }
                    if (
                        !isHeader &&
                        typeof val === 'number' &&
                        Number.isFinite(val)
                    ) {
                        return `<c r="${ref}" s="2"><v>${val}</v></c>`;
                    }
                    return `<c r="${ref}" t="inlineStr"${isHeader ? ' s="1"' : ''}><is><t>${escapeXml(String(val))}</t></is></c>`;
                })
                .join('');
            return `<row r="${rowNum}">${cellsXml}</row>`;
        })
        .join('');

    const zip = new PizZip();
    zip.file(
        '[Content_Types].xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
    );
    zip.file(
        '_rels/.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    );
    zip.file(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
    );
    zip.file(
        'xl/_rels/workbook.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    );
    zip.file(
        'xl/styles.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F1FA"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`,
    );
    zip.file(
        'xl/worksheets/sheet1.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`,
    );

    return zip.generate({ type: 'uint8array', compression: 'DEFLATE' });
}

export function getExportedExcel(id: string): StoredExport | null {
    pruneExports();
    return exportsStore.get(id) ?? null;
}

export function createExcelExport(
    rawFilename: string,
    sheetName: string,
    headers: string[],
    rows: (string | number | boolean | null | undefined)[][],
    tenantId: string = '',
) {
    const filename = sanitizeFilename(rawFilename);
    const bytes = buildXlsxBytes(sheetName, headers, rows);
    pruneExports();
    const id = crypto.randomUUID();
    exportsStore.set(id, {
        tenantId,
        filename,
        bytes,
        expiresAt: Date.now() + EXPORT_TTL_MS,
    });
    const downloadUrl = `/api/v1/ai/exports/${id}/${encodeURIComponent(filename)}`;
    return {
        filename,
        row_count: rows.length,
        size_bytes: bytes.byteLength,
        download_url: downloadUrl,
        markdown_link: `[Unduh Excel (${filename})](${downloadUrl})`,
        expires_in_minutes: 15,
    };
}

export const excelExportMcpTool: McpTool = {
    name: 'export_excel',
    description:
        'Buat file Excel (.xlsx) sungguhan yang bisa langsung diunduh pengguna dari data tabel (mis. breakdown transaksi pasien, laporan omzet, dll.). Setelah memanggil tool ini, WAJIB salin persis field `markdown_link` (atau `download_url` yang diawali `/api/v1/ai/exports/...`) ke jawaban Anda — DILARANG menambah domain palsu seperti `api.example.com` dan DILARANG menggantinya dengan `<link hidden>`.',
    inputSchema: {
        type: 'object',
        properties: {
            filename: {
                type: 'string',
                description:
                    'Nama file tanpa spasi, mis. "transaksi-ni-wayan-ratna-dewi.xlsx"',
            },
            sheet_name: {
                type: 'string',
                description: 'Nama sheet Excel (maks 31 karakter)',
            },
            headers: {
                type: 'array',
                items: { type: 'string' },
                description: 'Daftar nama kolom header tabel',
            },
            rows: {
                type: 'array',
                items: {
                    type: 'array',
                    items: { type: ['string', 'number', 'boolean', 'null'] },
                },
                description: 'Daftar baris data sesuai urutan headers',
            },
        },
        required: ['filename', 'headers', 'rows'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
    async execute(ctx, args) {
        const rawFilename = String(args.filename ?? 'laporan.xlsx');
        const sheetName = String(args.sheet_name ?? 'Laporan');
        const headers = Array.isArray(args.headers)
            ? args.headers.map((h) => String(h ?? ''))
            : [];
        const rows = Array.isArray(args.rows)
            ? args.rows.map((r) =>
                  Array.isArray(r) ? r.map(toExcelCell) : [toExcelCell(r)],
              )
            : [];

        return createExcelExport(
            rawFilename,
            sheetName,
            headers,
            rows,
            ctx.tenantId,
        );
    },
};
