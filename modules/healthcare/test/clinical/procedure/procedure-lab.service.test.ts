import { describe, expect, test } from 'bun:test';
import type { Database } from '@core/platform/database/index.ts';
import { ProcedureLabParameters } from '../../../src/clinical/procedure/procedure-lab.service.ts';

const dummyDb = {} as Database;

describe('ProcedureLabParameters.checked', () => {
    test('builds 3-level hierarchy using parent_client_id without code-length coupling', () => {
        const service = new ProcedureLabParameters(dummyDb, 'tenant-1');
        const errors: Record<string, string> = {};
        const checked = service.checked(
            [
                {
                    client_id: 'root',
                    code: 'HEM',
                    name: 'Hematologi',
                    result_type: 'teks',
                },
                {
                    client_id: 'child',
                    parent_client_id: 'root',
                    code: 'HB',
                    name: 'Hemoglobin',
                    unit: 'g/dL',
                    reference_value: '12.0 - 16.0',
                    result_type: 'numerik',
                    loinc_code: '718-7',
                },
                {
                    client_id: 'grandchild',
                    parent_client_id: 'child',
                    code: 'HB-SUB',
                    name: 'Sub Hemoglobin',
                    result_type: 'teks',
                },
            ],
            [],
            errors,
        );

        expect(errors).toEqual({});
        expect(checked).toHaveLength(3);
        expect(checked[0]?.level).toBe(1);
        expect(checked[0]?.parentId).toBeNull();
        expect(checked[1]?.level).toBe(2);
        expect(checked[1]?.parentId).toBe(checked[0]?.id);
        expect(checked[2]?.level).toBe(3);
        expect(checked[2]?.parentId).toBe(checked[1]?.id);
    });

    test('rejects depth greater than 3 and duplicate codes', () => {
        const service = new ProcedureLabParameters(dummyDb, 'tenant-1');
        const errors: Record<string, string> = {};
        service.checked(
            [
                { client_id: 'l1', code: 'A', name: 'L1' },
                {
                    client_id: 'l2',
                    parent_client_id: 'l1',
                    code: 'B',
                    name: 'L2',
                },
                {
                    client_id: 'l3',
                    parent_client_id: 'l2',
                    code: 'C',
                    name: 'L3',
                },
                {
                    client_id: 'l4',
                    parent_client_id: 'l3',
                    code: 'c',
                    name: 'L4',
                },
            ],
            [],
            errors,
        );

        expect(errors['lab_parameters.3.code']).toBeDefined();
        expect(errors['lab_parameters.3.parent_id']).toBeDefined();
    });
});
