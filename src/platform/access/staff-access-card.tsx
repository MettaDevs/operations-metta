import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FieldDescription } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { Switch } from '@operations-metta/ui/switch';
import { Label } from '@operations-metta/ui/label';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    orpc,
    type ApiBody,
} from '../shell/index.ts';

// Kartu akses satu staf: role yang dipegangnya beserta legal entity dan unit kerja tempat role itu berlaku. Bentuknya
// mengikuti kartu pengguna Business Central (User Card dengan permission set per company): satu baris per role per
// unit. Duty dan privilege tidak tampil di sini; keduanya milik layar Susun role.

export type AccessPage = ApiBody<'accessPage'>['data'];
type Member = ApiBody<'membershipShow'>['data'];
type Role = AccessPage['roles'][number];
type Organization = AccessPage['organizations'][number];
type Scope = {
    policy_code: string;
    legal_entity_id: string | null;
    organization_id: string | null;
    hierarchy_id: string | null;
    include_descendants: boolean;
    unrestricted: boolean;
};
type Assignment = {
    role_id: string;
    role_name: string;
    source: string;
    policy_scopes: Scope[];
};
type Row = {
    key: string;
    assignment: Assignment;
    limit: string;
    scopes: Scope[];
};

// Batas yang sama untuk semua kebijakan data satu role tampil sebagai satu baris.
const limitKey = (scope: Scope) =>
    scope.unrestricted
        ? 'all'
        : [
              scope.legal_entity_id ?? '',
              scope.organization_id ?? '',
              scope.include_descendants ? scope.hierarchy_id : '',
          ].join('|');

const fromMember = (member: Member): Assignment[] =>
    member.assignments.map((assignment) => ({
        role_id: assignment.role_id,
        role_name: assignment.role_name,
        source: assignment.source,
        policy_scopes: assignment.policy_scopes.map((scope) => ({
            policy_code: scope.policy_code,
            legal_entity_id: scope.legal_entity_id,
            organization_id: scope.organization_id,
            hierarchy_id: scope.hierarchy_id,
            include_descendants: scope.include_descendants,
            unrestricted: scope.unrestricted,
        })),
    }));

export function limitLabel(
    scopes: Scope[],
    role: Pick<Role, 'data_policy_codes'> | undefined,
    organizations: Map<string, Organization>,
): string {
    const first = scopes[0];
    if (!first)
        return role?.data_policy_codes.length
            ? 'Belum diatur'
            : 'Tidak dibatasi unit';
    if (first.unrestricted) return 'Seluruh organisasi';
    const names = [first.organization_id, first.legal_entity_id]
        .filter((id): id is string => id !== null)
        .map((id) => organizations.get(id)?.name ?? 'Organisasi tidak aktif');
    return (
        names.join(' — ') +
        (first.legal_entity_id && !first.organization_id
            ? ' (Semua unit)'
            : '') +
        (first.include_descendants ? ' beserta turunannya' : '')
    );
}

