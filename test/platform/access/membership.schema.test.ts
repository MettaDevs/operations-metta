import { describe, expect, test } from 'bun:test';
import { parseCreateMemberInput } from '../../../src/platform/access/membership.schema.ts';

describe('parseCreateMemberInput', () => {
    test('normalizes name, email, optional password, and role scopes', () => {
        const parsed = parseCreateMemberInput({
            name: '  Dr. Budi  ',
            email: '  Budi@Klinik.ID ',
            password: null,
            assignments: [
                {
                    role_id: 'role-1',
                    policy_scopes: [
                        {
                            policy_code: 'company',
                            legal_entity_id: 'le-1',
                            organization_id: null,
                            hierarchy_id: null,
                            include_descendants: false,
                            unrestricted: false,
                        },
                    ],
                },
            ],
        });
        expect(parsed).toEqual({
            name: 'Dr. Budi',
            email: 'budi@klinik.id',
            password: null,
            assignments: [
                {
                    role_id: 'role-1',
                    policy_scopes: [
                        {
                            policy_code: 'company',
                            legal_entity_id: 'le-1',
                            organization_id: null,
                            hierarchy_id: null,
                            include_descendants: false,
                            unrestricted: false,
                        },
                    ],
                },
            ],
        });
    });

    test('rejects invalid email and short temporary password', () => {
        expect(() =>
            parseCreateMemberInput({
                name: '',
                email: 'bukan-email',
                password: '123',
                assignments: [],
            }),
        ).toThrow();
    });
});
