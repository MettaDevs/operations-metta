import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import { FieldDescription } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { Select } from '@operations-metta/ui/select';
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

// Kartu akses satu user: role yang dipegangnya beserta legal entity dan unit kerja tempat role itu berlaku.
// Bentuknya mengikuti User Permission Sets subform di Business Central: edit langsung di baris tabel, satu tombol
// Simpan di toolbar atas. Duty dan privilege tetap milik layar Susun role.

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
type RoleLine = {
    key: string;
    role_id: string;
    source: string;
    legal_entity_id: string | null;
    organization_id: string | null;
    unrestricted: boolean;
};

const ALL_ORG = '__all_org__';
const ALL_UNITS = '__all_units__';

// Batas yang sama untuk semua kebijakan data satu role tampil sebagai satu baris.
const limitKey = (scope: Scope) =>
    scope.unrestricted
        ? 'all'
        : [
              scope.legal_entity_id ?? '',
              scope.organization_id ?? '',
              scope.include_descendants ? scope.hierarchy_id : '',
          ].join('|');

function linesFromMember(member: Member): RoleLine[] {
    let seq = 0;
    return member.assignments.flatMap((assignment) => {
        const groups = Map.groupBy(assignment.policy_scopes, limitKey);
        if (!groups.size) {
            return [
                {
                    key: `${assignment.role_id}:${seq++}`,
                    role_id: assignment.role_id,
                    source: assignment.source,
                    legal_entity_id: null,
                    organization_id: null,
                    unrestricted: false,
                },
            ];
        }
        return [...groups.values()].map((scopes) => {
            const first = scopes[0];
            return {
                key: `${assignment.role_id}:${seq++}`,
                role_id: assignment.role_id,
                source: assignment.source,
                legal_entity_id: first?.legal_entity_id ?? null,
                organization_id: first?.organization_id ?? null,
                unrestricted: first?.unrestricted ?? false,
            };
        });
    });
}

function buildAssignmentsPayload(
    lines: RoleLine[],
    page: AccessPage,
): {
    assignments?: { role_id: string; policy_scopes: Scope[] }[];
    error?: string;
} {
    const rolesById = new Map(page.roles.map((r) => [r.id, r]));
    const byRole = new Map<string, Scope[]>();
    const seenKeys = new Map<string, Set<string>>();

    for (const line of lines) {
        if (!line.role_id) {
            return { error: 'Pilih role pada setiap baris sebelum menyimpan.' };
        }
        const role = rolesById.get(line.role_id);
        const policies = page.dataPolicies.filter((policy) =>
            role?.data_policy_codes.includes(policy.code),
        );
        const hasLimit =
            line.unrestricted ||
            line.legal_entity_id !== null ||
            line.organization_id !== null;
        if (policies.length > 0 && !hasLimit) {
            if (line.source === 'manual') {
                return {
                    error: `Pilih legal entity atau Seluruh organisasi untuk role ${role?.name ?? ''}.`,
                };
            }
            if (!byRole.has(line.role_id)) byRole.set(line.role_id, []);
            continue;
        }
        const needsCompany = policies.some(
            (policy) => policy.requires_legal_entity,
        );
        if (
            policies.length > 0 &&
            !line.unrestricted &&
            needsCompany &&
            !line.legal_entity_id
        ) {
            return {
                error: `Pilih legal entity untuk role ${role?.name ?? ''}.`,
            };
        }
        const lineScopes: Scope[] = policies.map((policy) => ({
            policy_code: policy.code,
            legal_entity_id: line.unrestricted ? null : line.legal_entity_id,
            organization_id: line.unrestricted ? null : line.organization_id,
            hierarchy_id: null,
            include_descendants: false,
            unrestricted: line.unrestricted,
        }));
        const roleKeySet = seenKeys.get(line.role_id) ?? new Set<string>();
        const lineLimitKey = line.unrestricted
            ? 'all'
            : `${line.legal_entity_id ?? ''}|${line.organization_id ?? ''}`;
        if (roleKeySet.has(lineLimitKey)) {
            return {
                error: `${role?.name ?? 'Role'} memiliki batas yang sama lebih dari satu kali.`,
            };
        }
        roleKeySet.add(lineLimitKey);
        seenKeys.set(line.role_id, roleKeySet);

        const existing = byRole.get(line.role_id) ?? [];
        if (line.unrestricted) {
            byRole.set(line.role_id, lineScopes);
        } else {
            byRole.set(line.role_id, [
                ...existing.filter((s) => !s.unrestricted),
                ...lineScopes,
            ]);
        }
    }

    return {
        assignments: [...byRole.entries()].map(([role_id, policy_scopes]) => ({
            role_id,
            policy_scopes,
        })),
    };
}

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

