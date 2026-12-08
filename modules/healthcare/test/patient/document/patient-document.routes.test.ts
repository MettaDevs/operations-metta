import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { Database } from '../../../../../src/platform/database/index.ts';
import { type Context } from '../../../../../src/platform/http/index.ts';
import { Session } from '../../../../../src/platform/identity/index.ts';
import { RealtimeHub } from '../../../../../src/platform/realtime/index.ts';
import { createUrlTokenCodec } from '../../../../../src/platform/url-token/index.ts';
import {
    operationsTestApp,
    type Browser,
} from '../../../../../test/support/operations-app.ts';
import { createTenant } from '../../../../../test/support/tenant-fixtures.ts';
import { patientDocumentRoutes } from '../../../src/patient/document/patient-document.routes.ts';
import {
    detectPatientDocumentMime,
    maxPatientDocumentBytes,
    PatientDocuments,
    sanitizeFilename,
} from '../../../src/patient/document/patient-document.service.ts';
import {
    api,
    createClinic,
    json,
    login,
    refused,
    type Clinic,
} from '../../support/examination-fixture.ts';

type DocumentRow = {
    id: string;
    patient_id: string;
    registration_id: string | null;
    category: string;
    document_name: string;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    sha256: string;
    uploaded_by_user_id: string | null;
    uploaded_by_name: string | null;
    uploaded_at: string;
    version: number;
    view_url: string;
    download_url: string;
};

type DocumentListResponse = {
    data: DocumentRow[];
    total: number;
    page: number;
    per_page: number;
    total_pages: number;
};

const pdfBytes = new TextEncoder().encode(
    '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n',
);
const pngBytes = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
    0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
    0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const jpegBytes = Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0xff, 0xd9,
]);
const webpBytes = Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x20, 0x08, 0x00, 0x00, 0x00,
]);

function sha256Hex(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function makeForm(fields: {
    file?: Blob;
    category?: string;
    document_name?: string;
    registration_id?: string;
}): FormData {
    const form = new FormData();
    if (fields.file !== undefined) form.append('file', fields.file);
    if (fields.category !== undefined) form.append('category', fields.category);
    if (fields.document_name !== undefined)
        form.append('document_name', fields.document_name);
    if (fields.registration_id !== undefined)
        form.append('registration_id', fields.registration_id);
    return form;
}

describe('patient document helpers', () => {
    test('detectPatientDocumentMime enforces magic bytes and rejects active/archive/executable payloads', () => {
        expect(detectPatientDocumentMime(pdfBytes)).toBe('application/pdf');
        expect(detectPatientDocumentMime(pngBytes)).toBe('image/png');
        expect(detectPatientDocumentMime(jpegBytes)).toBe('image/jpeg');
        expect(detectPatientDocumentMime(webpBytes)).toBe('image/webp');

        const enc = new TextEncoder();
        expect(
            detectPatientDocumentMime(
                enc.encode('<svg><script>alert(1)</script></svg>'),
            ),
        ).toBeNull();
        expect(
            detectPatientDocumentMime(
                enc.encode('<!doctype html><script>alert(1)</script>'),
            ),
        ).toBeNull();
        expect(
            detectPatientDocumentMime(enc.encode('#!/bin/sh\necho pwn')),
        ).toBeNull();
        expect(
            detectPatientDocumentMime(enc.encode('<?xml version="1.0"?><x/>')),
        ).toBeNull();
        expect(
            detectPatientDocumentMime(
                Uint8Array.from([0x50, 0x4b, 0x03, 0x04]),
            ),
        ).toBeNull();
        expect(
            detectPatientDocumentMime(
                Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]),
            ),
        ).toBeNull();
        expect(detectPatientDocumentMime(enc.encode('  %PDF-1.4'))).toBeNull();
    });

    test('sanitizeFilename strips paths, controls, bidi overrides, user extension, and clamps length', () => {
        expect(
            sanitizeFilename(
                'C:\\fakepath\\../../evil\u202Egpj\x00.exe',
                'image/png',
            ),
        ).toBe('evilgpj.png');
        expect(sanitizeFilename('KTP Pasien (Final).JPG', 'image/jpeg')).toBe(
            'KTP_Pasien_Final.jpg',
        );
        expect(sanitizeFilename('../../.htaccess', 'application/pdf')).toBe(
            'dokumen.pdf',
        );
        expect(sanitizeFilename(`${'a'.repeat(150)}.webp`, 'image/webp')).toBe(
            `${'a'.repeat(100)}.webp`,
        );
    });
});

