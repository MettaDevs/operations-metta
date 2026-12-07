import { Checkbox } from '@operations-metta/ui/checkbox';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import type { DataTableColumn } from '@operations-metta/ui/data-table';
import { displayDate } from '@operations-metta/ui/date-picker';
import { DocumentLines } from '@operations-metta/ui/document-lines';
import {
    Field,
    FieldLabel,
    FieldLegend,
    FieldSet,
} from '@operations-metta/ui/field';
import { FormControl } from '@operations-metta/ui/form-control';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import type { LookupLoader } from '@operations-metta/ui/inline-lookup';
import {
    PageDialog,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import { useIncrementalList } from '@operations-metta/ui/use-incremental-list';
import type { ListLoader } from '@operations-metta/ui/use-incremental-list';
import { Check, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api, errorText, type ApiBody } from '@core/platform/shell/index.ts';
import { Icd10Card, type Icd10 } from '../../clinical/icd10/icd10-card.tsx';
import type {
    MedicalRecordDraft,
    MedicalRecordMetadata,
} from './medical-record-panels.tsx';

// Panel Riwayat Diagnosa, Diagnosa, dan Prognosa tab Rekam Medis poli sistem lama (rekammedis/Diagnosa.php), dalam
// urutan aslinya sesudah Lainnya. Baris diagnosa: Dokter / Tenaga Medis, Perawat / Bidan / Nutrisionist /
// Sanitarian, ICD-X, Jenis, Kasus, dan Posisi Gigi bila section memakai Pemeriksaan dasar gigi. Setiap panel tampil
// bila isi rekam medis memuatnya.

type Diagnosis = NonNullable<MedicalRecordDraft['diagnoses']>[number];
type Line = { index: number; row: Diagnosis };
type Reference = MedicalRecordMetadata['prognoses'][number];
type Practitioner = MedicalRecordMetadata['practitioners'][number];
type History = ApiBody<'healthcareDiagnosisHistory'>['data'][number];
type AiIcd10Suggestion = {
    code: string;
    name: string;
    reason?: string | null;
    non_spesialis?: boolean;
};

const offered = (rows: Reference[], current: string | null) =>
    rows.filter((row) => row.active || row.id === current);

const icd10Label = (icd10: Icd10) => `${icd10.code} - ${icd10.name}`;
const icd10Columns: DataTableColumn<Icd10>[] = [
    { id: 'code', header: 'Kode', width: 90, cell: (icd10) => icd10.code },
    { id: 'name', header: 'Nama', width: 360, cell: (icd10) => icd10.name },
];

function ReferenceCell({
    field,
    label,
    rows,
    value,
    error,
    onChange,
}: {
    field: string;
    label: string;
    rows: Reference[];
    value: string | null;
    error: string | undefined;
    onChange: (id: string) => void;
}): ReactNode {
    const current = rows.find((row) => row.id === value) ?? null;
    return (
        <FormControl error={error} data-error-field={field}>
            <InlineLookup
                label={label}
                required
                items={offered(rows, value)}
                value={current}
                displayValue={current?.name ?? ''}
                onValueChange={(row) => onChange(row.id)}
                getItemValue={(row) => row.id}
                getItemLabel={(row) => row.name}
                emptyMessage={`${label} tidak ditemukan.`}
                showDetails={false}
                showFullList={false}
                columns={[
                    {
                        id: 'name',
                        header: 'Nama',
                        width: 160,
                        cell: (row) => row.name,
                    },
                ]}
            />
        </FormControl>
    );
}

export function PractitionerCell({
    field,
    label,
    practitioners,
    fills,
    value,
    error,
    onChange,
}: {
    field: string;
    label: string;
    practitioners: Practitioner[];
    fills: (practitioner: Practitioner) => boolean;
    value: string | null;
    error: string | undefined;
    onChange: (id: string) => void;
}): ReactNode {
    const current = practitioners.find((row) => row.id === value) ?? null;
    return (
        <FormControl error={error} data-error-field={field}>
            <InlineLookup
                label={label}
                items={practitioners.filter(
                    (row) => (row.active && fills(row)) || row.id === value,
                )}
                value={current}
                displayValue={current?.name ?? ''}
                onValueChange={(row) => onChange(row.id)}
                getItemValue={(row) => row.id}
                getItemLabel={(row) => row.name}
                placeholder="Cari nama…"
                emptyMessage="Tenaga kesehatan tidak ditemukan."
                showDetails={false}
                columns={[
                    {
                        id: 'name',
                        header: 'Nama',
                        width: 220,
                        cell: (row) => row.name,
                    },
                    {
                        id: 'profession',
                        header: 'Profesi',
                        width: 120,
                        cell: (row) => row.profession,
                    },
                ]}
            />
        </FormControl>
    );
}

function DiagnosisHistory({
    destinationId,
}: {
    destinationId: string;
}): ReactNode {
    const loader = useCallback<ListLoader<History>>(
        async ({ query, cursor, sort, signal }) => {
            const { body } = await api.healthcareDiagnosisHistory(
                {
                    params: { id: destinationId },
                    query: {
                        q: query,
                        ...(cursor ? { cursor } : {}),
                        ...(sort
                            ? { sort: sort.columnId, direction: sort.direction }
                            : {}),
                    },
                },
                { signal },
            );
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [destinationId],
    );
    const list = useIncrementalList({
        loadItems: loader,
        query: '',
        getKey: (row) => row.id,
    });
    return (
        <DataTable
            data={list.items}
            getRowKey={(row) => row.id}
            getRowLabel={(row) => `${row.date} ${row.icd10_code}`}
            showRowNumbers
            scrollMode="inline"
            sort={list.sort}
            onSortChange={list.onSortChange}
            serverSort
            incremental={list}
            emptyMessage="Belum ada diagnosa dari kunjungan lain pasien ini."
            columns={[
                {
                    id: 'date',
                    header: 'Tanggal',
                    width: 110,
                    cell: (row) => (
                        <DataTableText>{displayDate(row.date)}</DataTableText>
                    ),
                    sortValue: (row) => row.date,
                },
                {
                    id: 'doctor',
                    header: 'Dokter / Tenaga Medis',
                    width: 200,
                    cell: (row) => (
                        <DataTableText>{row.doctor_name ?? '—'}</DataTableText>
                    ),
                },
                {
                    id: 'nurse',
                    header: 'Perawat / Bidan / Nutrisionist / Sanitarian',
                    width: 200,
                    cell: (row) => (
                        <DataTableText>{row.nurse_name ?? '—'}</DataTableText>
                    ),
                },
                {
                    id: 'icd10_code',
                    header: 'ICD-X',
                    width: 280,
                    cell: (row) => (
                        <DataTableText>
                            {`${row.icd10_code} - ${row.icd10_name}`}
                        </DataTableText>
                    ),
                    sortValue: (row) => row.icd10_code,
                },
                {
                    id: 'type',
                    header: 'Jenis',
                    width: 110,
                    cell: (row) => (
                        <DataTableText>{row.type_name}</DataTableText>
                    ),
                },
                {
                    id: 'case',
                    header: 'Kasus',
                    width: 90,
                    cell: (row) => (
                        <DataTableText>{row.case_name}</DataTableText>
                    ),
                },
            ]}
        />
    );
}

export function DiagnosisPanels({
    destinationId,
    draft,
    setDraft,
    metadata,
    errors,
    disabled,
}: {
    destinationId: string;
    draft: MedicalRecordDraft;
    setDraft: (
        update: (draft: MedicalRecordDraft) => MedicalRecordDraft,
    ) => void;
    metadata: MedicalRecordMetadata;
    errors: Record<string, string[]>;
    disabled: boolean;
}): ReactNode {
    const [selected, setSelected] = useState<number[]>([]);
    const [creatingFor, setCreatingFor] = useState<number | null>(null);
    const [aiSuggestions, setAiSuggestions] = useState<AiIcd10Suggestion[]>([]);
    const [aiName, setAiName] = useState('Asisten AI');
    const [applyingCode, setApplyingCode] = useState<string | null>(null);
    const [aiError, setAiError] = useState<string | null>(null);

    useEffect(() => {
        const handler = (event: Event) => {
            if (!(event instanceof CustomEvent)) return;
            const detail: unknown = event.detail;
            if (
                !detail ||
                typeof detail !== 'object' ||
                Array.isArray(detail)
            ) {
                return;
            }
            const detailMap = Object.fromEntries(Object.entries(detail));
            const rawList = detailMap.suggestions;
            if (!Array.isArray(rawList)) return;
            const parsed: AiIcd10Suggestion[] = [];
            for (const entry of rawList) {
                if (!entry || typeof entry !== 'object') continue;
                const obj = Object.fromEntries(Object.entries(entry));
                const code =
                    typeof obj.code === 'string' ? obj.code.trim() : '';
                const name =
                    typeof obj.name === 'string' ? obj.name.trim() : '';
                if (!code || !name) continue;
                parsed.push({
                    code,
                    name,
                    reason:
                        typeof obj.reason === 'string' && obj.reason.trim()
                            ? obj.reason.trim()
                            : null,
                    non_spesialis: obj.non_spesialis === true,
                });
            }
            setAiName(
                typeof detailMap.aiName === 'string' && detailMap.aiName.trim()
                    ? detailMap.aiName.trim()
                    : 'Asisten AI',
            );
            setAiSuggestions(parsed);
            setAiError(null);
        };
        window.addEventListener('metta:ai-suggest-diagnosis-icd10', handler);
        return () =>
            window.removeEventListener(
                'metta:ai-suggest-diagnosis-icd10',
                handler,
            );
    }, []);
    const error = (field: string) => errors[field]?.join(' ');
    const diagnoses = draft.diagnoses;
    const usesDental = draft.dental !== undefined;
    const lines: Line[] = (diagnoses ?? []).map((row, index) => ({
        index,
        row,
    }));
    const change = (index: number, values: Partial<Diagnosis>) =>
        setDraft((current) => ({
            ...current,
            diagnoses: (current.diagnoses ?? []).map((row, position) =>
                position === index ? { ...row, ...values } : row,
            ),
        }));
    // Baris baru membawa dokter dan perawat anamnesis, sama dengan Tambah.
    const addDiagnoses = (icd10s: (Icd10 | null)[]) =>
        setDraft((current) => ({
            ...current,
            diagnoses: [
                ...(current.diagnoses ?? []),
                ...icd10s.map((icd10) => ({
                    icd10_id: icd10?.id ?? null,
                    icd10_code: icd10?.code ?? null,
                    icd10_name: icd10?.name ?? null,
                    type_id: null,
                    case_id: null,
                    doctor_id: current.anamnesis?.doctor_id ?? null,
                    nurse_id: current.anamnesis?.nurse_id ?? null,
                    ...(usesDental ? { tooth_position: null } : {}),
                })),
            ],
        }));
    const pickIcd10 = (index: number, icd10: Icd10) =>
        change(index, {
            icd10_id: icd10.id,
            icd10_code: icd10.code,
            icd10_name: icd10.name,
        });
    const applyAiSuggestion = async (suggestion: AiIcd10Suggestion) => {
        if (disabled || applyingCode) return;
        const alreadyChosen = (diagnoses ?? []).some(
            (row) =>
                row.icd10_code?.trim().toUpperCase() ===
                suggestion.code.trim().toUpperCase(),
        );
        if (alreadyChosen) return;
        setApplyingCode(suggestion.code);
        setAiError(null);
        try {
            const { body: existingList } = await api.healthcareIcd10List({
                query: { q: suggestion.code, status: 'active' },
            });
            let resolved: Icd10 | undefined = existingList.data.find(
                (item) =>
                    item.code.trim().toUpperCase() ===
                    suggestion.code.trim().toUpperCase(),
            );
            if (!resolved) {
                if (!metadata.permissions.create_icd10) {
                    setAiError(
                        `Kode ${suggestion.code} belum ada di master ICD-10 dan Anda belum memiliki izin menambahkannya.`,
                    );
                    return;
                }
                try {
                    const { body: created } = await api.healthcareIcd10Create({
                        body: {
                            code: suggestion.code,
                            name: suggestion.name,
                            is_active: true,
                        },
                    });
                    resolved = created.data;
                } catch (err) {
                    const { body: retryList } = await api.healthcareIcd10List({
                        query: { q: suggestion.code, status: 'active' },
                    });
                    resolved = retryList.data.find(
                        (item) =>
                            item.code.trim().toUpperCase() ===
                            suggestion.code.trim().toUpperCase(),
                    );
                    if (!resolved) {
                        setAiError(
                            errorText(
                                err,
                                `Gagal memilih kode ${suggestion.code}.`,
                            ),
                        );
                        return;
                    }
                }
            }
            const picked = resolved;
            setDraft((current) => {
                const currentRows = current.diagnoses ?? [];
                const emptyIdx = currentRows.findIndex((row) => !row.icd10_id);
                if (emptyIdx !== -1) {
                    return {
                        ...current,
                        diagnoses: currentRows.map((row, position) =>
                            position === emptyIdx
                                ? {
                                      ...row,
                                      icd10_id: picked.id,
                                      icd10_code: picked.code,
                                      icd10_name: picked.name,
                                  }
                                : row,
                        ),
                    };
                }
                return {
                    ...current,
                    diagnoses: [
                        ...currentRows,
                        {
                            icd10_id: picked.id,
                            icd10_code: picked.code,
                            icd10_name: picked.name,
                            type_id: null,
                            case_id: null,
                            doctor_id: current.anamnesis?.doctor_id ?? null,
                            nurse_id: current.anamnesis?.nurse_id ?? null,
                            ...(usesDental ? { tooth_position: null } : {}),
                        },
                    ],
                };
            });
            window.dispatchEvent(
                new CustomEvent('metta:ai-behavior-signal', {
                    detail: {
                        signal: 'accept',
                        intentId: 'exam_fill_lainnya_icd',
                    },
                }),
            );
        } catch (err) {
            setAiError(errorText(err, `Gagal memuat kode ${suggestion.code}.`));
        } finally {
            setApplyingCode(null);
        }
    };
    const loadIcd10 = useCallback<LookupLoader<Icd10>>(
        async ({ query, cursor, signal }) => {
            const { body } = await api.healthcareIcd10List(
                {
                    query: {
                        q: query,
                        status: 'active',
                        ...(cursor ? { cursor } : {}),
                    },
                },
                { signal },
            );
            return { items: body.data, nextCursor: body.next_cursor };
        },
        [],
    );
    const field = (index: number, name: keyof Diagnosis) =>
        `diagnoses.${index}.${name}`;
    const chronicDiseaseIds = draft.chronic_disease_ids;
    const chronic = new Set(chronicDiseaseIds);
    const prognosisId = draft.prognosis_id ?? null;
    const prognosis =
        metadata.prognoses.find((row) => row.id === prognosisId) ?? null;

    return (
        <CollapsibleSectionGroup defaultValue={['diagnoses', 'prognosis']}>
            {diagnoses && (
                <CollapsibleSection value="history" title="Riwayat Diagnosa">
                    <DiagnosisHistory destinationId={destinationId} />
                </CollapsibleSection>
            )}

            {diagnoses && (
                <CollapsibleSection
                    value="diagnoses"
                    title="Diagnosa"
                    keepMounted
                >
                    <DocumentLines
                        title="Diagnosa"
                        data={lines}
                        getRowKey={(line) => line.index}
                        getRowLabel={(line) =>
                            line.row.icd10_code
                                ? `${line.row.icd10_code} ${line.row.icd10_name ?? ''}`
                                : `Diagnosa ${line.index + 1}`
                        }
                        showRowNumbers
                        readOnly={disabled}
                        disabled={disabled}
                        selection={
                            disabled
                                ? undefined
                                : {
                                      selectedKeys: selected,
                                      onSelectedKeysChange: (keys) =>
                                          setSelected(keys.map(Number)),
                                  }
                        }
                        onAddRow={() => addDiagnoses([null])}
                        selectRecords={
                            disabled
                                ? undefined
                                : {
                                      noun: 'diagnosa',
                                      loadItems: loadIcd10,
                                      columns: icd10Columns,
                                      getItemValue: (icd10) => icd10.id,
                                      getItemLabel: icd10Label,
                                      focusColumnId: 'type_id',
                                      onAdd: addDiagnoses,
                                  }
                        }
                        onDeleteRows={(removed) =>
                            setDraft((current) => ({
                                ...current,
                                diagnoses: (current.diagnoses ?? []).filter(
                                    (_, position) =>
                                        !removed.some(
                                            (line) => line.index === position,
                                        ),
                                ),
                            }))
                        }
                        emptyMessage={
                            disabled
                                ? 'Belum ada diagnosa.'
                                : 'Belum ada diagnosa. Pilih Tambah atau Tambah banyak untuk menambahkan baris.'
                        }
                        columns={[
                            {
                                id: 'doctor_id',
                                header: 'Dokter / Tenaga Medis',
                                content: 'control',
                                minWidth: 200,
                                cell: ({ index, row }) => (
                                    <PractitionerCell
                                        field={field(index, 'doctor_id')}
                                        label="Dokter / Tenaga Medis"
                                        practitioners={metadata.practitioners}
                                        fills={(item) =>
                                            item.fills_medical_staff
                                        }
                                        value={row.doctor_id}
                                        error={error(field(index, 'doctor_id'))}
                                        onChange={(id) =>
                                            change(index, { doctor_id: id })
                                        }
                                    />
                                ),
                            },
                            {
                                id: 'nurse_id',
                                header: 'Perawat / Bidan / Nutrisionist / Sanitarian',
                                content: 'control',
                                minWidth: 200,
                                cell: ({ index, row }) => (
                                    <PractitionerCell
                                        field={field(index, 'nurse_id')}
                                        label="Perawat / Bidan / Nutrisionist / Sanitarian"
                                        practitioners={metadata.practitioners}
                                        fills={(item) => item.fills_nurse}
                                        value={row.nurse_id}
                                        error={error(field(index, 'nurse_id'))}
                                        onChange={(id) =>
                                            change(index, { nurse_id: id })
                                        }
                                    />
                                ),
                            },
                            {
                                id: 'icd10_id',
                                header: 'ICD-X',
                                content: 'control',
                                minWidth: 260,
                                cell: ({ index, row }) => {
                                    const current: Icd10 | null = row.icd10_id
                                        ? {
                                              id: row.icd10_id,
                                              code: row.icd10_code ?? '',
                                              name: row.icd10_name ?? '',
                                              is_active: true,
                                              version: 0,
                                          }
                                        : null;
                                    return (
                                        <FormControl
                                            error={error(
                                                field(index, 'icd10_id'),
                                            )}
                                            data-error-field={field(
                                                index,
                                                'icd10_id',
                                            )}
                                        >
                                            <InlineLookup
                                                label="ICD-X"
                                                required
                                                loadItems={loadIcd10}
                                                value={current}
                                                displayValue={
                                                    current
                                                        ? `${current.code} - ${current.name}`
                                                        : ''
                                                }
                                                onValueChange={(icd10) =>
                                                    pickIcd10(index, icd10)
                                                }
                                                getItemValue={(icd10) =>
                                                    icd10.id
                                                }
                                                getItemLabel={icd10Label}
                                                placeholder="Cari kode atau nama…"
                                                emptyMessage={
                                                    metadata.permissions
                                                        .create_icd10
                                                        ? 'Kode ICD-10 tidak ditemukan. Pilih Baru untuk menambahkan.'
                                                        : 'Kode ICD-10 tidak ditemukan.'
                                                }
                                                popupClassName="w-[36rem]"
                                                showDetails={false}
                                                columns={icd10Columns}
                                                onCreate={
                                                    metadata.permissions
                                                        .create_icd10
                                                        ? () =>
                                                              setCreatingFor(
                                                                  index,
                                                              )
                                                        : undefined
                                                }
                                            />
                                        </FormControl>
                                    );
                                },
                            },
                            {
                                id: 'type_id',
                                header: 'Jenis',
                                content: 'control',
                                minWidth: 140,
                                cell: ({ index, row }) => (
                                    <ReferenceCell
                                        field={field(index, 'type_id')}
                                        label="Jenis"
                                        rows={metadata.diagnosis_types}
                                        value={row.type_id}
                                        error={error(field(index, 'type_id'))}
                                        onChange={(id) =>
                                            change(index, { type_id: id })
                                        }
                                    />
                                ),
                            },
                            {
                                id: 'case_id',
                                header: 'Kasus',
                                content: 'control',
                                minWidth: 120,
                                cell: ({ index, row }) => (
                                    <ReferenceCell
                                        field={field(index, 'case_id')}
                                        label="Kasus"
                                        rows={metadata.diagnosis_cases}
                                        value={row.case_id}
                                        error={error(field(index, 'case_id'))}
                                        onChange={(id) =>
                                            change(index, { case_id: id })
                                        }
                                    />
                                ),
                            },
                            ...(usesDental
                                ? [
                                      {
                                          id: 'tooth_position',
                                          header: 'Posisi Gigi',
                                          content: 'control' as const,
                                          minWidth: 120,
                                          cell: ({ index, row }: Line) => (
                                              <FormControl
                                                  error={error(
                                                      field(
                                                          index,
                                                          'tooth_position',
                                                      ),
                                                  )}
                                              >
                                                  <Input
                                                      id={field(
                                                          index,
                                                          'tooth_position',
                                                      )}
                                                      label="Posisi Gigi"
                                                      maxLength={50}
                                                      value={
                                                          row.tooth_position ??
                                                          ''
                                                      }
                                                      onChange={(event) =>
                                                          change(index, {
                                                              tooth_position:
                                                                  event.target
                                                                      .value ||
                                                                  null,
                                                          })
                                                      }
                                                  />
                                              </FormControl>
                                          ),
                                      },
                                  ]
                                : []),
                        ]}
                    />
                    {aiSuggestions.length > 0 && !disabled && (
                        <div
                            data-ai-suggestions="icd10"
                            className="mt-3 space-y-1.5 rounded-md border border-primary/25 bg-primary/5 px-3 py-2"
                        >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                    <Sparkles className="size-3 text-primary" />
                                    <span>
                                        Suggested by {aiName} · Klik pilihan
                                        ICD-10 langsung tanpa search
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    aria-label="Tutup saran ICD-10"
                                    onClick={() => {
                                        setAiSuggestions([]);
                                        setAiError(null);
                                    }}
                                    className="rounded p-0.5 text-muted-foreground hover:bg-background/80 hover:text-foreground"
                                >
                                    <X className="size-3.5" />
                                </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {aiSuggestions.map((item) => {
                                    const selectedAlready = (
                                        diagnoses ?? []
                                    ).some(
                                        (row) =>
                                            row.icd10_code
                                                ?.trim()
                                                .toUpperCase() ===
                                            item.code.trim().toUpperCase(),
                                    );
                                    const isApplying =
                                        applyingCode === item.code;
                                    return (
                                        <button
                                            key={item.code}
                                            type="button"
                                            title={
                                                item.reason ??
                                                `${item.code} - ${item.name}`
                                            }
                                            disabled={
                                                selectedAlready ||
                                                applyingCode !== null
                                            }
                                            onClick={() =>
                                                void applyAiSuggestion(item)
                                            }
                                            className={
                                                selectedAlready
                                                    ? 'inline-flex items-center gap-1.5 rounded-md border border-emerald-600/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-foreground'
                                                    : 'inline-flex items-center gap-1.5 rounded-md border border-primary/35 bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/10 disabled:opacity-60'
                                            }
                                        >
                                            {isApplying ? (
                                                <Loader2 className="size-3 animate-spin text-primary" />
                                            ) : selectedAlready ? (
                                                <Check className="size-3 text-success" />
                                            ) : (
                                                <Plus className="size-3 text-primary" />
                                            )}
                                            <code className="font-mono font-semibold text-primary">
                                                {item.code}
                                            </code>
                                            <span>{item.name}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {aiError && (
                                <p
                                    role="alert"
                                    className="text-xs text-destructive"
                                >
                                    {aiError}
                                </p>
                            )}
                        </div>
                    )}
                    {creatingFor !== null && (
                        <PageDialog
                            open
                            onOpenChange={(next) => {
                                if (!next) setCreatingFor(null);
                            }}
                        >
                            <PageDialogContent title="ICD-10">
                                <Icd10Card
                                    icd10={null}
                                    permissions={{
                                        create: true,
                                        update: false,
                                        delete: false,
                                    }}
                                    onSaved={(icd10) => {
                                        pickIcd10(creatingFor, icd10);
                                        setCreatingFor(null);
                                    }}
                                    onClose={() => setCreatingFor(null)}
                                />
                            </PageDialogContent>
                        </PageDialog>
                    )}
                </CollapsibleSection>
            )}

            {chronicDiseaseIds && (
                <CollapsibleSection
                    value="prognosis"
                    title="Prognosa"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <FormControl
                            error={error('prognosis_id')}
                            data-error-field="prognosis_id"
                        >
                            <InlineLookup
                                label="Prognosa"
                                items={offered(metadata.prognoses, prognosisId)}
                                value={prognosis}
                                displayValue={prognosis?.name ?? ''}
                                onValueChange={(row) =>
                                    setDraft((current) => ({
                                        ...current,
                                        prognosis_id: row.id,
                                    }))
                                }
                                getItemValue={(row) => row.id}
                                getItemLabel={(row) => row.name}
                                emptyMessage="Prognosa tidak ditemukan."
                                popupClassName="w-[32rem]"
                                showDetails={false}
                                showFullList={false}
                                columns={[
                                    {
                                        id: 'name',
                                        header: 'Nama',
                                        width: 440,
                                        cell: (row) => row.name,
                                    },
                                ]}
                            />
                        </FormControl>
                        <FieldSet>
                            <FieldLegend variant="label">
                                Tandai Penyakit Kronis
                            </FieldLegend>
                            <div className="gap-x-6 sm:columns-2">
                                {metadata.chronic_diseases
                                    .filter(
                                        (row) =>
                                            row.active || chronic.has(row.id),
                                    )
                                    .map((row) => (
                                        <Field
                                            key={row.id}
                                            orientation="horizontal"
                                            className="mb-2 w-auto break-inside-avoid"
                                        >
                                            <Checkbox
                                                id={`chronic-${row.id}`}
                                                checked={chronic.has(row.id)}
                                                onCheckedChange={(checked) =>
                                                    setDraft((current) => ({
                                                        ...current,
                                                        chronic_disease_ids:
                                                            checked === true
                                                                ? [
                                                                      ...(current.chronic_disease_ids ??
                                                                          []),
                                                                      row.id,
                                                                  ]
                                                                : (
                                                                      current.chronic_disease_ids ??
                                                                      []
                                                                  ).filter(
                                                                      (id) =>
                                                                          id !==
                                                                          row.id,
                                                                  ),
                                                    }))
                                                }
                                            />
                                            <FieldLabel
                                                htmlFor={`chronic-${row.id}`}
                                            >
                                                {row.name}
                                            </FieldLabel>
                                        </Field>
                                    ))}
                            </div>
                        </FieldSet>
                    </div>
                </CollapsibleSection>
            )}
        </CollapsibleSectionGroup>
    );
}