function AddRole({
    page,
    portalContainer,
    editingRow,
    onAdd,
    onCancel,
}: {
    page: AccessPage;
    portalContainer: React.RefObject<HTMLDivElement | null>;
    editingRow?: Row | null;
    onAdd: (role: Role, scopes: Scope[]) => void;
    onCancel: () => void;
}) {
    const initialRole = editingRow
        ? (page.roles.find((r) => r.id === editingRow.assignment.role_id) ??
          null)
        : null;
    const firstScope = editingRow?.scopes[0];
    const [role, setRole] = useState<Role | null>(initialRole);
    const [company, setCompany] = useState<Organization | null>(
        firstScope?.legal_entity_id
            ? (page.organizations.find(
                  (o) => o.id === firstScope.legal_entity_id,
              ) ?? null)
            : null,
    );
    const [unit, setUnit] = useState<Organization | null>(
        firstScope?.organization_id
            ? (page.organizations.find(
                  (o) => o.id === firstScope.organization_id,
              ) ?? null)
            : null,
    );
    const [everywhere, setEverywhere] = useState(
        firstScope?.unrestricted ?? false,
    );
    const [error, setError] = useState<string | null>(null);
    const policies = page.dataPolicies.filter((policy) =>
        role?.data_policy_codes.includes(policy.code),
    );
    const needsCompany = policies.some(
        (policy) => policy.requires_legal_entity,
    );
    const companies = page.organizations.filter(
        (item) => item.classification === 'legal_entity',
    );
    const units = page.organizations.filter(
        (item) => item.classification === 'operating_unit',
    );
    const columns = [
        {
            id: 'name',
            header: 'Nama',
            cell: (item: { name: string }) => (
                <DataTableText>{item.name}</DataTableText>
            ),
        },
    ];

    const add = () => {
        if (!role) {
            setError('Pilih role yang akan diberikan.');
            return;
        }
        if (policies.length && !everywhere) {
            if (needsCompany && !company) {
                setError('Pilih legal entity tempat role ini berlaku.');
                return;
            }
            if (!company && !unit) {
                setError(
                    'Pilih legal entity atau unit kerja, atau berlakukan di seluruh organisasi.',
                );
                return;
            }
        }
        onAdd(
            role,
            policies.map((policy) => ({
                policy_code: policy.code,
                legal_entity_id: everywhere ? null : (company?.id ?? null),
                organization_id: everywhere ? null : (unit?.id ?? null),
                hierarchy_id: null,
                include_descendants: false,
                unrestricted: everywhere,
            })),
        );
    };

    return (
        <section
            aria-label={editingRow ? 'Edit batas role' : 'Tambah role'}
            className="border-b border-border px-4 pt-3 pb-4"
        >
            <FormGrid>
                <FormControl>
                    {editingRow ? (
                        <Input label="Role" value={role?.name ?? ''} readOnly />
                    ) : (
                        <InlineLookup
                            label="Role"
                            required
                            items={page.roles}
                            value={role}
                            onValueChange={(item) => {
                                setRole(item);
                                setError(null);
                            }}
                            getItemValue={(item) => item.id}
                            getItemLabel={(item) => item.name}
                            columns={columns}
                            portalContainer={portalContainer}
                            showDetails={false}
                        />
                    )}
                </FormControl>
                {role && policies.length > 0 && (
                    <FormControl>
                        <div className="flex h-full items-center gap-2">
                            <Switch
                                id="add-role-everywhere"
                                checked={everywhere}
                                onCheckedChange={setEverywhere}
                            />
                            <Label htmlFor="add-role-everywhere">
                                Berlaku di seluruh organisasi
                            </Label>
                        </div>
                    </FormControl>
                )}
                {role && policies.length > 0 && !everywhere && (
                    <>
                        <FormControl>
                            <InlineLookup
                                label="Legal entity"
                                required={needsCompany}
                                items={companies}
                                value={company}
                                onValueChange={setCompany}
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                columns={columns}
                                portalContainer={portalContainer}
                                showDetails={false}
                            />
                        </FormControl>
                        <FormControl>
                            <InlineLookup
                                label="Unit kerja"
                                items={units}
                                value={unit}
                                onValueChange={setUnit}
                                getItemValue={(item) => item.id}
                                getItemLabel={(item) => item.name}
                                columns={columns}
                                portalContainer={portalContainer}
                                showDetails={false}
                            />
                            <FieldDescription>
                                Opsional. Kosongkan agar berlaku di semua unit
                                kerja pada legal entity ini.
                            </FieldDescription>
                        </FormControl>
                    </>
                )}
            </FormGrid>
            {role && policies.length === 0 && (
                <FieldDescription className="mt-2">
                    Role ini tidak dibatasi per unit kerja, jadi berlaku di
                    semua unit.
                </FieldDescription>
            )}
            {error && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                    {error}
                </p>
            )}
            <div className="mt-3 flex gap-1">
                <ActionButton
                    action={editingRow ? 'save' : 'add'}
                    type="button"
                    onClick={add}
                />
                <ActionButton action="cancel" onClick={onCancel} />
            </div>
        </section>
    );
}

function buildAssignmentRows(
    assignments: Assignment[],
    roles: Map<string, Role>,
    organizations: Map<string, Organization>,
): Row[] {
    return assignments.flatMap((assignment) => {
        const groups = Map.groupBy(assignment.policy_scopes, limitKey);
        const role = roles.get(assignment.role_id);
        if (!groups.size)
            return [
                {
                    key: `${assignment.role_id}:none`,
                    assignment,
                    limit: limitLabel([], role, organizations),
                    scopes: [],
                },
            ];
        return [...groups].map(([key, scopes]) => ({
            key: `${assignment.role_id}:${key}`,
            assignment,
            limit: limitLabel(scopes, role, organizations),
            scopes,
        }));
    });
}

