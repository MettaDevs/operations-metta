import { z } from 'zod';
import type { Workspace } from '../access/index.ts';
import { nowSql, type Database } from '../database/index.ts';
import { reportError } from '../error-reporting/index.ts';
import {
    abort,
    coded,
    expectedVersion,
    isRecord,
    lookupId,
    staleMessage,
    validation,
} from '../http/index.ts';
import type { ObjectStorage } from '../storage/index.ts';
import type { AttachmentRecordType } from './attachment-record-types.ts';
import {
    attachmentExtensions,
    attachmentMimeTypes,
    attachmentRowSchema,
    maxAttachmentBytes,
    type AttachmentExtension,
} from './attachment.schema.ts';

const extensionList = 'PDF, JPG, PNG, DOCX, atau XLSX';
const tooLarge = 'Ukuran berkas paling besar 10 MB.';

const rowSql = `select a.id, a.line_number, a.file_name, a.mime_type, a.size_bytes,
        to_char(a.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at, u.name as created_by_name, a.version
    from document_attachments a
    left join users u on u.id = a.created_by_user_id
    where a.tenant_id = $1 and a.record_type = $2 and a.record_id = $3 and a.kind = 'document' and a.deleted_at is null`;

const storedSchema = z.object({
    file_name: z.string(),
    mime_type: z.string(),
    storage_path: z.string(),
    content_hash: z.string(),
});

function isExtension(value: string): value is AttachmentExtension {
    return attachmentExtensions.some((extension) => extension === value);
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
    return signature.every((byte, index) => bytes[index] === byte);
}

