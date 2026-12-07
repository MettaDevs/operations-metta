import { z } from 'zod';
import { failOn, isRecord, laravelBody } from '../http/index.ts';

// Batas data satu penugasan untuk satu kebijakan data. Tanpa legal entity dan organisasi berarti seluruh organisasi,
// dan itu harus dinyatakan lewat `unrestricted` supaya tidak tertukar dengan isian yang belum lengkap.
export const policyScopeSchema = z.object({
    policy_code: z.string(),
    legal_entity_id: z.string().nullable().optional(),
    organization_id: z.string().nullable().optional(),
    hierarchy_id: z.string().nullable().optional(),
    include_descendants: z.boolean(),
    unrestricted: z.boolean().optional(),
});
export const membershipInputSchema = z.object({
    version: z.union([z.number(), z.string()]).optional(),
    assignments: z
        .array(
            z.object({
                role_id: z.string(),
                policy_scopes: z.array(policyScopeSchema).optional(),
            }),
        )
        .nullable()
        .optional(),
});
export const createMemberInputSchema = z.object({
    name: z.string(),
    email: z.string(),
    password: z.string().nullable().optional(),
    assignments: membershipInputSchema.shape.assignments,
});
export type PolicyScopeInput = {
    policy_code: string;
    legal_entity_id: string | null;
    organization_id: string | null;
    hierarchy_id: string | null;
    include_descendants: boolean;
    unrestricted: boolean;
};
export type AssignmentInput = {
    role_id: string;
    policy_scopes: PolicyScopeInput[];
};
export type CreateMemberInput = {
    name: string;
    email: string;
    password: string | null;
    assignments: AssignmentInput[];
};

const text = (value: unknown) =>
    typeof value === 'string' && value !== '' ? value : null;

function parseAssignments(
    raw: unknown,
    errors: Record<string, string[]>,
): AssignmentInput[] {
    if (raw !== null && raw !== undefined && !Array.isArray(raw)) {
        errors.assignments = ['The assignments field must be an array.'];
        return [];
    }
    const items: unknown[] = Array.isArray(raw) ? raw : [];
    const roleIds = items.map((item) =>
        isRecord(item) ? item.role_id : undefined,
    );
    return items.map((item, index): AssignmentInput => {
        const record = isRecord(item) ? item : {};
        const roleId = record.role_id;
        if (typeof roleId !== 'string' || roleId === '')
            errors[`assignments.${index}.role_id`] = [
                `The assignments.${index}.role_id field is required.`,
            ];
        else if (roleIds.indexOf(roleId) !== index)
            errors[`assignments.${index}.role_id`] = [
                `The assignments.${index}.role_id field has a duplicate value.`,
            ];
        const scopes = record.policy_scopes;
        if (scopes !== null && scopes !== undefined && !Array.isArray(scopes))
            errors[`assignments.${index}.policy_scopes`] = [
                `The assignments.${index}.policy_scopes field must be an array.`,
            ];
        const list: unknown[] = Array.isArray(scopes) ? scopes : [];
        return {
            role_id: typeof roleId === 'string' ? roleId : '',
            policy_scopes: list.map((scope, position) => {
                const value = isRecord(scope) ? scope : {};
                const prefix = `assignments.${index}.policy_scopes.${position}`;
                const code = value.policy_code;
                if (typeof code !== 'string' || code === '')
                    errors[`${prefix}.policy_code`] = [
                        `The ${prefix}.policy_code field is required.`,
                    ];
                // Dihitung per code point, sama dengan mb_strlen Laravel.
                // eslint-disable-next-line @typescript-eslint/no-misused-spread
                else if ([...code].length > 160)
                    errors[`${prefix}.policy_code`] = [
                        `The ${prefix}.policy_code field must not be greater than 160 characters.`,
                    ];
                if (typeof value.include_descendants !== 'boolean')
                    errors[`${prefix}.include_descendants`] = [
                        `The ${prefix}.include_descendants field is required.`,
                    ];
                return {
                    policy_code: typeof code === 'string' ? code : '',
                    legal_entity_id: text(value.legal_entity_id),
                    organization_id: text(value.organization_id),
                    hierarchy_id: text(value.hierarchy_id),
                    include_descendants: value.include_descendants === true,
                    unrestricted: value.unrestricted === true,
                };
            }),
        };
    });
}

// MembershipRequest CoreERP: daftar penugasan lengkap yang menggantikan penugasan manual anggota itu.
export function parseMembershipInput(body: unknown): AssignmentInput[] {
    const input = laravelBody.parse(body);
    const errors: Record<string, string[]> = {};
    const assignments = parseAssignments(input.assignments, errors);
    failOn(errors);
    return assignments;
}

export function parseCreateMemberInput(body: unknown): CreateMemberInput {
    const input = laravelBody.parse(body);
    const errors: Record<string, string[]> = {};
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) errors.name = ['Nama user wajib diisi.'];
    else if ([...name].length > 255)
        errors.name = ['Nama user maksimal 255 karakter.'];

    const email =
        typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!email) errors.email = ['Email user wajib diisi.'];
    else if (!z.email().safeParse(email).success || [...email].length > 255)
        errors.email = ['Masukkan alamat email yang valid.'];

    const rawPassword =
        typeof input.password === 'string' ? input.password : '';
    let password: string | null = null;
    if (rawPassword.length > 0) {
        if (rawPassword.length < 8)
            errors.password = ['Password sementara minimal 8 karakter.'];
        else if (rawPassword.length > 255)
            errors.password = ['Password maksimal 255 karakter.'];
        else password = rawPassword;
    }

    const assignments = parseAssignments(input.assignments, errors);
    failOn(errors);
    return { name, email, password, assignments };
}