function mergeRoleScope(
    draft: Assignment[],
    role: Role,
    scopes: Scope[],
    editingRow?: Row | null,
): { next?: Assignment[]; error?: string } {
    const existing = draft.find((assignment) => assignment.role_id === role.id);
    if (editingRow && existing) {
        const replaced = scopes.some((scope) => scope.unrestricted)
            ? scopes
            : [
                  ...existing.policy_scopes.filter(
                      (scope) =>
                          !scope.unrestricted &&
                          !editingRow.scopes.includes(scope),
                  ),
                  ...scopes,
              ];
        return {
            next: draft.map((assignment) =>
                assignment.role_id === role.id
                    ? { ...assignment, policy_scopes: replaced }
                    : assignment,
            ),
        };
    }
    const keys = new Set(existing?.policy_scopes.map(limitKey));
    if (existing && scopes.every((scope) => keys.has(limitKey(scope)))) {
        return { error: `${role.name} sudah berlaku di batas yang sama.` };
    }
    return {
        next: existing
            ? draft.map((assignment) =>
                  assignment.role_id === role.id
                      ? {
                            ...assignment,
                            // Seluruh organisasi menggantikan batas lain pada role yang sama.
                            policy_scopes: scopes.some(
                                (scope) => scope.unrestricted,
                            )
                                ? scopes
                                : [
                                      ...assignment.policy_scopes.filter(
                                          (scope) => !scope.unrestricted,
                                      ),
                                      ...scopes,
                                  ],
                        }
                      : assignment,
              )
            : [
                  ...draft,
                  {
                      role_id: role.id,
                      role_name: role.name,
                      source: 'manual',
                      policy_scopes: scopes,
                  },
              ],
    };
}

function revokeScopeRow(draft: Assignment[], row: Row): Assignment[] {
    const remaining = row.assignment.policy_scopes.filter(
        (scope) => !row.scopes.includes(scope),
    );
    return remaining.length || row.assignment.source !== 'manual'
        ? draft.map((assignment) =>
              assignment === row.assignment
                  ? { ...assignment, policy_scopes: remaining }
                  : assignment,
          )
        : draft.filter((assignment) => assignment !== row.assignment);
}