function RoleAccessGrid({
    page,
    lines,
    canEdit,
    showSource,
    portalContainer,
    onChange,
    emptyMessage,
}: {
    page: AccessPage;
    lines: RoleLine[];
    canEdit: boolean;
    showSource: boolean;
    portalContainer: React.RefObject<HTMLDivElement | null>;
    onChange: (next: RoleLine[]) => void;
    emptyMessage: string;
}): ReactNode {
    const rolesById = useMemo(
        () => new Map(page.roles.map((r) => [r.id, r])),
        [page.roles],
    );
    const orgsById = useMemo(
        () => new Map(page.organizations.map((o) => [o.id, o])),
        [page.organizations],
    );
    const roleItems = useMemo(
        () => page.roles.map((r) => ({ value: r.id, label: r.name })),
        [page.roles],
    );
    const companyItems = useMemo(
        () => [
            { value: ALL_ORG, label: 'Seluruh organisasi' },
            ...page.organizations
                .filter((o) => o.classification === 'legal_entity')
                .map((o) => ({ value: o.id, label: o.name })),
        ],
        [page.organizations],
    );
    const unitItems = useMemo(
        () => [
            { value: ALL_UNITS, label: 'Semua unit kerja' },
            ...page.organizations
                .filter((o) => o.classification === 'operating_unit')
                .map((o) => ({ value: o.id, label: o.name })),
        ],
        [page.organizations],
    );

    const updateLine = (key: string, patch: Partial<RoleLine>) => {
        onChange(
            lines.map((line) =>
                line.key === key ? { ...line, ...patch } : line,
            ),
        );
    };

    const removeOrResetLine = (target: RoleLine) => {
        if (target.source !== 'manual') {
            updateLine(target.key, {
                legal_entity_id: null,
                organization_id: null,
                unrestricted: false,
            });
            return;
        }
        onChange(lines.filter((line) => line.key !== target.key));
    };

    const columns = [
        {
            id: 'role',
            header: 'Role',
            width: 210,
            cell: (line: RoleLine) => {
                const role = rolesById.get(line.role_id);
                if (!canEdit || line.source !== 'manual') {
                    return <DataTableText>{role?.name ?? '—'}</DataTableText>;
                }
                return (
                    <Select
                        items={roleItems}
                        value={line.role_id || null}
                        onValueChange={(value) =>
                            updateLine(line.key, {
                                role_id: value ?? '',
                                legal_entity_id: null,
                                organization_id: null,
                                unrestricted: false,
                            })
                        }
                        placeholder="Pilih role..."
                        searchPlaceholder="Cari role"
                        emptyMessage="Role tidak ditemukan."
                        portalContainer={portalContainer}
                        ariaLabel="Role"
                    />
                );
            },
        },
        {
            id: 'legal_entity',
            header: 'Legal entity',
            width: 220,
            cell: (line: RoleLine) => {
                const role = rolesById.get(line.role_id);
                const hasPolicies = Boolean(role?.data_policy_codes.length);
                if (!role) return <DataTableText>—</DataTableText>;
                if (!hasPolicies)
                    return <DataTableText>Tidak dibatasi unit</DataTableText>;
                if (!canEdit) {
                    const label = line.unrestricted
                        ? 'Seluruh organisasi'
                        : line.legal_entity_id
                          ? (orgsById.get(line.legal_entity_id)?.name ??
                            'Organisasi tidak aktif')
                          : 'Belum diatur';
                    return <DataTableText>{label}</DataTableText>;
                }
                return (
                    <Select
                        items={companyItems}
                        value={
                            line.unrestricted
                                ? ALL_ORG
                                : (line.legal_entity_id ?? null)
                        }
                        onValueChange={(value) => {
                            if (value === ALL_ORG) {
                                updateLine(line.key, {
                                    unrestricted: true,
                                    legal_entity_id: null,
                                    organization_id: null,
                                });
                            } else {
                                updateLine(line.key, {
                                    unrestricted: false,
                                    legal_entity_id: value ?? null,
                                });
                            }
                        }}
                        placeholder="Belum diatur"
                        searchPlaceholder="Cari legal entity"
                        emptyMessage="Legal entity tidak ditemukan."
                        portalContainer={portalContainer}
                        ariaLabel="Legal entity"
                    />
                );
            },
        },
        {
            id: 'unit',
            header: 'Unit kerja',
            width: 210,
            cell: (line: RoleLine) => {
                const role = rolesById.get(line.role_id);
                const hasPolicies = Boolean(role?.data_policy_codes.length);
                if (!role || !hasPolicies)
                    return <DataTableText>—</DataTableText>;
                if (line.unrestricted)
                    return <DataTableText>Semua unit kerja</DataTableText>;
                if (!canEdit) {
                    const label = line.organization_id
                        ? (orgsById.get(line.organization_id)?.name ??
                          'Organisasi tidak aktif')
                        : 'Semua unit kerja';
                    return <DataTableText>{label}</DataTableText>;
                }
                return (
                    <Select
                        items={unitItems}
                        value={line.organization_id ?? ALL_UNITS}
                        onValueChange={(value) =>
                            updateLine(line.key, {
                                organization_id:
                                    !value || value === ALL_UNITS
                                        ? null
                                        : value,
                            })
                        }
                        placeholder="Semua unit kerja"
                        searchPlaceholder="Cari unit kerja"
                        emptyMessage="Unit kerja tidak ditemukan."
                        portalContainer={portalContainer}
                        ariaLabel="Unit kerja"
                    />
                );
            },
        },
        ...(showSource
            ? [
                  {
                      id: 'source',
                      header: 'Diberikan',
                      width: 110,
                      cell: (line: RoleLine) => (
                          <Badge variant="outline">
                              {line.source === 'manual' ? 'Manual' : 'Otomatis'}
                          </Badge>
                      ),
                  },
              ]
            : []),
    ];

    return (
        <DataTable
            data={lines}
            getRowKey={(line) => line.key}
            getRowLabel={(line) =>
                rolesById.get(line.role_id)?.name ?? 'Baris role'
            }
            scrollMode="inline"
            showRowNumbers={false}
            actionsPlacement="inline"
            actions={canEdit ? [{ id: 'remove', label: 'Hapus' }] : []}
            getRowActions={(line) => {
                if (!canEdit) return [];
                if (line.source === 'manual')
                    return [
                        { id: 'remove', label: 'Hapus', destructive: true },
                    ];
                if (
                    line.unrestricted ||
                    line.legal_entity_id !== null ||
                    line.organization_id !== null
                )
                    return [
                        { id: 'remove', label: 'Reset', destructive: true },
                    ];
                return [];
            }}
            onRowAction={(_, line) => removeOrResetLine(line)}
            emptyMessage={emptyMessage}
            columns={columns}
        />
    );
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
    const nextRowId = useRef(0);
    const query = orpc.membershipShow.queryOptions({
        input: { params: { id: memberId } },
        select: (response) => response.body.data,
    });
    const { data: member } = useSuspenseQuery(query);
    const [lines, setLines] = useState<RoleLine[]>(() =>
        linesFromMember(member),
    );
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    // Akses user langsung terbuka untuk diubah bila pengguna berhak mengubahnya.
    const canEdit = page.canManage && member.can_edit_access;

    const change = (next: RoleLine[]) => {
        setLines(next);
        setMessage(null);
        onDirtyChange(true);
    };

    const addRow = () => {
        change([
            ...lines,
            {
                key: `new:${nextRowId.current++}`,
                role_id: '',
                source: 'manual',
                legal_entity_id: null,
                organization_id: null,
                unrestricted: false,
            },
        ]);
    };

    const reset = () => {
        setLines(linesFromMember(member));
        setErrors({});
        setMessage(null);
        onDirtyChange(false);
    };

    const save = async () => {
        const built = buildAssignmentsPayload(lines, page);
        if (built.error || !built.assignments) {
            setMessage(built.error ?? 'Periksa kembali daftar role.');
            return;
        }
        onBusyChange(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.membershipUpdate({
                params: { id: member.id },
                body: {
                    version: member.version,
                    assignments: built.assignments,
                },
            });
            queryClient.setQueryData(query.queryKey, {
                status: 200,
                headers: {},
                body,
            });
            setLines(linesFromMember(body.data));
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
                    <ActionButton
                        action="add"
                        type="button"
                        disabled={busy}
                        onClick={addRow}
                    />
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
                <h3 className="mt-4 mb-2 text-sm font-semibold">
                    Role dan unit kerja
                </h3>
                <RoleAccessGrid
                    page={page}
                    lines={lines}
                    canEdit={canEdit}
                    showSource
                    portalContainer={contentRef}
                    onChange={change}
                    emptyMessage={
                        canEdit
                            ? 'Belum ada role. Pilih Tambah untuk menambahkan baris role.'
                            : 'User ini belum memegang role.'
                    }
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
    const nextRowId = useRef(0);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [lines, setLines] = useState<RoleLine[]>([]);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);

    const change = (next: RoleLine[]) => {
        setLines(next);
        setMessage(null);
        onDirtyChange(true);
    };

    const addRow = () => {
        change([
            ...lines,
            {
                key: `new:${nextRowId.current++}`,
                role_id: '',
                source: 'manual',
                legal_entity_id: null,
                organization_id: null,
                unrestricted: false,
            },
        ]);
    };

    const save = async () => {
        const built = buildAssignmentsPayload(lines, page);
        if (built.error || !built.assignments) {
            setMessage(built.error ?? 'Periksa kembali daftar role.');
            return;
        }
        onBusyChange(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.accessMemberCreate({
                body: {
                    name,
                    email,
                    password: password || null,
                    assignments: built.assignments,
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
                <ActionButton
                    action="add"
                    type="button"
                    disabled={busy}
                    onClick={addRow}
                />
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
                <h3 className="mt-4 mb-2 text-sm font-semibold">
                    Role dan unit kerja
                </h3>
                <RoleAccessGrid
                    page={page}
                    lines={lines}
                    canEdit
                    showSource={false}
                    portalContainer={contentRef}
                    onChange={change}
                    emptyMessage="Belum ada role. Pilih Tambah untuk menambahkan baris role beserta legal entity atau unit kerja."
                />
            </PageDialogBody>
        </PageDialogContent>
    );
}
