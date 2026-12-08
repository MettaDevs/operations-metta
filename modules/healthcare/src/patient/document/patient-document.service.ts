import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    isoSql,
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    coded,
    expectedVersion,
    isRecord,
    lookupId,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import {
    databaseObjectStorage,
    type ObjectStorage,
} from '@core/platform/storage/index.ts';
import { moduleId } from '../../module.ts';
import { PatientSharing } from '../patient-sharing/patient-sharing.service.ts';
import {
    maxPatientDocumentBytes,
    patientDocumentCategories,
    patientDocumentMimeTypes,
    patientDocumentRowSchema,
    type PatientDocumentListResponse,
    type PatientDocumentMime,
    type PatientDocumentRow,
} from './patient-document.schema.ts';

export {
    maxPatientDocumentBytes,
    patientDocumentCategories,
    patientDocumentMimeTypes,
};

const mimeExtensions: Record<PatientDocumentMime, string> = {
    'application/pdf': 'pdf',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
};

const readableDocumentPermissions = [
    'healthcare.patient.read',
    'healthcare.examination.read',
] as const;

const manageableDocumentPermissions = [
    'healthcare.examination.manage',
    'healthcare.patient.create',
    'healthcare.patient.update',
] as const;

const controlOrBidiPattern = /[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/;

const storedDocumentRowSchema = z.object({
    id: z.string(),
    patient_id: z.string(),
    registration_id: z.string().nullable(),
    category: z.string(),
    document_name: z.string(),
    file_name: z.string(),
    mime_type: z.enum(patientDocumentMimeTypes),
    size_bytes: z.number().int(),
    sha256: z.string(),
    uploaded_by_user_id: z.string().nullable(),
    uploaded_by_name: z.string().nullable(),
    uploaded_at: z.string(),
    version: z.number().int(),
});

const storedDocumentFileSchema = z.object({
    isi: z.instanceof(Uint8Array).nullable(),
    mime_type: z.string(),
    nama_file: z.string(),
    storage_driver: z.enum(['s3', 'database']),
    storage_key: z.string().nullable(),
});

export function detectPatientDocumentMime(
    bytes: Uint8Array,
): PatientDocumentMime | null {
    if (
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d
    )
        return 'application/pdf';
    if (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    )
        return 'image/png';
    if (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    )
        return 'image/jpeg';
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    )
        return 'image/webp';
    return null;
}

export function sanitizeFilename(
    rawName: string,
    detectedMime: PatientDocumentMime,
): string {
    const extension = mimeExtensions[detectedMime];
    const withoutControls = rawName.replace(
        /[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g,
        '',
    );
    const segment = withoutControls.split(/[/\\]/).pop() ?? '';
    const withoutUserExtension = segment.replace(/\.[^.]*$/, '');
    const safeBase = withoutUserExtension
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[._-]+|[._-]+$/g, '')
        .slice(0, 100)
        .replace(/^[._-]+|[._-]+$/g, '');
    const base = safeBase || 'dokumen';
    return `${base}.${extension}`;
}

function documentUrls(patientId: string, documentId: string) {
    const filePath = `/api/modules/${moduleId}/v1/patients/${patientId}/documents/${documentId}/file`;
    return {
        view_url: filePath,
        download_url: `${filePath}?download=1`,
    };
}

function toDocumentRow(
    row: z.output<typeof storedDocumentRowSchema>,
): PatientDocumentRow {
    return patientDocumentRowSchema.parse({
        ...row,
        ...documentUrls(row.patient_id, row.id),
    });
}

function parsePageParam(
    raw: string | null,
    defaultValue: number,
    max: number,
): number | null {
    if (raw === null) return defaultValue;
    const trimmed = raw.trim();
    if (trimmed === '') return defaultValue;
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max)
        return null;
    return parsed;
}

