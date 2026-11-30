import { ActionButton } from '@operations-metta/ui/action-button';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { Checkbox } from '@operations-metta/ui/checkbox';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import {
    Dialog,
    DialogAction,
    DialogBody,
    DialogCancel,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@operations-metta/ui/dialog';
import { FieldDescription } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
} from '@operations-metta/ui/page-dialog';
import { RadioCardGroup } from '@operations-metta/ui/radio-group';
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

// Kartu akses satu user mengikuti pola Dynamics 365 F&O (Assign organizations):
// 1 baris per role unik di tabel utama, dan pembatasan Legal entity + Operating unit diatur lewat panel
// "Atur organisasi" yang mengelompokkan unit kerja berdasarkan hierarchy organisasi aktif.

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
type CompanyGrant = {
    legal_entity_id: string;
    // Kosong berarti berlaku pada semua unit kerja di bawah legal entity ini.
    operating_unit_ids: string[];
};
type RoleLine = {
    key: string;
    role_id: string;
    source: string;
    unrestricted: boolean;
    grants: CompanyGrant[];
};

const SCOPE_MODE_OPTIONS = [
    {
        value: 'all',
        label: 'Seluruh organisasi',
        description:
            'Berlaku di semua legal entity dan unit kerja, termasuk yang ditambahkan nanti.',
    },
    {
        value: 'specific',
        label: 'Organisasi tertentu',
        description:
            'Batasi role hanya pada legal entity dan unit kerja yang dipilih di bawah.',
    },
] as const;

function linesFromMember(member: Member): RoleLine[] {
    return member.assignments.map((assignment) => {
        const unrestricted = assignment.policy_scopes.some(
            (scope) => scope.unrestricted,
        );
        if (unrestricted) {
            return {
                key: assignment.role_id,
                role_id: assignment.role_id,
                source: assignment.source,
                unrestricted: true,
                grants: [],
            };
        }
        const byCompany = new Map<
            string,
            { allUnits: boolean; units: Set<string> }
        >();
        for (const scope of assignment.policy_scopes) {
            if (!scope.legal_entity_id) continue;
            const entry = byCompany.get(scope.legal_entity_id) ?? {
                allUnits: false,
                units: new Set<string>(),
            };
            if (scope.organization_id === null) {
                entry.allUnits = true;
            } else {
                entry.units.add(scope.organization_id);
            }
            byCompany.set(scope.legal_entity_id, entry);
        }
        const grants: CompanyGrant[] = [...byCompany.entries()].map(
            ([legal_entity_id, entry]) => ({
                legal_entity_id,
                operating_unit_ids: entry.allUnits ? [] : [...entry.units],
            }),
        );
        return {
            key: assignment.role_id,
            role_id: assignment.role_id,
            source: assignment.source,
            unrestricted: false,
            grants,
        };
    });
}

function summarizeLine(
    line: RoleLine,
    role: Pick<Role, 'data_policy_codes'> | undefined,
    orgsById: Map<string, Organization>,
): string {
    if (!role) return '—';
    if (!role.data_policy_codes.length) return 'Tidak dibatasi unit';
    if (line.unrestricted) return 'Seluruh organisasi';
    if (line.grants.length === 0) return 'Belum diatur';
    return line.grants
        .map((grant) => {
            const company =
                orgsById.get(grant.legal_entity_id)?.name ??
                'Organisasi tidak aktif';
            if (grant.operating_unit_ids.length === 0) {
                return `${company} (Semua unit)`;
            }
            const unitNames = grant.operating_unit_ids
                .map((id) => orgsById.get(id)?.name ?? 'Organisasi tidak aktif')
                .join(', ');
            return `${company} (${unitNames})`;
        })
        .join('; ');
}

