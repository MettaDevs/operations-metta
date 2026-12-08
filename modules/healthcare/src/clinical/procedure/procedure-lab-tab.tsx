import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    DataTable,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { Select } from '@operations-metta/ui/select';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import {
    isLabResultType,
    type LabResultType,
    type ProcedureLabParameterInput,
    type ProcedureLabParameterRow,
} from './procedure-lab.schema.ts';

export type LabParameterDraft = {
    client_id: string;
    id: string | null;
    parent_client_id: string | null;
    code: string;
    name: string;
    level: number;
    unit: string;
    ucum_code: string;
    reference_value: string;
    reference_low: string;
    reference_high: string;
    result_type: LabResultType;
    loinc_code: string;
    is_active: boolean;
};

export function labParameterDrafts(
    rows: readonly ProcedureLabParameterRow[],
): LabParameterDraft[] {
    return rows.map((row) => ({
        client_id: row.id,
        id: row.id,
        parent_client_id: row.parent_id,
        code: row.code,
        name: row.name,
        level: row.level,
        unit: row.unit ?? '',
        ucum_code: row.ucum_code ?? '',
        reference_value: row.reference_value ?? '',
        reference_low: row.reference_low ?? '',
        reference_high: row.reference_high ?? '',
        result_type: row.result_type,
        loinc_code: row.loinc_code ?? '',
        is_active: row.is_active,
    }));
}

export function labParameterInputs(
    drafts: readonly LabParameterDraft[],
): ProcedureLabParameterInput[] {
    return drafts.map((row, index) => ({
        id: row.id,
        client_id: row.client_id,
        parent_client_id: row.parent_client_id,
        code: row.code,
        name: row.name,
        sort_order: index + 1,
        unit: row.unit || null,
        ucum_code: row.ucum_code || null,
        reference_value: row.reference_value || null,
        reference_low: row.reference_low || null,
        reference_high: row.reference_high || null,
        result_type: row.result_type,
        loinc_code: row.loinc_code || null,
        is_active: row.is_active,
    }));
}

function nextRootCode(rows: readonly LabParameterDraft[]): string {
    let max = 100;
    for (const row of rows) {
        if (row.parent_client_id !== null) continue;
        const parsed = Number.parseInt(row.code, 10);
        if (!Number.isNaN(parsed) && parsed > max) max = parsed;
    }
    return String(max + 1);
}

function nextChildCode(
    parent: LabParameterDraft,
    rows: readonly LabParameterDraft[],
): string {
    const siblings = rows.filter(
        (row) => row.parent_client_id === parent.client_id,
    );
    let maxSuffix = 0;
    for (const sibling of siblings) {
        if (sibling.code.startsWith(parent.code)) {
            const suffix = Number.parseInt(
                sibling.code.slice(parent.code.length),
                10,
            );
            if (!Number.isNaN(suffix) && suffix > maxSuffix) maxSuffix = suffix;
        }
    }
    return `${parent.code}${String(maxSuffix + 1).padStart(2, '0')}`;
}

function orderedTree(rows: readonly LabParameterDraft[]): LabParameterDraft[] {
    const byParent = new Map<string | null, LabParameterDraft[]>();
    for (const row of rows) {
        const list = byParent.get(row.parent_client_id) ?? [];
        list.push(row);
        byParent.set(row.parent_client_id, list);
    }
    const flat: LabParameterDraft[] = [];
    const visit = (parentId: string | null) => {
        const children = byParent.get(parentId) ?? [];
        for (const child of children) {
            flat.push(child);
            visit(child.client_id);
        }
    };
    visit(null);
    return flat;
}

