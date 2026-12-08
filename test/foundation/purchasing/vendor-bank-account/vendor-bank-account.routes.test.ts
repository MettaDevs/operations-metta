import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
    createBusiness,
    inventoryDuties,
    json,
    refused,
    type Business,
} from '../../../support/inventory-fixtures.ts';
import { operationsTestApp } from '../../../support/operations-app.ts';
import {
    createMember,
    grantAllOrganizations,
} from '../../../support/tenant-fixtures.ts';

type Account = {
    id: string;
    vendor_id: string;
    code: string;
    bank_name: string;
    account_number: string;
    holder_name: string;
    is_preferred: boolean;
    version: number;
};
type Vendor = {
    id: string;
    name: string;
    preferred_bank_account: { id: string; code: string } | null;
    version: number;
};

const path = '/api/v1/purchasing/vendor-bank-accounts';
const vendors = '/api/v1/purchasing/vendors';
const duties = [...inventoryDuties, 'core.vendor.manage'];

// Rekening bank vendor (Vendor Bank Account BC): banyak rekening per vendor, kode unik per vendor, rekening utama di
// vendor yang hanya boleh rekening vendor itu sendiri, dan izin yang ikut kartu vendor.
describe.skipIf(!process.env.DB_HOST)('vendor bank accounts', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);
    let business: Business;
    let vendor: Vendor;
    let other: Vendor;

    const created = async <T>(route: string, body: Record<string, unknown>) =>
        (await json<{ data: T }>(await business.admin.post(route, body), 201))
            .data;
    const account = (vendorId: string, code: string) =>
        created<Account>(path, {
            vendor_id: vendorId,
            code,
            bank_name: 'BCA',
            account_number: `12345${code.length}`,
            holder_name: 'PT Sehat Sentosa',
        });
    const list = async (vendorId: string) =>
        (
            await json<{ data: Account[] }>(
                await business.admin.get(`${path}?vendor_id=${vendorId}`),
                200,
            )
        ).data;
    const changeVendor = (target: Vendor, body: Record<string, unknown>) =>
        business.admin.patch(`${vendors}/${target.id}`, {
            name: target.name,
            version: target.version,
            ...body,
        });

    beforeAll(async () => {
        business = await createBusiness(
            pool,
            browser,
            'Klinik Uji Rekening Vendor',
            duties,
        );
        vendor = await created<Vendor>(vendors, { name: 'PT Sehat Sentosa' });
        other = await created<Vendor>(vendors, { name: 'CV Lain' });
    });

    test('a vendor has many accounts, each code unique per vendor regardless of case, and every field required', async () => {
        const first = await account(vendor.id, 'BCA');
        expect(first).toMatchObject({
            vendor_id: vendor.id,
            code: 'BCA',
            bank_name: 'BCA',
            holder_name: 'PT Sehat Sentosa',
            is_preferred: false,
        });
        await account(vendor.id, 'MANDIRI');
        expect(
            await refused(
                await business.admin.post(path, {
                    vendor_id: vendor.id,
                    code: 'bca',
                    bank_name: 'BCA',
                    account_number: '999',
                    holder_name: 'PT Sehat Sentosa',
                }),
            ),
        ).toEqual({
            code: ['Kode ini sudah dipakai rekening lain vendor ini.'],
        });
        // Kode yang sama boleh dipakai vendor lain.
        await account(other.id, 'BCA');
        expect((await list(vendor.id)).map((row) => row.code)).toEqual([
            'BCA',
            'MANDIRI',
        ]);
        expect(
            Object.keys(
                await refused(
                    await business.admin.post(path, {
                        vendor_id: vendor.id,
                        code: ' ',
                        bank_name: '',
                        account_number: '',
                        holder_name: '',
                    }),
                ),
            ).sort(),
        ).toEqual(['account_number', 'bank_name', 'code', 'holder_name']);
    });

    test('an account cannot move to another vendor', async () => {
        const moved = await account(vendor.id, 'PINDAH');
        expect(
            Object.keys(
                await refused(
                    await business.admin.patch(`${path}/${moved.id}`, {
                        ...moved,
                        vendor_id: other.id,
                    }),
                ),
            ),
        ).toEqual(['vendor_id']);
    });

    test("the preferred account is one of the vendor's own accounts, and deleting it leaves the vendor without one", async () => {
        const preferred = await account(vendor.id, 'UTAMA');
        const [othersAccount] = await list(other.id);
        expect(
            await refused(
                await changeVendor(vendor, {
                    preferred_bank_account_id: othersAccount?.id,
                }),
            ),
        ).toEqual({
            preferred_bank_account_id: [
                'Pilih rekening utama dari rekening vendor ini.',
            ],
        });
        expect(
            Object.keys(
                await refused(
                    await business.admin.post(vendors, {
                        name: 'Vendor baru',
                        preferred_bank_account_id: preferred.id,
                    }),
                ),
            ),
        ).toEqual(['preferred_bank_account_id']);
        const saved = await json<{ data: Vendor }>(
            await changeVendor(vendor, {
                preferred_bank_account_id: preferred.id,
            }),
            200,
        );
        vendor = saved.data;
        expect(vendor.preferred_bank_account?.code).toBe('UTAMA');
        expect(
            (await list(vendor.id)).find((row) => row.is_preferred)?.code,
        ).toBe('UTAMA');
        // Kartu vendor yang tidak mengirim rekening utama tidak mengubahnya.
        vendor = (
            await json<{ data: Vendor }>(
                await business.admin.patch(`${vendors}/${vendor.id}`, {
                    name: 'PT Sehat Sentosa Abadi',
                    version: vendor.version,
                }),
                200,
            )
        ).data;
        expect(vendor.preferred_bank_account?.code).toBe('UTAMA');

        const current = (await list(vendor.id)).find(
            (row) => row.id === preferred.id,
        );
        expect(
            (
                await business.admin.delete(`${path}/${preferred.id}`, {
                    version: current?.version,
                })
            ).status,
        ).toBe(204);
        const reread = await json<{ data: Vendor[] }>(
            await business.admin.get(`${vendors}?record_id=${vendor.id}`),
            200,
        );
        expect(reread.data[0]?.preferred_bank_account).toBeNull();
        // Vendor yang tidak berubah tetap bisa disimpan dengan versi yang sama.
        expect(reread.data[0]?.version).toBe(vendor.version);
        expect(
            (await list(vendor.id)).some((row) => row.id === preferred.id),
        ).toBe(false);
    });

    test('a vendor viewer reads accounts but cannot change them, and another legal entity cannot see them', async () => {
        const viewer = await createMember(pool, business.tenantId, [
            'core.vendor.inquire',
        ]);
        await grantAllOrganizations(
            pool,
            business.tenantId,
            viewer.membershipId,
        );
        const session = browser();
        await session.login(viewer.email, viewer.password);
        const listed = await json<{ data: Account[]; can_manage: boolean }>(
            await session.get(`${path}?vendor_id=${vendor.id}`),
            200,
        );
        expect(listed.can_manage).toBe(false);
        expect(listed.data.length).toBeGreaterThan(0);
        expect(
            (
                await session.post(path, {
                    vendor_id: vendor.id,
                    code: 'LIHAT',
                    bank_name: 'BCA',
                    account_number: '1',
                    holder_name: 'X',
                })
            ).status,
        ).toBe(403);

        const elsewhere = await createBusiness(
            pool,
            browser,
            'Klinik Rekening Vendor Lain',
            duties,
        );
        expect(
            Object.keys(
                await refused(
                    await elsewhere.admin.get(`${path}?vendor_id=${vendor.id}`),
                ),
            ),
        ).toEqual(['vendor_id']);
        const [mine] = await list(vendor.id);
        expect(
            (
                await elsewhere.admin.patch(`${path}/${mine?.id}`, {
                    ...mine,
                })
            ).status,
        ).toBe(404);
    });
});