export function StaffAccessCard({
    memberId,
    page,
    busy,
    onBusyChange,
    onDirtyChange,
    onSaved,
}: {
    memberId: string;
    page: AccessPage;
    busy: boolean;
    onBusyChange: (busy: boolean) => void;
    onDirtyChange: (dirty: boolean) => void;
    onSaved: () => void;
}): ReactNode {
    const queryClient = useQueryClient();
    const contentRef = useRef<HTMLDivElement>(null);
    const query = orpc.membershipShow.queryOptions({
        input: { params: { id: memberId } },
        select: (response) => response.body.data,
    });
    const { data: member } = useSuspenseQuery(query);
    const [adding, setAdding] = useState(false);
    const [editingRow, setEditingRow] = useState<Row | null>(null);
    const [draft, setDraft] = useState<Assignment[]>(() => fromMember(member));
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const roles = useMemo(
        () => new Map(page.roles.map((role) => [role.id, role])),
        [page.roles],
    );
    const organizations = useMemo(
        () => new Map(page.organizations.map((item) => [item.id, item])),
        [page.organizations],
    );
    // Akses staf langsung terbuka untuk diubah bila pengguna berhak mengubahnya.
    const canEdit = page.canManage && member.can_edit_access;
    const rows = buildAssignmentRows(draft, roles, organizations);

    const change = (next: Assignment[]) => {
        setDraft(next);
        onDirtyChange(true);
    };

    const add = (role: Role, scopes: Scope[]) => {
        const result = mergeRoleScope(draft, role, scopes, editingRow);
        if (result.error) {
            setMessage(result.error);
            return;
        }
        setMessage(null);
        if (result.next) change(result.next);
        setAdding(false);
        setEditingRow(null);
    };

    // Mencabut batas terakhir sebuah role mencabut role itu.
    const revoke = (row: Row) => change(revokeScopeRow(draft, row));

    const reset = () => {
        setDraft(fromMember(member));
        setErrors({});
        setMessage(null);
        setAdding(false);
        setEditingRow(null);
        onDirtyChange(false);
    };

    const save = async () => {
        onBusyChange(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.membershipUpdate({
                params: { id: member.id },
                body: {
                    version: member.version,
                    assignments: draft.map((assignment) => ({
                        role_id: assignment.role_id,
                        policy_scopes: assignment.policy_scopes,
                    })),
                },
            });
            queryClient.setQueryData(query.queryKey, {
                status: 200,
                headers: {},
                body,
            });
            setDraft(fromMember(body.data));
            setAdding(false);
            onDirtyChange(false);
            toast.success('Akses user disimpan.');
            onSaved();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, 'Akses user belum disimpan.'));
        } finally {
            onBusyChange(false);
        }
    };

    return (
        <PageDialogContent
            ref={contentRef}
            title="Akses user"
            recordTitle={member.name}
            editing={canEdit}
            busy={busy}
        >
            {canEdit && (
                <PageDialogToolbar>
                    <ActionButton
                        action="save"
                        type="button"
                        disabled={busy}
                        pending={busy}
                        onClick={() => void save()}
                    />
                    <ActionButton
                        action="cancel"
                        disabled={busy}
                        onClick={reset}
                    />
                    {!adding && (
                        <ActionButton
                            action="add"
                            type="button"
                            disabled={busy}
                            onClick={() => setAdding(true)}
                        />
                    )}
                </PageDialogToolbar>
            )}
            <FormErrorHeader
                errors={errors}
                message={message}
                operation="Akses user belum disimpan"
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl>
                        <Input label="Email" value={member.email} readOnly />
                    </FormControl>
                    <FormControl>
                        <Input
                            label="Status"
                            value={
                                member.status === 'active'
                                    ? 'Aktif'
                                    : 'Nonaktif'
                            }
                            readOnly
                        />
                    </FormControl>
                </FormGrid>
                {adding && (
                    <div className="mt-4">
                        <AddRole
                            key={editingRow?.key ?? 'new'}
                            page={page}
                            portalContainer={contentRef}
                            editingRow={editingRow}
                            onAdd={add}
                            onCancel={() => {
                                setAdding(false);
                                setEditingRow(null);
                            }}
                        />
                    </div>
                )}
                <h3 className="mt-4 mb-2 text-sm font-semibold">
                    Role dan unit kerja
                </h3>
                <DataTable
                    data={rows}
                    getRowKey={(row) => row.key}
                    getRowLabel={(row) => row.assignment.role_name}
                    scrollMode="inline"
                    showRowNumbers={false}
                    actionsPlacement="inline"
                    actions={
                        canEdit
                            ? [
                                  { id: 'edit', label: 'Edit' },
                                  { id: 'revoke', label: 'Cabut' },
                              ]
                            : []
                    }
                    getRowActions={(row) =>
                        canEdit
                            ? [
                                  { id: 'edit', label: 'Edit' },
                                  ...(row.assignment.source === 'manual' ||
                                  row.scopes.length > 0
                                      ? [
                                            {
                                                id: 'revoke',
                                                label: 'Cabut',
                                                destructive: true,
                                            },
                                        ]
                                      : []),
                              ]
                            : []
                    }
                    onRowAction={(action, row) => {
                        if (action === 'edit') {
                            setEditingRow(row);
                            setAdding(true);
                        } else {
                            revoke(row);
                        }
                    }}
                    emptyMessage={
                        canEdit
                            ? 'Belum ada role. Pilih Tambah untuk memberikan role.'
                            : 'User ini belum memegang role.'
                    }
                    columns={[
                        {
                            id: 'role',
                            header: 'Role',
                            width: 220,
                            cell: (row) => (
                                <DataTableText>
                                    {row.assignment.role_name}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'limit',
                            header: 'Berlaku di',
                            width: 320,
                            cell: (row) => (
                                <DataTableText>{row.limit}</DataTableText>
                            ),
                        },
                        {
                            id: 'source',
                            header: 'Diberikan',
                            width: 120,
                            cell: (row) => (
                                <Badge variant="outline">
                                    {row.assignment.source === 'manual'
                                        ? 'Manual'
                                        : 'Otomatis'}
                                </Badge>
                            ),
                        },
                    ]}
                />
            </PageDialogBody>
        </PageDialogContent>
    );
}