export function ProcedureLabTab({
    rows,
    editing,
    errors,
    onChange,
}: {
    rows: readonly LabParameterDraft[];
    editing: boolean;
    errors: Record<string, string[]>;
    onChange: (next: LabParameterDraft[]) => void;
}): ReactNode {
    const t = useT();
    const counter = useRef(0);
    const ordered = orderedTree(rows);
    const indexByClientId = new Map(
        ordered.map((row, index) => [row.client_id, index]),
    );
    const parentIds = new Set(
        ordered
            .map((row) => row.parent_client_id)
            .filter((id): id is string => id !== null),
    );
    const localizedResultTypes: { value: LabResultType; label: string }[] = [
        { value: 'teks', label: t('Teks') },
        { value: 'numerik', label: t('Numerik') },
    ];

    const newClientId = () => {
        counter.current += 1;
        return `lab-param-${Date.now()}-${counter.current}`;
    };

    const addRoot = () => {
        const next: LabParameterDraft = {
            client_id: newClientId(),
            id: null,
            parent_client_id: null,
            code: nextRootCode(ordered),
            name: '',
            level: 1,
            unit: '',
            ucum_code: '',
            reference_value: '',
            reference_low: '',
            reference_high: '',
            result_type: 'teks',
            loinc_code: '',
            is_active: true,
        };
        onChange([...ordered, next]);
    };

    const addChild = (parent: LabParameterDraft) => {
        if (parent.level >= 3) return;
        const next: LabParameterDraft = {
            client_id: newClientId(),
            id: null,
            parent_client_id: parent.client_id,
            code: nextChildCode(parent, ordered),
            name: '',
            level: parent.level + 1,
            unit: '',
            ucum_code: '',
            reference_value: '',
            reference_low: '',
            reference_high: '',
            result_type: 'teks',
            loinc_code: '',
            is_active: true,
        };
        onChange(orderedTree([...ordered, next]));
    };

    const removeBranch = (targetId: string) => {
        const toRemove = new Set<string>([targetId]);
        let added = true;
        while (added) {
            added = false;
            for (const row of ordered) {
                if (
                    row.parent_client_id &&
                    toRemove.has(row.parent_client_id) &&
                    !toRemove.has(row.client_id)
                ) {
                    toRemove.add(row.client_id);
                    added = true;
                }
            }
        }
        onChange(ordered.filter((row) => !toRemove.has(row.client_id)));
    };

    const patchRow = (clientId: string, patch: Partial<LabParameterDraft>) => {
        onChange(
            ordered.map((row) =>
                row.client_id === clientId ? { ...row, ...patch } : row,
            ),
        );
    };

    const columns: DataTableColumn<LabParameterDraft>[] = [
        {
            id: 'code',
            header: t('Kode'),
            width: 112,
            cell: (row) => {
                const index = indexByClientId.get(row.client_id) ?? 0;
                const codeErr = errors[`lab_parameters.${index}.code`]?.[0];
                return (
                    <div>
                        <Input
                            aria-label={t('Kode parameter')}
                            value={row.code}
                            readOnly={!editing}
                            onChange={(e) =>
                                patchRow(row.client_id, {
                                    code: e.target.value,
                                })
                            }
                        />
                        {codeErr && (
                            <p className="mt-0.5 text-xs text-destructive">
                                {codeErr}
                            </p>
                        )}
                    </div>
                );
            },
        },
        {
            id: 'name',
            header: t('Nama Parameter / Pemeriksaan'),
            width: 240,
            cell: (row) => {
                const index = indexByClientId.get(row.client_id) ?? 0;
                const isParent = parentIds.has(row.client_id);
                const nameErr = errors[`lab_parameters.${index}.name`]?.[0];
                const indentClass =
                    row.level === 2 ? 'pl-5' : row.level === 3 ? 'pl-10' : '';
                return (
                    <div>
                        <div
                            className={`flex items-center gap-1.5 ${indentClass}`}
                        >
                            <Input
                                aria-label={t('Nama parameter')}
                                value={row.name}
                                readOnly={!editing}
                                placeholder={t('Nama parameter')}
                                onChange={(e) =>
                                    patchRow(row.client_id, {
                                        name: e.target.value,
                                    })
                                }
                            />
                            {isParent && (
                                <Badge variant="secondary">{t('Induk')}</Badge>
                            )}
                        </div>
                        {nameErr && (
                            <p className="mt-0.5 text-xs text-destructive">
                                {nameErr}
                            </p>
                        )}
                    </div>
                );
            },
        },
        {
            id: 'unit',
            header: t('Satuan'),
            width: 112,
            cell: (row) => {
                if (parentIds.has(row.client_id)) return null;
                return (
                    <Input
                        aria-label={t('Satuan')}
                        value={row.unit}
                        readOnly={!editing}
                        placeholder={t('g/dL')}
                        onChange={(e) =>
                            patchRow(row.client_id, {
                                unit: e.target.value,
                                ucum_code: e.target.value,
                            })
                        }
                    />
                );
            },
        },
        {
            id: 'reference_value',
            header: t('Nilai Rujukan / Normal'),
            width: 176,
            cell: (row) => {
                if (parentIds.has(row.client_id)) return null;
                return (
                    <Input
                        aria-label={t('Nilai rujukan')}
                        value={row.reference_value}
                        readOnly={!editing}
                        placeholder={t('12.0 - 16.0')}
                        onChange={(e) =>
                            patchRow(row.client_id, {
                                reference_value: e.target.value,
                            })
                        }
                    />
                );
            },
        },
        {
            id: 'result_type',
            header: t('Tipe'),
            width: 112,
            cell: (row) => {
                if (parentIds.has(row.client_id)) return null;
                return editing ? (
                    <Select
                        aria-label={t('Tipe hasil')}
                        items={localizedResultTypes}
                        value={row.result_type}
                        onValueChange={(val) =>
                            patchRow(row.client_id, {
                                result_type: isLabResultType(val)
                                    ? val
                                    : 'teks',
                            })
                        }
                    />
                ) : (
                    <span>
                        {row.result_type === 'numerik'
                            ? t('Numerik')
                            : t('Teks')}
                    </span>
                );
            },
        },
        {
            id: 'loinc_code',
            header: t('LOINC'),
            width: 128,
            cell: (row) => {
                if (parentIds.has(row.client_id)) return null;
                return (
                    <Input
                        aria-label={t('Kode LOINC')}
                        value={row.loinc_code}
                        readOnly={!editing}
                        placeholder={t('718-7')}
                        onChange={(e) =>
                            patchRow(row.client_id, {
                                loinc_code: e.target.value,
                            })
                        }
                    />
                );
            },
        },
    ];

    if (editing) {
        columns.push({
            id: 'actions',
            header: t('Aksi'),
            width: 112,
            cell: (row) => (
                <div className="flex items-center justify-center gap-1">
                    {row.level < 3 && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => addChild(row)}
                        >
                            {t('+ Sub')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t('Hapus parameter')}
                        onClick={() => removeBranch(row.client_id)}
                    >
                        <Trash2 className="size-4 text-destructive" />
                    </Button>
                </div>
            ),
        });
    }

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2.5">
                <div>
                    <p className="text-sm font-medium">
                        {t('Struktur Parameter & Nilai Rujukan')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {t(
                            'Susun parameter hasil pemeriksaan lab secara bertingkat hingga 3 level. Klik + Sub pada baris induk untuk menambahkan sub-parameter.',
                        )}
                    </p>
                </div>
                {editing && (
                    <Button type="button" size="sm" onClick={addRoot}>
                        <Plus className="mr-1.5 size-4" />
                        {t('Tambah Parameter Utama')}
                    </Button>
                )}
            </div>

            {ordered.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-md border border-dashed py-10 text-center">
                    <FlaskConical className="mb-2 size-8 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                        {t('Belum ada parameter pemeriksaan.')}
                    </p>
                    {editing && (
                        <Button
                            type="button"
                            size="sm"
                            className="mt-3"
                            onClick={addRoot}
                        >
                            <Plus className="mr-1.5 size-4" />
                            {t('Tambah Parameter Pertama')}
                        </Button>
                    )}
                </div>
            ) : (
                <DataTable
                    data={ordered}
                    columns={columns}
                    getRowKey={(row) => row.client_id}
                    getRowLabel={(row) => row.name || row.code}
                />
            )}
        </div>
    );
}