async function readBoundedBytes(file: Blob): Promise<Uint8Array> {
    const reader = file.stream().getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!(value instanceof Uint8Array)) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxPatientDocumentBytes) {
                await reader.cancel();
                validation({
                    file: 'Ukuran dokumen paling besar 5 MB.',
                });
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    if (totalBytes <= 0)
        validation({
            file: 'Berkas dokumen tidak boleh kosong.',
        });
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

// Dokumen pasien pada panel kiri pemeriksaan dan kartu pasien: dibatasi PatientSharing, divalidasi dengan magic bytes,
// dan dilayani ulang dengan header isolasi agar dokumen berbahaya tidak dieksekusi browser.
export class PatientDocuments {
    private readonly sharing: PatientSharing;

    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
        private readonly storage: ObjectStorage = databaseObjectStorage,
    ) {
        this.sharing = new PatientSharing(db, workspace.tenantId);
    }

    private guardRead(): void {
        if (
            !readableDocumentPermissions.some((permission) =>
                this.workspace.permissions.has(permission),
            )
        )
            abort(403, 'Tidak diizinkan.');
    }

    private guardManage(): void {
        if (
            !manageableDocumentPermissions.some((permission) =>
                this.workspace.permissions.has(permission),
            )
        )
            abort(403, 'Tidak diizinkan.');
    }

    private async requirePatient(patientId: string) {
        const id = lookupId(patientId);
        if (!id) abort(404, 'Not Found');
        const bindings: Bind[] = [this.workspace.tenantId, id];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const visible = await this.sharing.visible(this.workspace, bind);
        const found = await this.db.one(
            z.object({
                id: z.string(),
                legal_entity_id: z.string(),
            }),
            `select k.id, k.legal_entity_id
             from sim_m_pasien k
             where k.tenant_id = $1 and k.id = $2 and k.deleted_at is null and ${visible}`,
            bindings,
        );
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async present(patientId: string, documentId: string) {
        const row = await this.db.one(
            storedDocumentRowSchema,
            `select d.id, d.pasien_id as patient_id, d.registrasi_id as registration_id,
                    d.kategori as category, d.nama_dokumen as document_name, d.nama_file as file_name,
                    d.mime_type, d.ukuran_byte as size_bytes, d.sha256,
                    d.diunggah_oleh_user_id as uploaded_by_user_id,
                    u.name as uploaded_by_name,
                    ${isoSql('d.diunggah_pada')} as uploaded_at,
                    d.version
             from sim_m_pasien_dokumen d
             left join users u on u.id = d.diunggah_oleh_user_id
             where d.tenant_id = $1 and d.pasien_id = $2 and d.id = $3 and d.deleted_at is null`,
            [this.workspace.tenantId, patientId, documentId],
        );
        if (!row) abort(404, 'Not Found');
        return toDocumentRow(row);
    }

    async list(
        patientId: string,
        searchParams: URLSearchParams,
    ): Promise<PatientDocumentListResponse> {
        this.guardRead();
        const patient = await this.requirePatient(patientId);
        const errors: Record<string, string> = {};
        const page = parsePageParam(
            searchParams.get('page'),
            1,
            Number.MAX_SAFE_INTEGER,
        );
        if (page === null)
            errors.page = 'Halaman harus berupa bilangan bulat minimal 1.';
        const perPage = parsePageParam(searchParams.get('per_page'), 10, 20);
        if (perPage === null)
            errors.per_page =
                'Jumlah dokumen per halaman harus antara 1 sampai 20.';
        if (Object.keys(errors).length || page === null || perPage === null)
            validation(errors);
        const countRow = await this.db.one(
            z.object({ total: z.number().int() }),
            `select count(*)::int as total
             from sim_m_pasien_dokumen
             where tenant_id = $1 and pasien_id = $2 and deleted_at is null`,
            [this.workspace.tenantId, patient.id],
        );
        const total = countRow?.total ?? 0;
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        const offset = (page - 1) * perPage;
        const rows = await this.db.rows(
            storedDocumentRowSchema,
            `select d.id, d.pasien_id as patient_id, d.registrasi_id as registration_id,
                    d.kategori as category, d.nama_dokumen as document_name, d.nama_file as file_name,
                    d.mime_type, d.ukuran_byte as size_bytes, d.sha256,
                    d.diunggah_oleh_user_id as uploaded_by_user_id,
                    u.name as uploaded_by_name,
                    ${isoSql('d.diunggah_pada')} as uploaded_at,
                    d.version
             from sim_m_pasien_dokumen d
             left join users u on u.id = d.diunggah_oleh_user_id
             where d.tenant_id = $1 and d.pasien_id = $2 and d.deleted_at is null
             order by d.diunggah_pada asc, d.id asc
             limit $3 offset $4`,
            [this.workspace.tenantId, patient.id, perPage, offset],
        );
        return {
            data: rows.map(toDocumentRow),
            total,
            page,
            per_page: perPage,
            total_pages: totalPages,
        };
    }

    async upload(patientId: string, body: unknown) {
        this.guardManage();
        const patient = await this.requirePatient(patientId);
        const record = isRecord(body) ? body : {};
        const errors: Record<string, string> = {};

        const rawCategory = Reflect.get(record, 'category');
        let category = '';
        if (typeof rawCategory !== 'string') {
            errors.category = 'Pilih atau isi kategori dokumen.';
        } else if (controlOrBidiPattern.test(rawCategory)) {
            errors.category =
                'Kategori dokumen memuat karakter yang tidak diizinkan.';
        } else {
            category = rawCategory.trim();
            if (!category) errors.category = 'Pilih atau isi kategori dokumen.';
            else if (category.length > 100)
                errors.category =
                    'Kategori dokumen paling panjang 100 karakter.';
        }

        const rawDocumentName = Reflect.get(record, 'document_name');
        let documentName = '';
        if (typeof rawDocumentName !== 'string') {
            errors.document_name = 'Isi nama dokumen.';
        } else if (controlOrBidiPattern.test(rawDocumentName)) {
            errors.document_name =
                'Nama dokumen memuat karakter yang tidak diizinkan.';
        } else {
            documentName = rawDocumentName.trim();
            if (!documentName) errors.document_name = 'Isi nama dokumen.';
            else if (documentName.length > 200)
                errors.document_name =
                    'Nama dokumen paling panjang 200 karakter.';
        }

        const rawRegistrationId = Reflect.get(record, 'registration_id');
        let registrationId: string | null = null;
        if (rawRegistrationId !== undefined && rawRegistrationId !== null) {
            if (typeof rawRegistrationId !== 'string') {
                errors.registration_id = 'Kunjungan tidak valid.';
            } else {
                const trimmed = rawRegistrationId.trim();
                if (trimmed !== '') {
                    const validId = lookupId(trimmed);
                    if (!validId) {
                        errors.registration_id = 'Kunjungan tidak valid.';
                    } else {
                        registrationId = validId;
                    }
                }
            }
        }

        const file = Reflect.get(record, 'file');
        if (!(file instanceof Blob)) {
            errors.file = 'Pilih berkas PDF, PNG, JPG, atau WebP.';
        } else if (file.size <= 0) {
            errors.file = 'Berkas dokumen tidak boleh kosong.';
        } else if (file.size > maxPatientDocumentBytes) {
            errors.file = 'Ukuran dokumen paling besar 5 MB.';
        }

        if (Object.keys(errors).length || !(file instanceof Blob))
            validation(errors);

        if (registrationId !== null) {
            const registration = await this.db.one(
                z.object({ id: z.string() }),
                `select id from sim_tr_registrasi
                 where tenant_id = $1 and id = $2 and pasien_id = $3 and deleted_at is null`,
                [this.workspace.tenantId, registrationId, patient.id],
            );
            if (!registration)
                validation({
                    registration_id:
                        'Kunjungan tidak ditemukan untuk pasien ini.',
                });
        }

        const bytes = await readBoundedBytes(file);
        const mime = detectPatientDocumentMime(bytes);
        if (!mime)
            validation({
                file: 'Format dokumen harus PDF, PNG, JPG, atau WebP.',
            });

        const rawName = file instanceof File ? file.name : 'dokumen';
        const fileName = sanitizeFilename(rawName, mime);
        const sha256 = new Bun.CryptoHasher('sha256')
            .update(bytes)
            .digest('hex');
        const id = Bun.randomUUIDv7();
        const stamp = nowSql();
        const extension = mimeExtensions[mime];
        const useS3 = this.storage.driver === 's3';
        const storageKey = useS3
            ? this.storage.keyFor(
                  this.workspace.tenantId,
                  'patients',
                  patient.id,
                  'documents',
                  `${id}.${extension}`,
              )
            : null;

        if (useS3 && storageKey) {
            await this.storage.put(storageKey, bytes, mime);
        }

        try {
            await this.db.insert('sim_m_pasien_dokumen', {
                id,
                tenant_id: this.workspace.tenantId,
                pasien_id: patient.id,
                registrasi_id: registrationId,
                kategori: category,
                nama_dokumen: documentName,
                nama_file: fileName,
                mime_type: mime,
                ukuran_byte: bytes.byteLength,
                sha256,
                storage_driver: useS3 ? 's3' : 'database',
                storage_bucket: useS3 ? this.storage.bucket : null,
                storage_key: storageKey,
                isi: useS3 ? null : bytes,
                diunggah_oleh_user_id: this.workspace.userId,
                diunggah_pada: stamp,
                created_at: stamp,
                updated_at: stamp,
                version: 1,
            });
        } catch (error) {
            if (useS3 && storageKey) {
                await this.storage.delete(storageKey).catch(() => {});
            }
            throw error;
        }

        return { data: await this.present(patient.id, id) };
    }

    async file(
        patientId: string,
        documentId: string,
        disposition: 'inline' | 'attachment',
    ) {
        this.guardRead();
        const patient = await this.requirePatient(patientId);
        const docId = lookupId(documentId);
        if (!docId) abort(404, 'Not Found');
        const found = await this.db.one(
            storedDocumentFileSchema,
            `select isi, mime_type, nama_file, storage_driver, storage_key
             from sim_m_pasien_dokumen
             where tenant_id = $1 and pasien_id = $2 and id = $3 and deleted_at is null`,
            [this.workspace.tenantId, patient.id, docId],
        );
        if (!found) abort(404, 'Not Found');
        let rawBytes: Uint8Array;
        if (found.storage_driver === 's3') {
            if (!found.storage_key) abort(404, 'Not Found');
            if (this.storage.driver !== 's3') {
                abort(
                    503,
                    'Dokumen belum dapat dibuka dari penyimpanan eksternal.',
                );
            }
            const loaded = await this.storage.get(found.storage_key);
            if (!loaded) abort(404, 'Not Found');
            rawBytes = loaded;
        } else {
            if (!found.isi) abort(404, 'Not Found');
            rawBytes = new Uint8Array(found.isi);
        }
        const mime = detectPatientDocumentMime(rawBytes);
        if (!mime) abort(404, 'Not Found');
        const safeName = sanitizeFilename(found.nama_file, mime);
        const body = new File([new Uint8Array(rawBytes)], safeName, {
            type: mime,
        });
        return {
            status: 200 as const,
            headers: {
                'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; sandbox",
                'cache-control': 'private, no-store',
                'content-disposition': `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
            },
            body,
        };
    }

    async destroy(
        patientId: string,
        documentId: string,
        body: unknown,
        request?: Request,
    ) {
        this.guardManage();
        const patient = await this.requirePatient(patientId);
        const docId = lookupId(documentId);
        if (!docId) abort(404, 'Not Found');
        const current = await this.db.one(
            z.object({ id: z.string(), version: z.number().int() }),
            `select id, version
             from sim_m_pasien_dokumen
             where tenant_id = $1 and pasien_id = $2 and id = $3 and deleted_at is null`,
            [this.workspace.tenantId, patient.id, docId],
        );
        if (!current) abort(404, 'Not Found');
        const version = expectedVersion(
            request ?? new Request('http://localhost'),
            body,
        );
        const stamp = nowSql();
        const deleted = await this.db.execute(
            `update sim_m_pasien_dokumen
             set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and pasien_id = $3 and id = $4 and version = $5 and deleted_at is null`,
            [stamp, this.workspace.tenantId, patient.id, current.id, version],
        );
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return { status: 204 as const, headers: {}, body: undefined };
    }
}