export function InviteUserCard({
    page,
    busy,
    onBusyChange,
    onDirtyChange,
    onCreated,
    onCancel,
}: {
    page: AccessPage;
    busy: boolean;
    onBusyChange: (busy: boolean) => void;
    onDirtyChange: (dirty: boolean) => void;
    onCreated: (memberId: string) => void;
    onCancel: () => void;
}): ReactNode {
    const contentRef = useRef<HTMLDivElement>(null);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [adding, setAdding] = useState(false);
    const [editingRow, setEditingRow] = useState<Row | null>(null);
    const [draft, setDraft] = useState<Assignment[]>([]);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const roles = useMemo(
        () => new Map(page.roles.map((item) => [item.id, item])),
        [page.roles],
    );
    const organizations = useMemo(
        () => new Map(page.organizations.map((item) => [item.id, item])),
        [page.organizations],
    );
    const rows = buildAssignmentRows(draft, roles, organizations);

    const add = (role: Role, scopes: Scope[]) => {
        const result = mergeRoleScope(draft, role, scopes, editingRow);
        if (result.error) {
            setMessage(result.error);
            return;
        }
        setMessage(null);
        if (result.next) {
            setDraft(result.next);
            onDirtyChange(true);
        }
        setAdding(false);
        setEditingRow(null);
    };

    const revoke = (row: Row) => {
        setDraft(revokeScopeRow(draft, row));
        onDirtyChange(true);
    };

    const save = async () => {
        onBusyChange(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.accessMemberCreate({
                body: {
                    name,
                    email,
                    password: password || null,
                    assignments: draft.map((assignment) => ({
                        role_id: assignment.role_id,
                        policy_scopes: assignment.policy_scopes,
                    })),
                },
            });
            onDirtyChange(false);
            toast.success('User ditambahkan.');
            onCreated(body.data.id);
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else setMessage(errorText(caught, 'User belum ditambahkan.'));
        } finally {
            onBusyChange(false);
        }
    };

    return (
        <PageDialogContent
            ref={contentRef}
            title="Tambah user"
            recordTitle={name.trim() || 'User baru'}
            editing
            busy={busy}
        >
            <PageDialogToolbar>
                <ActionButton
                    action="save"
                    type="button"
                    disabled={busy}
                    pending={busy}
                    onClick={() => void save()}
                />
                <ActionButton
                    action="cancel"
                    disabled={busy}
                    onClick={onCancel}
                />
                {!adding && (
                    <ActionButton
                        action="add"
                        type="button"
                        disabled={busy}
                        onClick={() => setAdding(true)}
                    />
                )}
            </PageDialogToolbar>
            <FormErrorHeader
                errors={errors}
                message={message}
                operation="User belum ditambahkan"
            />
            <PageDialogBody className="py-3">
                <FormGrid>
                    <FormControl error={errors.name?.[0]}>
                        <Input
                            label="Nama"
                            required
                            value={name}
                            onChange={(e) => {
                                setName(e.target.value);
                                onDirtyChange(true);
                            }}
                        />
                    </FormControl>
                    <FormControl error={errors.email?.[0]}>
                        <Input
                            label="Email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => {
                                setEmail(e.target.value);
                                onDirtyChange(true);
                            }}
                        />
                    </FormControl>
                    <FormControl error={errors.password?.[0]}>
                        <Input
                            label="Password sementara"
                            type="password"
                            value={password}
                            onChange={(e) => {
                                setPassword(e.target.value);
                                onDirtyChange(true);
                            }}
                        />
                        <FieldDescription>
                            Opsional, minimal 8 karakter. Kosongkan bila user
                            masuk lewat SSO.
                        </FieldDescription>
                    </FormControl>
                </FormGrid>
                {adding && (
                    <div className="mt-4">
                        <AddRole
                            key={editingRow?.key ?? 'new'}
                            page={page}
                            portalContainer={contentRef}
                            editingRow={editingRow}
                            onAdd={add}
                            onCancel={() => {
                                setAdding(false);
                                setEditingRow(null);
                            }}
                        />
                    </div>
                )}
                <h3 className="mt-4 mb-2 text-sm font-semibold">
                    Role dan unit kerja
                </h3>
                <DataTable
                    data={rows}
                    getRowKey={(row) => row.key}
                    getRowLabel={(row) => row.assignment.role_name}
                    scrollMode="inline"
                    showRowNumbers={false}
                    actionsPlacement="inline"
                    actions={[
                        { id: 'edit', label: 'Edit' },
                        { id: 'revoke', label: 'Cabut' },
                    ]}
                    getRowActions={() => [
                        { id: 'edit', label: 'Edit' },
                        { id: 'revoke', label: 'Cabut', destructive: true },
                    ]}
                    onRowAction={(action, row) => {
                        if (action === 'edit') {
                            setEditingRow(row);
                            setAdding(true);
                        } else {
                            revoke(row);
                        }
                    }}
                    emptyMessage="Belum ada role. Pilih Tambah untuk menugaskan role beserta legal entity atau unit kerja."
                    columns={[
                        {
                            id: 'role',
                            header: 'Role',
                            width: 220,
                            cell: (row) => (
                                <DataTableText>
                                    {row.assignment.role_name}
                                </DataTableText>
                            ),
                        },
                        {
                            id: 'limit',
                            header: 'Berlaku di',
                            width: 320,
                            cell: (row) => (
                                <DataTableText>{row.limit}</DataTableText>
                            ),
                        },
                    ]}
                />
            </PageDialogBody>
        </PageDialogContent>
    );
}