function buildAssignmentsPayload(
    lines: RoleLine[],
    page: AccessPage,
): {
    assignments?: { role_id: string; policy_scopes: Scope[] }[];
    error?: string;
} {
    const rolesById = new Map(page.roles.map((r) => [r.id, r]));
    const seenRoles = new Set<string>();
    const assignments: { role_id: string; policy_scopes: Scope[] }[] = [];

    for (const line of lines) {
        if (!line.role_id) {
            return { error: 'Pilih role pada setiap baris sebelum menyimpan.' };
        }
        const role = rolesById.get(line.role_id);
        if (seenRoles.has(line.role_id)) {
            return {
                error: `Role ${role?.name ?? ''} sudah ada di daftar. Atur semua legal entity dan unit kerja langsung pada baris yang sama.`,
            };
        }
        seenRoles.add(line.role_id);

        const policies = page.dataPolicies.filter((policy) =>
            role?.data_policy_codes.includes(policy.code),
        );
        if (policies.length === 0) {
            assignments.push({ role_id: line.role_id, policy_scopes: [] });
            continue;
        }
        if (line.unrestricted) {
            assignments.push({
                role_id: line.role_id,
                policy_scopes: policies.map((policy) => ({
                    policy_code: policy.code,
                    legal_entity_id: null,
                    organization_id: null,
                    hierarchy_id: null,
                    include_descendants: false,
                    unrestricted: true,
                })),
            });
            continue;
        }
        if (line.grants.length === 0) {
            if (line.source === 'manual') {
                return {
                    error: `Atur organisasi atau pilih Seluruh organisasi untuk role ${role?.name ?? ''}.`,
                };
            }
            assignments.push({ role_id: line.role_id, policy_scopes: [] });
            continue;
        }

        const policy_scopes: Scope[] = [];
        for (const grant of line.grants) {
            const unitTargets: (string | null)[] =
                grant.operating_unit_ids.length > 0
                    ? grant.operating_unit_ids
                    : [null];
            for (const organization_id of unitTargets) {
                for (const policy of policies) {
                    policy_scopes.push({
                        policy_code: policy.code,
                        legal_entity_id: grant.legal_entity_id,
                        organization_id,
                        hierarchy_id: null,
                        include_descendants: false,
                        unrestricted: false,
                    });
                }
            }
        }
        assignments.push({ role_id: line.role_id, policy_scopes });
    }

    return { assignments };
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

function AssignOrganizationsDialog({
    roleName,
    page,
    initialUnrestricted,
    initialGrants,
    onClose,
    onApply,
}: {
    roleName: string;
    page: AccessPage;
    initialUnrestricted: boolean;
    initialGrants: CompanyGrant[];
    onClose: () => void;
    onApply: (next: { unrestricted: boolean; grants: CompanyGrant[] }) => void;
}): ReactNode {
    const [mode, setMode] = useState<'all' | 'specific'>(
        initialUnrestricted ? 'all' : 'specific',
    );
    const [grants, setGrants] = useState<CompanyGrant[]>(initialGrants);

    const legalEntities = useMemo(
        () =>
            page.organizations.filter(
                (org) => org.classification === 'legal_entity',
            ),
        [page.organizations],
    );
    const allOperatingUnits = useMemo(
        () =>
            page.organizations.filter(
                (org) => org.classification === 'operating_unit',
            ),
        [page.organizations],
    );
    const hasHierarchyLinks = page.legalEntityUnits.length > 0;
    const unitsByCompany = useMemo(() => {
        const unitsById = new Map(allOperatingUnits.map((u) => [u.id, u]));
        const map = new Map<string, Organization[]>();
        for (const le of legalEntities) {
            if (!hasHierarchyLinks) {
                map.set(le.id, allOperatingUnits);
                continue;
            }
            const linked = page.legalEntityUnits
                .filter((link) => link.legal_entity_id === le.id)
                .map((link) => unitsById.get(link.operating_unit_id))
                .filter((u): u is Organization => u !== undefined);
            map.set(le.id, linked);
        }
        return map;
    }, [
        allOperatingUnits,
        hasHierarchyLinks,
        legalEntities,
        page.legalEntityUnits,
    ]);

    const grantFor = (legalEntityId: string) =>
        grants.find((g) => g.legal_entity_id === legalEntityId);

    const toggleCompany = (legalEntityId: string, checked: boolean) => {
        if (checked) {
            if (grantFor(legalEntityId)) return;
            setGrants([
                ...grants,
                { legal_entity_id: legalEntityId, operating_unit_ids: [] },
            ]);
            return;
        }
        setGrants(grants.filter((g) => g.legal_entity_id !== legalEntityId));
    };

    const setAllUnitsForCompany = (legalEntityId: string) => {
        setGrants(
            grants.map((g) =>
                g.legal_entity_id === legalEntityId
                    ? { ...g, operating_unit_ids: [] }
                    : g,
            ),
        );
    };

    const toggleUnit = (
        legalEntityId: string,
        unitId: string,
        checked: boolean,
    ) => {
        const existing = grantFor(legalEntityId);
        if (!existing) {
            if (!checked) return;
            setGrants([
                ...grants,
                {
                    legal_entity_id: legalEntityId,
                    operating_unit_ids: [unitId],
                },
            ]);
            return;
        }
        if (checked) {
            const nextUnits = existing.operating_unit_ids.includes(unitId)
                ? existing.operating_unit_ids
                : [...existing.operating_unit_ids, unitId];
            setGrants(
                grants.map((g) =>
                    g.legal_entity_id === legalEntityId
                        ? { ...g, operating_unit_ids: nextUnits }
                        : g,
                ),
            );
            return;
        }
        const remaining = existing.operating_unit_ids.filter(
            (id) => id !== unitId,
        );
        if (remaining.length === 0) {
            setGrants(
                grants.filter((g) => g.legal_entity_id !== legalEntityId),
            );
            return;
        }
        setGrants(
            grants.map((g) =>
                g.legal_entity_id === legalEntityId
                    ? { ...g, operating_unit_ids: remaining }
                    : g,
            ),
        );
    };

    const apply = () => {
        if (mode === 'all') {
            onApply({ unrestricted: true, grants: [] });
            return;
        }
        onApply({ unrestricted: false, grants });
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent size="panel">
                <DialogHeader>
                    <DialogTitle>Atur organisasi — {roleName}</DialogTitle>
                    <DialogDescription>
                        Pilih apakah role ini berlaku di seluruh organisasi atau
                        dibatasi pada legal entity dan unit kerja tertentu
                        sesuai hierarchy aktif.
                    </DialogDescription>
                </DialogHeader>
                <DialogBody className="space-y-4">
                    <RadioCardGroup
                        className="max-w-none"
                        value={mode}
                        onValueChange={(value) =>
                            setMode(value === 'all' ? 'all' : 'specific')
                        }
                        options={SCOPE_MODE_OPTIONS}
                    />
                    {mode === 'specific' && (
                        <div className="space-y-3">
                            {legalEntities.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Belum ada legal entity aktif.
                                </p>
                            ) : (
                                legalEntities.map((le) => {
                                    const grant = grantFor(le.id);
                                    const companyChecked = Boolean(grant);
                                    const allUnitsChecked =
                                        companyChecked &&
                                        grant?.operating_unit_ids.length === 0;
                                    const units =
                                        unitsByCompany.get(le.id) ?? [];
                                    return (
                                        <div
                                            key={le.id}
                                            className="rounded-lg border p-3"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                                                    <Checkbox
                                                        checked={companyChecked}
                                                        onCheckedChange={(
                                                            value,
                                                        ) =>
                                                            toggleCompany(
                                                                le.id,
                                                                value === true,
                                                            )
                                                        }
                                                    />
                                                    <span>{le.name}</span>
                                                </label>
                                                {companyChecked && (
                                                    <Badge
                                                        variant={
                                                            allUnitsChecked
                                                                ? 'secondary'
                                                                : 'outline'
                                                        }
                                                    >
                                                        {allUnitsChecked
                                                            ? 'Semua unit'
                                                            : `${grant?.operating_unit_ids.length ?? 0} unit`}
                                                    </Badge>
                                                )}
                                            </div>
                                            {units.length > 0 ? (
                                                <div className="mt-2.5 ml-6 space-y-2 border-l pl-3">
                                                    {companyChecked && (
                                                        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-muted-foreground">
                                                            <Checkbox
                                                                checked={
                                                                    allUnitsChecked
                                                                }
                                                                onCheckedChange={(
                                                                    value,
                                                                ) => {
                                                                    if (
                                                                        value ===
                                                                        true
                                                                    )
                                                                        setAllUnitsForCompany(
                                                                            le.id,
                                                                        );
                                                                }}
                                                            />
                                                            <span>
                                                                Semua unit kerja
                                                                di {le.name}
                                                            </span>
                                                        </label>
                                                    )}
                                                    {units.map((unit) => {
                                                        const unitChecked =
                                                            Boolean(
                                                                grant?.operating_unit_ids.includes(
                                                                    unit.id,
                                                                ),
                                                            );
                                                        return (
                                                            <label
                                                                key={unit.id}
                                                                className="flex cursor-pointer items-center gap-2.5 text-sm"
                                                            >
                                                                <Checkbox
                                                                    checked={
                                                                        unitChecked
                                                                    }
                                                                    onCheckedChange={(
                                                                        value,
                                                                    ) =>
                                                                        toggleUnit(
                                                                            le.id,
                                                                            unit.id,
                                                                            value ===
                                                                                true,
                                                                        )
                                                                    }
                                                                />
                                                                <span>
                                                                    {unit.name}
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <p className="mt-2 ml-6 text-xs text-muted-foreground">
                                                    Belum ada unit kerja di
                                                    bawah legal entity ini pada
                                                    hierarchy aktif.
                                                </p>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}
                </DialogBody>
                <DialogFooter>
                    <DialogAction type="button" onClick={apply}>
                        Terapkan
                    </DialogAction>
                    <DialogCancel onClick={onClose} />
                </DialogFooter>
            </DialogContent>
        </Dialog>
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
    const [assigningKey, setAssigningKey] = useState<string | null>(null);
    const rolesById = useMemo(
        () => new Map(page.roles.map((r) => [r.id, r])),
        [page.roles],
    );
    const orgsById = useMemo(
        () => new Map(page.organizations.map((o) => [o.id, o])),
        [page.organizations],
    );
    const usedRoleIds = useMemo(
        () => new Set(lines.map((l) => l.role_id).filter(Boolean)),
        [lines],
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
                unrestricted: false,
                grants: [],
            });
            return;
        }
        onChange(lines.filter((line) => line.key !== target.key));
    };

    const assigningLine = assigningKey
        ? lines.find((l) => l.key === assigningKey)
        : undefined;
    const assigningRole = assigningLine
        ? rolesById.get(assigningLine.role_id)
        : undefined;

    const columns = [
        {
            id: 'role',
            header: 'Role',
            width: 220,
            cell: (line: RoleLine) => {
                const role = rolesById.get(line.role_id);
                if (!canEdit || line.source !== 'manual') {
                    return <DataTableText>{role?.name ?? '—'}</DataTableText>;
                }
                const availableRoles = page.roles
                    .filter(
                        (r) => !usedRoleIds.has(r.id) || r.id === line.role_id,
                    )
                    .map((r) => ({ value: r.id, label: r.name }));
                return (
                    <Select
                        items={availableRoles}
                        value={line.role_id || null}
                        onValueChange={(value) =>
                            updateLine(line.key, {
                                role_id: value ?? '',
                                unrestricted: false,
                                grants: [],
                            })
                        }
                        placeholder="Pilih role..."
                        searchPlaceholder="Cari role"
                        emptyMessage="Semua role sudah ditambahkan."
                        portalContainer={portalContainer}
                        ariaLabel="Role"
                    />
                );
            },
        },
        {
            id: 'scope',
            header: 'Berlaku di',
            cell: (line: RoleLine) => {
                const role = rolesById.get(line.role_id);
                const hasPolicies = Boolean(role?.data_policy_codes.length);
                const label = summarizeLine(line, role, orgsById);
                if (!canEdit || !role || !hasPolicies) {
                    return <DataTableText>{label}</DataTableText>;
                }
                return (
                    <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm">
                            {label}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setAssigningKey(line.key)}
                        >
                            Atur organisasi
                        </Button>
                    </div>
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
        <>
            <DataTable
                data={lines}
                getRowKey={(line) => line.key}
                getRowLabel={(line) =>
                    rolesById.get(line.role_id)?.name ?? 'Baris role'
                }
                scrollMode="inline"
                showRowNumbers={false}
                actionsPlacement="inline"
                actions={
                    canEdit
                        ? [
                              { id: 'assign', label: 'Atur organisasi' },
                              { id: 'remove', label: 'Hapus' },
                          ]
                        : []
                }
                getRowActions={(line) => {
                    if (!canEdit) return [];
                    const role = rolesById.get(line.role_id);
                    const hasPolicies = Boolean(role?.data_policy_codes.length);
                    const rowActions: {
                        id: string;
                        label: string;
                        destructive?: boolean;
                    }[] = [];
                    if (role && hasPolicies) {
                        rowActions.push({
                            id: 'assign',
                            label: 'Atur organisasi',
                        });
                    }
                    if (line.source === 'manual') {
                        rowActions.push({
                            id: 'remove',
                            label: 'Hapus',
                            destructive: true,
                        });
                    } else if (line.unrestricted || line.grants.length > 0) {
                        rowActions.push({
                            id: 'remove',
                            label: 'Reset',
                            destructive: true,
                        });
                    }
                    return rowActions;
                }}
                onRowAction={(action, line) => {
                    if (action === 'assign') {
                        setAssigningKey(line.key);
                        return;
                    }
                    removeOrResetLine(line);
                }}
                emptyMessage={emptyMessage}
                columns={columns}
            />
            {assigningLine && assigningRole && (
                <AssignOrganizationsDialog
                    key={assigningLine.key}
                    roleName={assigningRole.name}
                    page={page}
                    initialUnrestricted={assigningLine.unrestricted}
                    initialGrants={assigningLine.grants}
                    onClose={() => setAssigningKey(null)}
                    onApply={(next) => {
                        updateLine(assigningLine.key, next);
                        setAssigningKey(null);
                    }}
                />
            )}
        </>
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
                unrestricted: false,
                grants: [],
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
                unrestricted: false,
                grants: [],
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