// Jenis berkas diperiksa dari ekstensi dan isinya: isi yang tidak cocok dengan ekstensinya ditolak, supaya berkas lain
// tidak masuk dengan nama .pdf. DOCX dan XLSX sama-sama ZIP; nama bagian di dalamnya (`word/`, `xl/`) membedakannya.
export function contentMatches(
    extension: AttachmentExtension,
    bytes: Uint8Array,
): boolean {
    switch (extension) {
        case 'pdf':
            return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
        case 'png':
            return startsWith(
                bytes,
                [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
            );
        case 'jpg':
        case 'jpeg':
            return startsWith(bytes, [0xff, 0xd8, 0xff]);
        case 'docx':
        case 'xlsx': {
            if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return false;
            const part = extension === 'docx' ? 'word/' : 'xl/';
            return Buffer.from(bytes).includes(part, 0, 'latin1');
        }
    }
}

// Nama berkas disimpan apa adanya tanpa karakter kontrol, pemisah folder, atau pembalik arah teks.
function cleanFileName(raw: string): string {
    const segment =
        raw
            .replace(/[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g, '')
            .split(/[/\\]/)
            .pop() ?? '';
    return segment.trim().slice(-250);
}

async function readBounded(file: Blob): Promise<Uint8Array> {
    if (file.size > maxAttachmentBytes) validation({ file: tooLarge });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > maxAttachmentBytes) validation({ file: tooLarge });
    return bytes;
}

function sha256(bytes: Uint8Array): string {
    return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

// Lampiran satu record, padanan Document Attachment BC. Semua lampiran disimpan Core di `document_attachments`; isi
// berkasnya di penyimpanan objek bila disetel, kalau tidak di `document_attachment_contents`. Lampiran diarsipkan
// dengan `deleted_at` dan isinya tetap disimpan.
export class RecordAttachments {
    constructor(
        private readonly db: Database,
        private readonly storage: ObjectStorage | null,
        private readonly workspace: Workspace,
        private readonly type: AttachmentRecordType,
        private readonly recordId: string,
        readonly canChange: boolean,
    ) {}

    private get keys(): [string, string, string] {
        return [this.workspace.tenantId, this.type.recordType, this.recordId];
    }

    async list(parameters: URLSearchParams) {
        const line = z.coerce
            .number()
            .int()
            .min(1)
            .safeParse(parameters.get('line_number') ?? undefined);
        const rows = await this.db.rows(
            attachmentRowSchema,
            `${rowSql}${line.success ? ' and a.line_number = $4' : ''} order by a.created_at, a.id`,
            line.success ? [...this.keys, line.data] : this.keys,
        );
        return {
            data: rows,
            can_change: this.canChange,
            limits: {
                max_kb: maxAttachmentBytes / 1024,
                extensions: attachmentExtensions.map((extension) => extension),
            },
        };
    }

    private async row(id: string) {
        const found = await this.db.one(
            attachmentRowSchema,
            `${rowSql} and a.id = $4`,
            [...this.keys, id],
        );
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async lineNumber(raw: unknown): Promise<number | null> {
        if (raw === undefined || raw === null || raw === '') return null;
        const parsed = z.coerce.number().int().min(1).safeParse(raw);
        const exists =
            parsed.success &&
            this.type.hasLine !== undefined &&
            (await this.type.hasLine(
                this.db,
                this.workspace,
                this.recordId,
                parsed.data,
            ));
        if (!parsed.success || !exists)
            validation({ line_number: 'Baris dokumen tidak ditemukan.' });
        return parsed.data;
    }

    async upload(body: unknown) {
        const record = isRecord(body) ? body : {};
        const file = Reflect.get(record, 'file');
        if (!(file instanceof Blob) || file.size === 0)
            validation({ file: `Pilih berkas ${extensionList}.` });
        const lineNumber = await this.lineNumber(
            Reflect.get(record, 'line_number'),
        );
        const fileName = cleanFileName(
            file instanceof File ? file.name : 'lampiran',
        );
        const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '';
        if (!fileName || !isExtension(extension))
            validation({ file: `Jenis berkas harus ${extensionList}.` });
        const bytes = await readBounded(file);
        if (!contentMatches(extension, bytes))
            validation({
                file: 'Isi berkas tidak cocok dengan jenisnya. Simpan ulang berkasnya lalu unggah lagi.',
            });

        const id = Bun.randomUUIDv7();
        const tenantId = this.workspace.tenantId;
        const mimeType = attachmentMimeTypes[extension];
        const storagePath = this.storage
            ? this.storage.keyFor('attachments', tenantId, id)
            : `attachments/${tenantId}/${id}`;
        if (this.storage) await this.storage.put(storagePath, bytes, mimeType);
        try {
            await this.db.transaction(async () => {
                const stamp = nowSql();
                if (!this.storage)
                    await this.db.insert('document_attachment_contents', {
                        tenant_id: tenantId,
                        storage_path: storagePath,
                        isi: bytes,
                        created_at: stamp,
                    });
                await this.db.insert('document_attachments', {
                    id,
                    tenant_id: tenantId,
                    record_type: this.type.recordType,
                    record_id: this.recordId,
                    line_number: lineNumber,
                    kind: 'document',
                    file_name: fileName,
                    mime_type: mimeType,
                    size_bytes: bytes.byteLength,
                    storage_path: storagePath,
                    content_hash: sha256(bytes),
                    data_class: this.type.dataClass,
                    created_by_user_id: this.workspace.userId,
                    created_at: stamp,
                    updated_at: stamp,
                });
            });
        } catch (error) {
            // Objek yang sudah ditulis tidak punya baris lagi; dibersihkan supaya tidak menjadi berkas yatim.
            if (this.storage)
                await this.storage.delete(storagePath).catch(() => {});
            throw error;
        }
        return {
            status: 201 as const,
            headers: {},
            body: { data: await this.row(id) },
        };
    }

    private async content(storagePath: string): Promise<Uint8Array | null> {
        const stored = await this.db.one(
            z.object({ isi: z.instanceof(Uint8Array) }),
            'select isi from document_attachment_contents where tenant_id = $1 and storage_path = $2',
            [this.workspace.tenantId, storagePath],
        );
        if (stored) return stored.isi;
        return this.storage ? this.storage.get(storagePath) : null;
    }

    // Isi berkas dikirim hanya bila hash-nya masih sama dengan saat diunggah. Isi yang berubah tidak dikirim, dan
    // kejadiannya dilaporkan.
    async file(id: string, disposition: 'inline' | 'attachment') {
        const attachmentId = lookupId(id);
        if (!attachmentId) abort(404, 'Not Found');
        const found = await this.db.one(
            storedSchema,
            `select a.file_name, a.mime_type, a.storage_path, a.content_hash from document_attachments a
             where a.tenant_id = $1 and a.record_type = $2 and a.record_id = $3 and a.id = $4 and a.deleted_at is null`,
            [...this.keys, attachmentId],
        );
        if (!found) abort(404, 'Not Found');
        const bytes = await this.content(found.storage_path);
        if (!bytes) abort(404, 'Not Found');
        if (sha256(bytes) !== found.content_hash.trim()) {
            reportError(
                new Error(
                    `Isi lampiran ${attachmentId} tidak cocok dengan hash-nya.`,
                ),
            );
            abort(
                409,
                'Isi lampiran ini sudah tidak sama dengan saat diunggah, jadi tidak dikirim. Hubungi admin.',
            );
        }
        const name = found.file_name.replace(/["\\]/g, '_');
        return {
            status: 200 as const,
            headers: {
                'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; sandbox",
                'cache-control': 'private, no-store',
                'content-disposition': `${disposition}; filename="${name.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
            },
            body: new File([Uint8Array.from(bytes)], name, {
                type: found.mime_type,
            }),
        };
    }

    async archive(request: Request, id: string, body: unknown) {
        const attachmentId = lookupId(id);
        if (!attachmentId) abort(404, 'Not Found');
        await this.row(attachmentId);
        const version = expectedVersion(request, body);
        const stamp = nowSql();
        const archived = await this.db.execute(
            `update document_attachments set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and record_type = $3 and record_id = $4 and id = $5 and version = $6
                and deleted_at is null`,
            [stamp, ...this.keys, attachmentId, version],
        );
        if (!archived) coded(409, 'stale_version', staleMessage);
        return { status: 204 as const, headers: {}, body: undefined };
    }
}
