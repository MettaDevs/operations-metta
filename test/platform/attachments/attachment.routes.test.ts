import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
    createBusiness,
    inventoryDuties,
    json,
    refused,
    type Business,
} from '../../support/inventory-fixtures.ts';
import { operationsTestApp } from '../../support/operations-app.ts';
import {
    createMember,
    grantAllOrganizations,
} from '../../support/tenant-fixtures.ts';

type Row = {
    id: string;
    line_number: number | null;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    created_by_name: string | null;
    version: number;
};
type Listed = {
    data: Row[];
    can_change: boolean;
    limits: { max_kb: number; extensions: string[] };
};

const pdf = new TextEncoder().encode('%PDF-1.4\n% lampiran uji\n%%EOF\n');
const png = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

function form(
    bytes: Uint8Array<ArrayBuffer>,
    name: string,
    extra: Record<string, string> = {},
) {
    const body = new FormData();
    body.set('file', new File([bytes], name));
    for (const [key, value] of Object.entries(extra)) body.set(key, value);
    return body;
}

// Lampiran Core pada record (Document Attachment BC), dengan vendor sebagai record pertama yang didaftarkan: hak
// mengikuti record induk, jenis berkas diperiksa dari ekstensi dan isi, arsip dengan versi, dan isi yang berubah
// tidak dikirim.
describe.skipIf(!process.env.DB_HOST)('record attachments', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);
    let business: Business;
    let path: string;

    beforeAll(async () => {
        business = await createBusiness(pool, browser, 'Klinik Uji Lampiran', [
            ...inventoryDuties,
            'core.vendor.manage',
        ]);
        const vendor = await json<{ data: { id: string } }>(
            await business.admin.post('/api/v1/purchasing/vendors', {
                name: 'PBF Berkas Lengkap',
            }),
            201,
        );
        path = `/api/v1/records/vendors/${vendor.data.id}/attachments`;
    });

    test('an uploaded file is listed with the limits from the server and comes back unchanged', async () => {
        const uploaded = await json<{ data: Row }>(
            await business.admin.upload(path, form(pdf, 'Akta Pendirian.PDF')),
            201,
        );
        expect(uploaded.data).toMatchObject({
            line_number: null,
            file_name: 'Akta Pendirian.PDF',
            mime_type: 'application/pdf',
            size_bytes: pdf.byteLength,
        });
        const listed = await json<Listed>(await business.admin.get(path), 200);
        expect(listed.can_change).toBe(true);
        expect(listed.limits).toEqual({
            max_kb: 10240,
            extensions: ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx'],
        });
        expect(listed.data.map((row) => row.id)).toContain(uploaded.data.id);

        const file = await business.admin.get(
            `${path}/${uploaded.data.id}/file?download=1`,
        );
        expect(file.status).toBe(200);
        expect(file.headers.get('content-type')).toContain('application/pdf');
        expect(file.headers.get('content-disposition')).toContain(
            'attachment;',
        );
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(pdf);

        const [stored] = await pool.unsafe<
            { data_class: string; kind: string; record_type: string }[]
        >(
            'select data_class, kind, record_type from document_attachments where id = $1',
            [uploaded.data.id],
        );
        expect(stored).toEqual({
            data_class: 'CustomerContent',
            kind: 'document',
            record_type: 'vendors',
        });
    });

    test('the type is checked from both the extension and the content', async () => {
        expect(
            (
                await refused(
                    await business.admin.upload(path, form(pdf, 'skrip.exe')),
                )
            ).file,
        ).toEqual(['Jenis berkas harus PDF, JPG, PNG, DOCX, atau XLSX.']);
        expect(
            (
                await refused(
                    await business.admin.upload(path, form(png, 'palsu.pdf')),
                )
            ).file?.[0],
        ).toContain('Isi berkas tidak cocok');
        const large = new Uint8Array(10 * 1024 * 1024 + 1);
        large.set(pdf);
        expect(
            (
                await refused(
                    await business.admin.upload(path, form(large, 'besar.pdf')),
                )
            ).file,
        ).toEqual(['Ukuran berkas paling besar 10 MB.']);
        expect(
            (
                await refused(
                    await business.admin.upload(
                        path,
                        form(pdf, 'baris.pdf', { line_number: '1' }),
                    ),
                )
            ).line_number,
        ).toEqual(['Baris dokumen tidak ditemukan.']);
    });

    test('rights follow the vendor: readers open files, only editors attach or archive', async () => {
        const uploaded = await json<{ data: Row }>(
            await business.admin.upload(path, form(png, 'npwp.png')),
            201,
        );
        const reader = await createMember(pool, business.tenantId, [
            'core.vendor.inquire',
        ]);
        await grantAllOrganizations(
            pool,
            business.tenantId,
            reader.membershipId,
        );
        const session = browser();
        await session.login(reader.email, reader.password);
        const listed = await json<Listed>(await session.get(path), 200);
        expect(listed.can_change).toBe(false);
        expect(
            (await session.get(`${path}/${uploaded.data.id}/file`)).status,
        ).toBe(200);
        expect((await session.upload(path, form(pdf, 'lain.pdf'))).status).toBe(
            403,
        );
        expect(
            (
                await session.delete(`${path}/${uploaded.data.id}`, {
                    version: uploaded.data.version,
                })
            ).status,
        ).toBe(403);

        const stranger = await createMember(pool, business.tenantId, []);
        await grantAllOrganizations(
            pool,
            business.tenantId,
            stranger.membershipId,
        );
        const outsider = browser();
        await outsider.login(stranger.email, stranger.password);
        expect((await outsider.get(path)).status).toBe(404);
    });

    test('unknown tables and records are not found', async () => {
        expect(
            (
                await business.admin.get(
                    path.replace('/records/vendors/', '/records/users/'),
                )
            ).status,
        ).toBe(404);
        expect(
            (
                await business.admin.get(
                    `/api/v1/records/vendors/${Bun.randomUUIDv7()}/attachments`,
                )
            ).status,
        ).toBe(404);
    });

    test('archiving needs the current version and keeps the stored content', async () => {
        const uploaded = await json<{ data: Row }>(
            await business.admin.upload(path, form(pdf, 'arsip.pdf')),
            201,
        );
        const target = `${path}/${uploaded.data.id}`;
        expect(
            (
                await business.admin.delete(target, {
                    version: uploaded.data.version + 1,
                })
            ).status,
        ).toBe(409);
        expect(
            (
                await business.admin.delete(target, {
                    version: uploaded.data.version,
                })
            ).status,
        ).toBe(204);
        const listed = await json<Listed>(await business.admin.get(path), 200);
        expect(listed.data.map((row) => row.id)).not.toContain(
            uploaded.data.id,
        );
        expect((await business.admin.get(`${target}/file`)).status).toBe(404);
        const [kept] = await pool.unsafe<{ count: string }[]>(
            `select count(*) from document_attachments a
             join document_attachment_contents c on c.tenant_id = a.tenant_id and c.storage_path = a.storage_path
             where a.id = $1 and a.deleted_at is not null`,
            [uploaded.data.id],
        );
        expect(kept?.count).toBe('1');
    });

    test('content that no longer matches its hash is not sent', async () => {
        const uploaded = await json<{ data: Row }>(
            await business.admin.upload(path, form(pdf, 'diubah.pdf')),
            201,
        );
        await pool.unsafe(
            `update document_attachment_contents c set isi = $2
             from document_attachments a
             where a.id = $1 and c.tenant_id = a.tenant_id and c.storage_path = a.storage_path`,
            [uploaded.data.id, Buffer.from('%PDF-1.4 diganti')],
        );
        expect(
            (await business.admin.get(`${path}/${uploaded.data.id}/file`))
                .status,
        ).toBe(409);
    });
});
