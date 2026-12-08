import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
    operationsTestApp,
    type Browser,
} from '../../../../../test/support/operations-app.ts';
import {
    createMember,
    createTenant,
    entitle,
    grantAllOrganizations,
    recordInstallation,
} from '../../../../../test/support/tenant-fixtures.ts';

type Category = {
    id: string;
    code: string;
    name: string;
    description: string | null;
    is_active: boolean;
    version: number;
};

const api = '/api/modules/procurement/v1';

// Master kategori pengadaan: dibuat, diubah, kode unik per tenant tanpa membedakan huruf besar, versi basi ditolak,
// hapus lunak lalu kodenya boleh dipakai lagi, filter status, izin, dan batas tenant. Butuh PostgreSQL yang sudah
// dimigrasi; dilewati bila DB_HOST kosong.
describe.skipIf(!process.env.DB_HOST)('procurement category master', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    let tenantId: string;
    let admin: Browser;

    async function json<T>(response: Response, status: number): Promise<T> {
        const text = await response.text();
        if (response.status !== status)
            throw new Error(
                `Expected ${status}, got ${response.status}: ${text}`,
            );
        return JSON.parse(text) as T;
    }

    async function list(as: Browser, query = '') {
        return (
            await json<{ data: Category[] }>(
                await as.get(`${api}/procurement-categories?${query}`),
                200,
            )
        ).data;
    }

    async function member(tenant: string, duties: string[]) {
        const account = await createMember(pool, tenant, duties);
        await grantAllOrganizations(pool, tenant, account.membershipId);
        const session = browser();
        await session.login(account.email, account.password);
        return session;
    }

    beforeAll(async () => {
        tenantId = await createTenant(pool, 'Klinik Uji Pengadaan');
        await entitle(pool, tenantId, 'procurement');
        await recordInstallation(pool, tenantId, 'procurement');
        admin = await member(tenantId, [
            'core.organization.manage',
            'procurement.setup.manage',
        ]);
        await json(
            await admin.post('/api/v1/organizations', {
                classification: 'legal_entity',
                name: 'PT Klinik Uji Pengadaan',
                company_code: `KG${Date.now() % 100000}`,
                country_code: 'ID',
            }),
            201,
        );
    }, 60_000);

    test('a new tenant starts without categories', async () => {
        expect(await list(admin)).toEqual([]);
    });

    test('a category is created and changed, codes stay unique, and stale versions are refused', async () => {
        const created = (
            await json<{ data: Category }>(
                await admin.post(`${api}/procurement-categories`, {
                    code: ' BRG ',
                    name: ' Pengadaan Barang ',
                    description: '',
                }),
                201,
            )
        ).data;
        expect([
            created.code,
            created.name,
            created.description,
            created.is_active,
        ]).toEqual(['BRG', 'Pengadaan Barang', null, true]);

        expect(
            (
                await json<{ errors: Record<string, string[]> }>(
                    await admin.post(`${api}/procurement-categories`, {
                        code: 'brg',
                        name: 'Lain',
                    }),
                    422,
                )
            ).errors,
        ).toEqual({ code: ['Kode ini sudah dipakai kategori lain.'] });
        expect(
            (
                await json<{ errors: Record<string, string[]> }>(
                    await admin.post(`${api}/procurement-categories`, {
                        code: '',
                        name: '',
                    }),
                    422,
                )
            ).errors,
        ).toEqual({
            code: ['Isi kode kategori.'],
            name: ['Isi nama kategori.'],
        });

        const changed = (
            await json<{ data: Category }>(
                await admin.patch(
                    `${api}/procurement-categories/${created.id}`,
                    {
                        code: 'BRG',
                        name: 'Pengadaan Barang',
                        description: 'Obat, BMHP, dan barang habis pakai.',
                        is_active: false,
                        version: created.version,
                    },
                ),
                200,
            )
        ).data;
        expect([changed.description, changed.is_active]).toEqual([
            'Obat, BMHP, dan barang habis pakai.',
            false,
        ]);
        expect(
            (
                await admin.patch(
                    `${api}/procurement-categories/${created.id}`,
                    {
                        code: 'BRG',
                        name: 'Pengadaan Barang',
                        version: created.version,
                    },
                )
            ).status,
        ).toBe(409);
    });

    test('the status filter and search narrow the list', async () => {
        await json(
            await admin.post(`${api}/procurement-categories`, {
                code: 'JSA',
                name: 'Pengadaan Jasa',
            }),
            201,
        );
        expect(
            (await list(admin, 'status=active')).map((row) => row.code),
        ).toEqual(['JSA']);
        expect(
            (await list(admin, 'status=inactive')).map((row) => row.code),
        ).toEqual(['BRG']);
        expect((await list(admin, 'q=jasa')).map((row) => row.code)).toEqual([
            'JSA',
        ]);
    });

    test('a deleted category is archived and its code can be used again', async () => {
        const jasa = (await list(admin, 'q=JSA'))[0]!;
        expect(
            (
                await admin.delete(`${api}/procurement-categories/${jasa.id}`, {
                    version: jasa.version,
                })
            ).status,
        ).toBe(204);
        const [row] = await pool.unsafe<{ archived: boolean }[]>(
            'select deleted_at is not null as archived from pgd_m_kategori_pengadaan where id = $1',
            [jasa.id],
        );
        expect(row?.archived).toBe(true);
        expect((await list(admin)).map((item) => item.code)).toEqual(['BRG']);
        await json(
            await admin.post(`${api}/procurement-categories`, {
                code: 'JSA',
                name: 'Pengadaan Jasa',
            }),
            201,
        );
    });

    test('a viewer reads categories but cannot change them, and another tenant has its own list', async () => {
        const viewer = await member(tenantId, ['procurement.setup.inquire']);
        const categories = await list(viewer);
        expect(categories.map((row) => row.code)).toEqual(['BRG', 'JSA']);
        const metadata = await json<{
            permissions: { create: boolean; update: boolean; delete: boolean };
        }>(await viewer.get(`${api}/procurement-categories/metadata`), 200);
        expect(metadata.permissions).toEqual({
            create: false,
            update: false,
            delete: false,
        });
        expect(
            (
                await viewer.post(`${api}/procurement-categories`, {
                    code: 'X',
                    name: 'X',
                })
            ).status,
        ).toBe(403);

        const otherTenant = await createTenant(pool, 'Klinik Pengadaan Lain');
        await entitle(pool, otherTenant, 'procurement');
        await recordInstallation(pool, otherTenant, 'procurement');
        const outsider = await member(otherTenant, [
            'procurement.setup.manage',
        ]);
        expect(await list(outsider)).toEqual([]);
        expect(
            (
                await outsider.patch(
                    `${api}/procurement-categories/${categories[0]!.id}`,
                    {
                        code: 'BRG',
                        name: 'Diambil',
                        version: categories[0]!.version,
                    },
                )
            ).status,
        ).toBe(404);
    });
});