// Dokumen pasien: unggah dengan pemeriksaan magic bytes dan batas ukuran, daftar tanpa isi bytea, pratinjau/unduh
// terisolasi, batas PatientSharing, dan hapus lunak berversi. Butuh PostgreSQL yang sudah dimigrasi.
describe.skipIf(!process.env.DB_HOST)('patient document routes', () => {
    if (!process.env.DB_HOST) return;
    const { config, pool, browser, close } = operationsTestApp();
    const realtime = new RealtimeHub(pool);
    const handler = new OpenAPIHandler(patientDocumentRoutes(), {
        customErrorResponseBodyEncoder: (error): unknown =>
            error.data ?? { message: error.message },
    });

    afterAll(async () => {
        await realtime.close();
        await close();
    });

    async function callRoute(
        sessionBrowser: Browser,
        method: string,
        path: string,
        options: {
            body?: unknown;
            multipart?: FormData;
            headers?: Record<string, string>;
        } = {},
    ): Promise<Response> {
        const xsrf = sessionBrowser.cookies.get('XSRF-TOKEN');
        const request = new Request(`http://localhost${path}`, {
            method,
            headers: {
                accept: 'application/json',
                ...(options.body === undefined ||
                options.multipart !== undefined
                    ? {}
                    : { 'content-type': 'application/json' }),
                ...(sessionBrowser.cookies.size
                    ? {
                          cookie: [...sessionBrowser.cookies]
                              .map(([name, value]) => `${name}=${value}`)
                              .join('; '),
                      }
                    : {}),
                ...(xsrf && method !== 'GET'
                    ? { 'x-xsrf-token': decodeURIComponent(xsrf) }
                    : {}),
                ...options.headers,
            },
            body:
                options.multipart ??
                (options.body === undefined
                    ? undefined
                    : JSON.stringify(options.body)),
        });
        const connection = await pool.reserve();
        const db = new Database(connection, undefined, crypto.randomUUID());
        let response: Response;
        try {
            const session = await Session.open(
                db,
                config,
                request,
                '127.0.0.1',
                null,
                null,
            );
            const context: Context = {
                db,
                referenceDb: db,
                session,
                sso: null,
                renderer: null,
                urlToken: createUrlTokenCodec(config.key),
                realtime,
                request,
                errorHeaders: {},
            };
            const result = await handler.handle(request, { context });
            response =
                result.response ??
                Response.json({ message: 'Not Found' }, { status: 404 });
            for (const [name, value] of Object.entries({
                ...session.responseHeaders,
                ...context.errorHeaders,
            }))
                response.headers.set(name, value);
            await session.save();
        } finally {
            await db.actor(null);
            connection.release();
        }
        return response;
    }

    const docsPath = (patientId: string) =>
        `${api}/patients/${patientId}/documents`;

    let clinic: Clinic;
    let visitId: string;
    let reader: Browser;
    let examManager: Browser;
    let noAccessUser: Browser;
    let otherUnitUser: Browser;
    let otherTenantUser: Browser;

    beforeAll(async () => {
        clinic = await createClinic(pool, browser, 'Klinik Uji Dokumen Pasien');
        visitId = (await clinic.visit()).visitId;

        reader = await login(pool, browser, clinic.tenantId, [
            'healthcare.examination.inquire',
        ]);
        examManager = await login(pool, browser, clinic.tenantId, [
            'healthcare.examination.manage',
        ]);
        noAccessUser = await login(pool, browser, clinic.tenantId, [
            'healthcare.service-setup.manage',
        ]);

        // Pasien utama didaftarkan di `clinic.unit`. Buat hierarki "Tidak sharing master pasien" agar `clinic.otherUnit`
        // berada di kelompok berbeda dan tidak melihat pasien `clinic.unit`.
        const hierarchy = await json<{
            savedHierarchy: { versions: { id: string }[] };
        }>(
            await clinic.admin.post(
                '/api/v1/settings/organization/hierarchies',
                {
                    name: 'Isolasi Unit Uji Dokumen',
                    purpose_codes: ['healthcare.patient-sharing'],
                    root_organization_id: clinic.legalEntityId,
                    effective_from: '2026-01-01',
                },
            ),
            200,
        );
        const hierarchyVersionId = hierarchy.savedHierarchy.versions[0]!.id;
        const rowVersion = async () => {
            const [row] = await pool.unsafe<{ version: number }[]>(
                `select h.version from organization_hierarchies h
                 join organization_hierarchy_versions v on v.hierarchy_id = h.id
                 where v.id = $1`,
                [hierarchyVersionId],
            );
            return Number(row!.version);
        };
        for (const unitId of [clinic.unit, clinic.otherUnit]) {
            await json(
                await clinic.admin.post(
                    `/api/v1/settings/organization/hierarchy-versions/${hierarchyVersionId}/placements`,
                    {
                        version: await rowVersion(),
                        organization_id: unitId,
                        parent_organization_id: clinic.legalEntityId,
                    },
                ),
                200,
            );
        }
        await json(
            await clinic.admin.post(
                `/api/v1/settings/organization/hierarchy-versions/${hierarchyVersionId}/publish`,
                { version: await rowVersion() },
            ),
            200,
        );
        otherUnitUser = await login(
            pool,
            browser,
            clinic.tenantId,
            ['healthcare.patient.manage'],
            { legalEntityId: clinic.legalEntityId, unitId: clinic.otherUnit },
        );

        const otherTenantId = await createTenant(pool, 'Klinik Tenant Lain');
        otherTenantUser = await login(pool, browser, otherTenantId, [
            'healthcare.patient.manage',
        ]);
    });

    test('supports uploading PDF, PNG, JPEG, and WEBP with magic-byte detection, listing without isi, and inline/attachment file serving', async () => {
        const samples = [
            {
                bytes: pdfBytes,
                rawName: 'Hasil Lab (1).exe',
                spoofedType: 'application/octet-stream',
                expectedMime: 'application/pdf',
                expectedName: 'Hasil_Lab_1.pdf',
                category: 'Hasil Lab',
                documentName: 'Hasil Darah Lengkap',
                registrationId: visitId,
            },
            {
                bytes: pngBytes,
                rawName: 'C:\\fakepath\\foto_ktp.html',
                spoofedType: 'text/html',
                expectedMime: 'image/png',
                expectedName: 'foto_ktp.png',
                category: 'KTP',
                documentName: 'Foto KTP Pasien',
            },
            {
                bytes: jpegBytes,
                rawName: '../../rujukan.svg',
                spoofedType: 'image/svg+xml',
                expectedMime: 'image/jpeg',
                expectedName: 'rujukan.jpg',
                category: 'Surat Rujukan',
                documentName: 'Surat Rujukan FKTP',
            },
            {
                bytes: webpBytes,
                rawName: 'radiologi\u202E.zip',
                spoofedType: 'application/zip',
                expectedMime: 'image/webp',
                expectedName: 'radiologi.webp',
                category: 'Radiologi',
                documentName: 'Rontgen Thorax',
            },
        ];

        const uploadedIds: string[] = [];
        for (const sample of samples) {
            const response = await callRoute(
                examManager,
                'POST',
                docsPath(clinic.patientId),
                {
                    multipart: makeForm({
                        file: new File([sample.bytes], sample.rawName, {
                            type: sample.spoofedType,
                        }),
                        category: sample.category,
                        document_name: sample.documentName,
                        registration_id: sample.registrationId,
                    }),
                },
            );
            const created = await json<{ data: DocumentRow }>(response, 201);
            expect(created.data.patient_id).toBe(clinic.patientId);
            expect(created.data.registration_id).toBe(
                sample.registrationId ?? null,
            );
            expect(created.data.category).toBe(sample.category);
            expect(created.data.document_name).toBe(sample.documentName);
            expect(created.data.file_name).toBe(sample.expectedName);
            expect(created.data.mime_type).toBe(sample.expectedMime);
            expect(created.data.size_bytes).toBe(sample.bytes.byteLength);
            expect(created.data.sha256).toBe(sha256Hex(sample.bytes));
            expect(created.data.version).toBe(1);
            expect(created.data.view_url).toBe(
                `${docsPath(clinic.patientId)}/${created.data.id}/file`,
            );
            expect(created.data.download_url).toBe(
                `${docsPath(clinic.patientId)}/${created.data.id}/file?download=1`,
            );
            expect(Reflect.get(created.data, 'isi')).toBeUndefined();
            uploadedIds.push(created.data.id);
        }

        const listedPage1 = await json<DocumentListResponse>(
            await callRoute(
                reader,
                'GET',
                `${docsPath(clinic.patientId)}?page=1&per_page=2`,
            ),
            200,
        );
        expect(listedPage1.total).toBe(4);
        expect(listedPage1.page).toBe(1);
        expect(listedPage1.per_page).toBe(2);
        expect(listedPage1.total_pages).toBe(2);
        expect(listedPage1.data.map((row) => row.id)).toEqual(
            uploadedIds.slice(0, 2),
        );
        expect(Reflect.get(listedPage1.data[0]!, 'isi')).toBeUndefined();

        const listedPage2 = await json<DocumentListResponse>(
            await callRoute(
                reader,
                'GET',
                `${docsPath(clinic.patientId)}?page=2&per_page=2`,
            ),
            200,
        );
        expect(listedPage2.data.map((row) => row.id)).toEqual(
            uploadedIds.slice(2, 4),
        );

        const inlineRes = await callRoute(
            reader,
            'GET',
            listedPage1.data[0]!.view_url,
        );
        expect(inlineRes.status).toBe(200);
        expect(inlineRes.headers.get('content-type')).toBe('application/pdf');
        expect(inlineRes.headers.get('x-content-type-options')).toBe('nosniff');
        expect(inlineRes.headers.get('content-security-policy')).toBe(
            "default-src 'none'; sandbox",
        );
        expect(inlineRes.headers.get('cache-control')).toBe(
            'private, no-store',
        );
        expect(inlineRes.headers.get('content-disposition')).toStartWith(
            'inline; filename="Hasil_Lab_1.pdf"',
        );
        expect(new Uint8Array(await inlineRes.arrayBuffer())).toEqual(pdfBytes);

        const attachmentRes = await callRoute(
            reader,
            'GET',
            listedPage1.data[1]!.download_url,
        );
        expect(attachmentRes.status).toBe(200);
        expect(attachmentRes.headers.get('content-type')).toBe('image/png');
        expect(attachmentRes.headers.get('content-disposition')).toStartWith(
            'attachment; filename="foto_ktp.png"',
        );
        expect(new Uint8Array(await attachmentRes.arrayBuffer())).toEqual(
            pngBytes,
        );
    });

    test('rejects dangerous payloads even when renamed and spoofed, and rejects oversized or spoofed-size streams', async () => {
        const dangerous = [
            {
                name: 'evil.pdf',
                type: 'application/pdf',
                content:
                    '<svg onload="alert(1)"><script>alert(1)</script></svg>',
            },
            {
                name: 'evil.png',
                type: 'image/png',
                content:
                    '<!doctype html><html><script>alert(1)</script></html>',
            },
            {
                name: 'script.jpg',
                type: 'image/jpeg',
                content: '#!/bin/bash\nid',
            },
            {
                name: 'poly.pdf',
                type: 'application/pdf',
                content: '<?xml version="1.0"?><root/>',
            },
            {
                name: 'archive.webp',
                type: 'image/webp',
                content: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
            },
            {
                name: 'binary.pdf',
                type: 'application/pdf',
                content: Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03]),
            },
        ];

        for (const payload of dangerous) {
            const errors = await refused(
                await callRoute(
                    clinic.admin,
                    'POST',
                    docsPath(clinic.patientId),
                    {
                        multipart: makeForm({
                            file: new File([payload.content], payload.name, {
                                type: payload.type,
                            }),
                            category: 'Lainnya',
                            document_name: 'Dokumen Uji',
                        }),
                    },
                ),
            );
            expect(errors.file).toBeDefined();
        }

        const emptyErrors = await refused(
            await callRoute(clinic.admin, 'POST', docsPath(clinic.patientId), {
                multipart: makeForm({
                    file: new File([], 'kosong.pdf', {
                        type: 'application/pdf',
                    }),
                    category: 'Lainnya',
                    document_name: 'Dokumen Kosong',
                }),
            }),
        );
        expect(emptyErrors.file).toBeDefined();

        const oversized = new Uint8Array(maxPatientDocumentBytes + 1);
        oversized.set(pdfBytes, 0);
        const oversizedErrors = await refused(
            await callRoute(clinic.admin, 'POST', docsPath(clinic.patientId), {
                multipart: makeForm({
                    file: new File([oversized], 'terlalu-besar.pdf', {
                        type: 'application/pdf',
                    }),
                    category: 'Lainnya',
                    document_name: 'Dokumen Besar',
                }),
            }),
        );
        expect(oversizedErrors.file).toBeDefined();

        // Uji perlindungan terhadap Blob.size palsu: laporkan size kecil (100 byte) namun stream mengirim > 5 MB.
        let cancelled = false;
        let chunksRead = 0;
        const spoofedBlob = new Blob([pdfBytes], { type: 'application/pdf' });
        Object.defineProperty(spoofedBlob, 'size', { value: 100 });
        Object.defineProperty(spoofedBlob, 'stream', {
            value: () =>
                new ReadableStream<Uint8Array>({
                    pull(controller) {
                        chunksRead += 1;
                        const chunk = new Uint8Array(1024 * 1024);
                        if (chunksRead === 1) chunk.set(pdfBytes, 0);
                        controller.enqueue(chunk);
                    },
                    cancel() {
                        cancelled = true;
                    },
                }),
        });
        const connection = await pool.reserve();
        const db = new Database(connection, undefined, crypto.randomUUID());
        try {
            const service = new PatientDocuments(db, {
                tenantId: clinic.tenantId,
                membershipId: Bun.randomUUIDv7(),
                userId: Bun.randomUUIDv7(),
                legalEntityId: clinic.legalEntityId,
                orgUnitId: clinic.unit,
                permissions: new Set(['healthcare.examination.manage']),
                policy: { kind: 'all' },
                moduleId: 'healthcare',
            } as unknown as ConstructorParameters<typeof PatientDocuments>[1]);
            await expect(
                service.upload(clinic.patientId, {
                    file: spoofedBlob,
                    category: 'Lainnya',
                    document_name: 'Stream Bom',
                }),
            ).rejects.toMatchObject({ status: 422 });
            expect(cancelled).toBe(true);
            expect(chunksRead).toBe(6);
        } finally {
            connection.release();
        }
    });

    test('validates metadata, pagination bounds, registration ownership, and refuses corrupted DB bytes on serve', async () => {
        const invalidMeta = await refused(
            await callRoute(clinic.admin, 'POST', docsPath(clinic.patientId), {
                multipart: makeForm({
                    file: new File([pngBytes], 'ok.png', { type: 'image/png' }),
                    category: 'KTP\r\nInjected',
                    document_name: '   ',
                    registration_id: 'bukan-uuid',
                }),
            }),
        );
        expect(Object.keys(invalidMeta).sort()).toEqual([
            'category',
            'document_name',
            'registration_id',
        ]);

        const wrongPatientReg = await refused(
            await callRoute(clinic.admin, 'POST', docsPath(clinic.patientId), {
                multipart: makeForm({
                    file: new File([pngBytes], 'ok.png', { type: 'image/png' }),
                    category: 'KTP',
                    document_name: 'KTP Uji',
                    registration_id: Bun.randomUUIDv7(),
                }),
            }),
        );
        expect(Object.keys(wrongPatientReg)).toEqual(['registration_id']);

        const badPage = await refused(
            await callRoute(
                reader,
                'GET',
                `${docsPath(clinic.patientId)}?page=0&per_page=21`,
            ),
        );
        expect(Object.keys(badPage).sort()).toEqual(['page', 'per_page']);

        // Simulasikan baris DB yang isinya rusak / bukan magic bytes sah: endpoint file harus menolak melayani.
        const corruptedId = Bun.randomUUIDv7();
        await pool.unsafe(
            `insert into sim_m_pasien_dokumen
             (id, tenant_id, pasien_id, kategori, nama_dokumen, nama_file, mime_type, ukuran_byte, sha256, isi)
             values ($1, $2, $3, 'Lainnya', 'Korup', 'korup.png', 'image/png', 10, $4, $5)`,
            [
                corruptedId,
                clinic.tenantId,
                clinic.patientId,
                '0'.repeat(64),
                new TextEncoder().encode('<svg/>'),
            ],
        );
        const servedCorrupt = await callRoute(
            reader,
            'GET',
            `${docsPath(clinic.patientId)}/${corruptedId}/file`,
        );
        expect(servedCorrupt.status).toBe(404);
    });

    test('enforces read/manage permissions, PatientSharing unit isolation, tenant boundary, ps_ token, and versioned soft delete', async () => {
        const uploaded = await json<{ data: DocumentRow }>(
            await callRoute(clinic.admin, 'POST', docsPath(clinic.patientId), {
                multipart: makeForm({
                    file: new File([pngBytes], 'izin.png', {
                        type: 'image/png',
                    }),
                    category: 'BPJS',
                    document_name: 'Kartu BPJS',
                }),
            }),
            201,
        );
        const docId = uploaded.data.id;

        // Pembaca hanya bisa list & unduh, tidak bisa unggah atau hapus.
        expect(
            (
                await callRoute(reader, 'POST', docsPath(clinic.patientId), {
                    multipart: makeForm({
                        file: new File([pngBytes], 'x.png', {
                            type: 'image/png',
                        }),
                        category: 'KTP',
                        document_name: 'X',
                    }),
                })
            ).status,
        ).toBe(403);
        expect(
            (
                await callRoute(
                    reader,
                    'DELETE',
                    `${docsPath(clinic.patientId)}/${docId}`,
                    { body: { version: uploaded.data.version } },
                )
            ).status,
        ).toBe(403);

        // Pengguna tanpa izin pasien/pemeriksaan ditolak 403.
        expect(
            (await callRoute(noAccessUser, 'GET', docsPath(clinic.patientId)))
                .status,
        ).toBe(403);

        // Unit lain pada hierarki "Tidak sharing master pasien" dan tenant lain mendapat 404.
        for (const isolated of [otherUnitUser, otherTenantUser]) {
            expect(
                (await callRoute(isolated, 'GET', docsPath(clinic.patientId)))
                    .status,
            ).toBe(404);
            expect(
                (
                    await callRoute(
                        isolated,
                        'GET',
                        `${docsPath(clinic.patientId)}/${docId}/file`,
                    )
                ).status,
            ).toBe(404);
            expect(
                (
                    await callRoute(
                        isolated,
                        'POST',
                        docsPath(clinic.patientId),
                        {
                            multipart: makeForm({
                                file: new File([pngBytes], 'x.png', {
                                    type: 'image/png',
                                }),
                                category: 'KTP',
                                document_name: 'X',
                            }),
                        },
                    )
                ).status,
            ).toBe(404);
            expect(
                (
                    await callRoute(
                        isolated,
                        'DELETE',
                        `${docsPath(clinic.patientId)}/${docId}`,
                        { body: { version: uploaded.data.version } },
                    )
                ).status,
            ).toBe(404);
        }

        // Token ps_ yang sah diterima; token ps_ atau id tidak sah ditolak 404.
        const token = createUrlTokenCodec(config.key).encode({
            tenantId: clinic.tenantId,
            resource: 'patient',
            id: clinic.patientId,
        });
        expect((await callRoute(reader, 'GET', docsPath(token))).status).toBe(
            200,
        );
        expect(
            (await callRoute(reader, 'GET', docsPath('ps_invalid'))).status,
        ).toBe(404);

        // Hapus tanpa version -> 428; hapus dengan version usang -> 409; hapus dengan version tepat -> 204.
        expect(
            (
                await callRoute(
                    examManager,
                    'DELETE',
                    `${docsPath(clinic.patientId)}/${docId}`,
                )
            ).status,
        ).toBe(428);

        expect(
            (
                await callRoute(
                    examManager,
                    'DELETE',
                    `${docsPath(clinic.patientId)}/${docId}`,
                    { body: { version: uploaded.data.version + 99 } },
                )
            ).status,
        ).toBe(409);

        expect(
            (
                await callRoute(
                    examManager,
                    'DELETE',
                    `${docsPath(clinic.patientId)}/${docId}`,
                    { body: { version: uploaded.data.version } },
                )
            ).status,
        ).toBe(204);

        expect(
            (
                await callRoute(
                    reader,
                    'GET',
                    `${docsPath(clinic.patientId)}/${docId}/file`,
                )
            ).status,
        ).toBe(404);
        const afterDelete = await json<DocumentListResponse>(
            await callRoute(
                reader,
                'GET',
                `${docsPath(clinic.patientId)}?per_page=20`,
            ),
            200,
        );
        expect(afterDelete.data.some((row) => row.id === docId)).toBe(false);
    });

    test('stores and serves documents through external S3-compatible storage when S3_* is configured on main router', async () => {
        const previousNoProxy = process.env.NO_PROXY;
        const previousLowerNoProxy = process.env.no_proxy;
        process.env.NO_PROXY = '127.0.0.1,localhost';
        process.env.no_proxy = '127.0.0.1,localhost';

        const bucketObjects = new Map<
            string,
            { bytes: Uint8Array; contentType: string | null }
        >();
        const mockS3 = Bun.serve({
            port: 0,
            async fetch(request) {
                const path = new URL(request.url).pathname;
                if (request.method === 'PUT') {
                    bucketObjects.set(path, {
                        bytes: new Uint8Array(await request.arrayBuffer()),
                        contentType: request.headers.get('content-type'),
                    });
                    return new Response(null, {
                        status: 200,
                        headers: { etag: '"s3-doc-etag"' },
                    });
                }
                if (request.method === 'HEAD') {
                    return new Response(null, {
                        status: bucketObjects.has(path) ? 200 : 404,
                    });
                }
                if (request.method === 'GET') {
                    const object = bucketObjects.get(path);
                    if (!object) {
                        return new Response(
                            '<Error><Code>NoSuchKey</Code></Error>',
                            {
                                status: 404,
                                headers: { 'content-type': 'application/xml' },
                            },
                        );
                    }
                    return new Response(Uint8Array.from(object.bytes), {
                        status: 200,
                        headers: {
                            'content-type':
                                object.contentType ??
                                'application/octet-stream',
                        },
                    });
                }
                if (request.method === 'DELETE') {
                    bucketObjects.delete(path);
                    return new Response(null, { status: 204 });
                }
                return new Response(null, { status: 405 });
            },
        });

        const s3App = operationsTestApp({
            STORAGE_DRIVER: 's3',
            S3_ENDPOINT: `http://127.0.0.1:${mockS3.port}`,
            S3_REGION: 'auto',
            S3_BUCKET: 'clinic-docs',
            S3_ACCESS_KEY_ID: 'clinic-access',
            S3_SECRET_ACCESS_KEY: 'clinic-secret',
            S3_PREFIX: 'onprem-clinic',
            S3_VIRTUAL_HOSTED_STYLE: 'false',
        });

        try {
            const s3Clinic = await createClinic(
                s3App.pool,
                s3App.browser,
                'Klinik Uji S3 Storage',
            );
            const invalidRes = await s3Clinic.admin.request(
                'POST',
                docsPath(s3Clinic.patientId),
                {
                    multipart: makeForm({
                        file: new File(
                            ['<svg onload="alert(1)"></svg>'],
                            'bad.pdf',
                            { type: 'application/pdf' },
                        ),
                        category: 'Lainnya',
                        document_name: 'SVG Menyamar',
                    }),
                },
            );
            expect(invalidRes.status).toBe(422);
            expect(bucketObjects.size).toBe(0);

            const s3PdfBytes = new TextEncoder().encode(
                '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n',
            );
            const uploadRes = await s3Clinic.admin.request(
                'POST',
                docsPath(s3Clinic.patientId),
                {
                    multipart: makeForm({
                        file: new File([s3PdfBytes], 'rujukan-luar.pdf', {
                            type: 'application/pdf',
                        }),
                        category: 'Surat Rujukan',
                        document_name: 'Rujukan RS Eksternal',
                    }),
                },
            );
            const uploaded = await json<{ data: DocumentRow }>(uploadRes, 201);
            expect(
                Reflect.get(uploaded.data, 'storage_driver'),
            ).toBeUndefined();
            expect(
                Reflect.get(uploaded.data, 'storage_bucket'),
            ).toBeUndefined();
            expect(Reflect.get(uploaded.data, 'storage_key')).toBeUndefined();
            expect(bucketObjects.size).toBe(1);

            const expectedBucketPath = `/clinic-docs/onprem-clinic/${s3Clinic.tenantId}/patients/${s3Clinic.patientId}/documents/${uploaded.data.id}.pdf`;
            expect(bucketObjects.get(expectedBucketPath)?.bytes).toEqual(
                s3PdfBytes,
            );
            expect(bucketObjects.get(expectedBucketPath)?.contentType).toBe(
                'application/pdf',
            );

            const dbRow = await s3App.pool.unsafe(
                'select storage_driver, storage_bucket, storage_key, isi from sim_m_pasien_dokumen where id = $1',
                [uploaded.data.id],
            );
            expect(dbRow[0]).toMatchObject({
                storage_driver: 's3',
                storage_bucket: 'clinic-docs',
                storage_key: `onprem-clinic/${s3Clinic.tenantId}/patients/${s3Clinic.patientId}/documents/${uploaded.data.id}.pdf`,
                isi: null,
            });

            const fetched = await s3Clinic.admin.get(uploaded.data.view_url);
            expect(fetched.status).toBe(200);
            expect(fetched.headers.get('content-type')).toBe('application/pdf');
            expect(fetched.headers.get('x-content-type-options')).toBe(
                'nosniff',
            );
            expect(fetched.headers.get('content-security-policy')).toBe(
                "default-src 'none'; sandbox",
            );
            expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(
                s3PdfBytes,
            );
        } finally {
            await s3App.close();
            mockS3.stop(true);
            if (previousNoProxy === undefined) delete process.env.NO_PROXY;
            else process.env.NO_PROXY = previousNoProxy;
            if (previousLowerNoProxy === undefined) delete process.env.no_proxy;
            else process.env.no_proxy = previousLowerNoProxy;
        }
    });
});
