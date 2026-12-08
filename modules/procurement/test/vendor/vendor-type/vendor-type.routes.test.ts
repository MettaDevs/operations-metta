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

type VendorType = {
    id: string;
    code: string;
    name: string;
    description: string | null;
    is_active: boolean;
    version: number;
};

const api = '/api/modules/procurement/v1';

// Master jenis vendor: dibuat, diubah, kode unik per tenant tanpa membedakan huruf besar, versi basi ditolak,
// hapus lunak lalu kodenya boleh dipakai lagi, filter status, izin, dan batas tenant. Butuh PostgreSQL yang sudah
// dimigrasi; dilewati bila DB_HOST kosong.
describe.skipIf(!process.env.DB_HOST)('vendor type master', () => {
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
            await json<{ data: VendorType[] }>(
                await as.get(`${api}/vendor-types?${query}`),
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
        tenantId = await createTenant(pool, 'Klinik Uji Jenis Vendor');
        await entitle(pool, tenantId, 'procurement');
        await recordInstallation(pool, tenantId, 'procurement');
        admin = await member(tenantId, [
            'core.organization.manage',
            'procurement.setup.manage',
        ]);
        await json(
            await admin.post('/api/v1/organizations', {
                classification: 'legal_entity',
                name: 'PT Klinik Uji Jenis Vendor',
                company_code: `JV${Date.now() % 100000}`,
                country_code: 'ID',
            }),
            201,
        );
    }, 60_000);

    test('a new tenant starts without vendor types', async () => {
        expect(await list(admin)).toEqual([]);
    });

    test('a vendorType is created and changed, codes stay unique, and stale versions are refused', async () => {
        const created = (
            await json<{ data: VendorType }>(
                await admin.post(`${api}/vendor-types`, {
                    code: ' SUP ',
                    name: ' Supplier ',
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
        ]).toEqual(['SUP', 'Supplier', null, true]);

        expect(
            (
                await json<{ errors: Record<string, string[]> }>(
                    await admin.post(`${api}/vendor-types`, {
                        code: 'sup',
                        name: 'Lain',
                    }),
                    422,
                )
            ).errors,
        ).toEqual({ code: ['Kode ini sudah dipakai jenis vendor lain.'] });
        expect(
            (
                await json<{ errors: Record<string, string[]> }>(
                    await admin.post(`${api}/vendor-types`, {
                        code: '',
                        name: '',
                    }),
                    422,
                )
            ).errors,
        ).toEqual({
            code: ['Isi kode jenis vendor.'],
            name: ['Isi nama jenis vendor.'],
        });

        const changed = (
            await json<{ data: VendorType }>(
                await admin.patch(`${api}/vendor-types/${created.id}`, {
                    code: 'SUP',
                    name: 'Supplier',
                    description: 'Pemasok barang langsung dari produsen.',
                    is_active: false,
                    version: created.version,
                }),
                200,
            )
        ).data;
        expect([changed.description, changed.is_active]).toEqual([
            'Pemasok barang langsung dari produsen.',
            false,
        ]);
        expect(
            (
                await admin.patch(`${api}/vendor-types/${created.id}`, {
                    code: 'SUP',
                    name: 'Supplier',
                    version: created.version,
                })
            ).status,
        ).toBe(409);
    });

    test('the status filter and search narrow the list', async () => {
        await json(
            await admin.post(`${api}/vendor-types`, {
                code: 'DST',
                name: 'Distributor',
            }),
            201,
        );
        expect(
            (await list(admin, 'status=active')).map((row) => row.code),
        ).toEqual(['DST']);
        expect(
            (await list(admin, 'status=inactive')).map((row) => row.code),
        ).toEqual(['SUP']);
        expect(
            (await list(admin, 'q=distributor')).map((row) => row.code),
        ).toEqual(['DST']);
    });

    test('a deleted vendorType is archived and its code can be used again', async () => {
        const distributor = (await list(admin, 'q=DST'))[0]!;
        expect(
            (
                await admin.delete(`${api}/vendor-types/${distributor.id}`, {
                    version: distributor.version,
                })
            ).status,
        ).toBe(204);
        const [row] = await pool.unsafe<{ archived: boolean }[]>(
            'select deleted_at is not null as archived from pgd_m_jenis_vendor where id = $1',
            [distributor.id],
        );
        expect(row?.archived).toBe(true);
        expect((await list(admin)).map((item) => item.code)).toEqual(['SUP']);
        await json(
            await admin.post(`${api}/vendor-types`, {
                code: 'DST',
                name: 'Distributor',
            }),
            201,
        );
    });

    test('a viewer reads vendor types but cannot change them, and another tenant has its own list', async () => {
        const viewer = await member(tenantId, ['procurement.setup.inquire']);
        const vendorTypes = await list(viewer);
        expect(vendorTypes.map((row) => row.code)).toEqual(['DST', 'SUP']);
        const metadata = await json<{
            permissions: { create: boolean; update: boolean; delete: boolean };
        }>(await viewer.get(`${api}/vendor-types/metadata`), 200);
        expect(metadata.permissions).toEqual({
            create: false,
            update: false,
            delete: false,
        });
        expect(
            (
                await viewer.post(`${api}/vendor-types`, {
                    code: 'X',
                    name: 'X',
                })
            ).status,
        ).toBe(403);

        const otherTenant = await createTenant(
            pool,
            'Klinik Jenis Vendor Lain',
        );
        await entitle(pool, otherTenant, 'procurement');
        await recordInstallation(pool, otherTenant, 'procurement');
        const outsider = await member(otherTenant, [
            'procurement.setup.manage',
        ]);
        expect(await list(outsider)).toEqual([]);
        expect(
            (
                await outsider.patch(
                    `${api}/vendor-types/${vendorTypes[0]!.id}`,
                    {
                        code: 'SUP',
                        name: 'Diambil',
                        version: vendorTypes[0]!.version,
                    },
                )
            ).status,
        ).toBe(404);
    });
});
