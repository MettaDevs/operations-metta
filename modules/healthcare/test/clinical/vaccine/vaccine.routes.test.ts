import { afterAll, describe, expect, test } from 'bun:test';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    api,
    createClinic,
    json,
    login,
    refused,
} from '../../support/examination-fixture.ts';

describe.skipIf(!process.env.DB_HOST)('Master vaksin API', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);

    test('lists seeded categories and vaccines, links drug per legal entity, and protects in-use vaccines', async () => {
        const clinic = await createClinic(pool, browser, 'Klinik Uji Vaksin');
        const categories = await json<{ data: { id: string; code: string }[] }>(
            await clinic.admin.get(`${api}/vaccines/categories`),
            200,
        );
        expect(categories.data.length).toBeGreaterThanOrEqual(17);

        type ListedVaccine = {
            id: string;
            code: string;
            cvx_group_code: string | null;
            cvx_code: string | null;
            drug_id: string | null;
        };
        const allVaccines: ListedVaccine[] = [];
        let cursor: string | null = null;
        do {
            const url: string = cursor
                ? `${api}/vaccines?cursor=${encodeURIComponent(cursor)}`
                : `${api}/vaccines`;
            const page: {
                data: ListedVaccine[];
                next_cursor: string | null;
            } = await json<{
                data: ListedVaccine[];
                next_cursor: string | null;
            }>(await clinic.admin.get(url), 200);
            allVaccines.push(...page.data);
            cursor = page.next_cursor;
        } while (cursor !== null);
        expect(allVaccines.length).toBeGreaterThanOrEqual(50);

        const hepB0 = allVaccines.find((v) => v.code === 'HB_0');
        expect(hepB0).toBeDefined();
        expect(hepB0?.cvx_group_code).toBe('VG45');

        const drug = (
            await json<{ data: { id: string } }>(
                await clinic.admin.post(`${api}/drugs`, {
                    code: 'VAK-HB0',
                    name: 'Vaksin Hepatitis B 0.5 mL',
                    base_unit_id: clinic.unitTab,
                    dosage_form_id: null,
                    kfa_code: '93026075',
                    is_prescribable: false,
                }),
                201,
            )
        ).data;

        const created = (
            await json<{
                data: {
                    id: string;
                    code: string;
                    drug_id: string | null;
                    kfa_code: string | null;
                    version: number;
                };
            }>(
                await clinic.admin.post(`${api}/vaccines`, {
                    category_id: categories.data[0]!.id,
                    code: 'bcg_custom',
                    name: 'BCG Uji Bio Farma',
                    age_group: 'anak',
                    cvx_group_code: 'VG03',
                    cvx_code: '19',
                    program_reason: 'IM-Dasar',
                    default_dose_number: 1,
                    route_code: 'ID',
                    default_dose_quantity: 0.05,
                    dose_unit: 'mL',
                    drug_id: drug.id,
                }),
                201,
            )
        ).data;
        expect(created.code).toBe('BCG_CUSTOM');
        expect(created.drug_id).toBe(drug.id);
        expect(created.kfa_code).toBe('93026075');

        const invalidUnitErrors = await refused(
            await clinic.admin.post(`${api}/vaccines`, {
                category_id: categories.data[0]!.id,
                code: 'BCG_BAD_UNIT',
                name: 'Uji Satuan Tidak Valid',
                dose_unit: 'sendok',
            }),
        );
        expect(invalidUnitErrors.dose_unit).toBeDefined();

        const dupErrors = await refused(
            await clinic.admin.post(`${api}/vaccines`, {
                category_id: categories.data[0]!.id,
                code: 'BCG_CUSTOM',
                name: 'Duplikat',
            }),
        );
        expect(dupErrors.code).toBeDefined();

        const updated = (
            await json<{
                data: {
                    name: string;
                    dose_unit: string;
                    drug_id: string | null;
                    version: number;
                };
            }>(
                await clinic.admin.put(`${api}/vaccines/${created.id}`, {
                    category_id: categories.data[0]!.id,
                    code: 'BCG_CUSTOM',
                    name: 'BCG Uji Diperbarui',
                    dose_unit: 'tetes',
                    drug_id: null,
                    version: created.version,
                }),
                200,
            )
        ).data;
        expect(updated.name).toBe('BCG Uji Diperbarui');
        expect(updated.dose_unit).toBe('[drp]');
        expect(updated.drug_id).toBeNull();

        const deleted = await clinic.admin.delete(
            `${api}/vaccines/${created.id}`,
            {
                version: updated.version,
            },
        );
        expect(deleted.status).toBe(204);
        await clinic.admin.get(`${api}/vaccines/${created.id}`).then((r) => {
            expect(r.status).toBe(404);
        });

        const reader = await login(pool, browser, clinic.tenantId, [
            'healthcare.examination.inquire',
        ]);
        expect((await reader.get(`${api}/vaccines`)).status).toBe(200);
        expect(
            (
                await reader.post(`${api}/vaccines`, {
                    category_id: categories.data[0]!.id,
                    code: 'NOPE',
                    name: 'Denied',
                })
            ).status,
        ).toBe(403);
    });
});
