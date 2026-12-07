import type {
    MedicalRecordDraft,
    MedicalRecordShown,
} from './medical-record-panels.tsx';

type ServerData = MedicalRecordShown['data'];

export const WRITABLE_PANELS = [
    'anamnesis',
    'history',
    'status',
    'physical',
    'pain',
    'fall_risk',
    'dental',
    'findings',
    'anatomy',
    'other',
    'diagnoses',
    'prognosis',
    'procedures',
    'prescriptions',
    'discharge',
] as const;

export type WritablePanel = (typeof WRITABLE_PANELS)[number];

type DraftLike = Partial<MedicalRecordDraft> | ServerData;

function panelSlice(data: DraftLike, panel: WritablePanel): unknown {
    switch (panel) {
        case 'anamnesis':
            return {
                anamnesis: data.anamnesis,
                complaint_snomed: data.complaint_snomed,
            };
        case 'history':
            return {
                history: data.history,
                allergy: data.allergy,
                domain_snomed: (data.domain_snomed ?? []).filter(
                    (item) =>
                        item.domain === 'personal_history' ||
                        item.domain === 'allergy_substance' ||
                        item.domain === 'allergy_reaction',
                ),
            };
        case 'status':
            return data.status;
        case 'physical':
            return data.physical;
        case 'pain':
            return data.pain;
        case 'fall_risk':
            return data.fall_risk;
        case 'dental':
            return data.dental;
        case 'findings':
            return data.findings;
        case 'anatomy':
            return data.anatomy;
        case 'other':
            return {
                other: data.other,
                domain_snomed: (data.domain_snomed ?? []).filter(
                    (item) =>
                        item.domain !== 'personal_history' &&
                        item.domain !== 'allergy_substance' &&
                        item.domain !== 'allergy_reaction',
                ),
            };
        case 'diagnoses':
            return data.diagnoses;
        case 'prognosis':
            return {
                prognosis_id: data.prognosis_id,
                chronic_disease_ids: data.chronic_disease_ids,
            };
        case 'procedures':
            return data.procedures;
        case 'prescriptions':
            return data.prescriptions;
        case 'discharge':
            return data.discharge;
        default: {
            const unknown: never = panel;
            return unknown;
        }
    }
}

export function computeDirtyPanels(
    draft: DraftLike,
    baseline: DraftLike,
): WritablePanel[] {
    const dirty: WritablePanel[] = [];
    for (const panel of WRITABLE_PANELS) {
        const a = panelSlice(draft, panel);
        const b = panelSlice(baseline, panel);
        if (JSON.stringify(a) !== JSON.stringify(b)) {
            dirty.push(panel);
        }
    }
    return dirty;
}

function diffObjectFields(
    draftObj: Record<string, unknown> | undefined,
    baseObj: Record<string, unknown> | undefined,
): { fields: string[]; baseValues: Record<string, unknown> } {
    if (!draftObj) return { fields: [], baseValues: {} };
    const fields: string[] = [];
    const baseValues: Record<string, unknown> = {};
    const keys = new Set([
        ...Object.keys(draftObj),
        ...Object.keys(baseObj ?? {}),
    ]);
    for (const key of keys) {
        const nextVal = draftObj[key] ?? null;
        const prevVal = baseObj?.[key] ?? null;
        if (JSON.stringify(nextVal) !== JSON.stringify(prevVal)) {
            fields.push(key);
            baseValues[key] = prevVal;
        }
    }
    return { fields, baseValues };
}

export function buildDirtyPanelSavePayload(
    draft: MedicalRecordDraft,
    baseline: ServerData,
): MedicalRecordDraft & {
    changed_panels?: string[];
    base_versions?: Record<string, number>;
    changed_fields?: Record<string, string[]>;
    base_field_values?: Record<string, Record<string, unknown>>;
    line_deltas?: {
        diagnoses?: {
            added?: unknown[];
            removed_icd10_ids?: string[];
        };
    };
} {
    const dirty = computeDirtyPanels(draft, baseline);
    if (dirty.length === 0) {
        return draft;
    }

    const baseVersions: Record<string, number> = {};
    const changedFields: Record<string, string[]> = {};
    const baseFieldValues: Record<string, Record<string, unknown>> = {};
    const lineDeltas: {
        diagnoses?: {
            added?: unknown[];
            removed_icd10_ids?: string[];
        };
    } = {};
    const serverVersions = baseline.panel_versions ?? {};
    const patch: MedicalRecordDraft & {
        changed_panels?: string[];
        base_versions?: Record<string, number>;
        changed_fields?: Record<string, string[]>;
        base_field_values?: Record<string, Record<string, unknown>>;
        line_deltas?: {
            diagnoses?: {
                added?: unknown[];
                removed_icd10_ids?: string[];
            };
        };
    } = {
        id: baseline.id,
        version: baseline.version,
        changed_panels: dirty,
        base_versions: baseVersions,
        changed_fields: changedFields,
        base_field_values: baseFieldValues,
    };

    const recordScalarDiff = (
        panel: WritablePanel,
        dObj: Record<string, unknown> | undefined,
        bObj: Record<string, unknown> | undefined,
    ) => {
        const diff = diffObjectFields(dObj, bObj);
        if (diff.fields.length > 0) {
            changedFields[panel] = diff.fields;
            baseFieldValues[panel] = diff.baseValues;
        }
    };

    for (const panel of dirty) {
        baseVersions[panel] = serverVersions[panel] ?? 0;
        switch (panel) {
            case 'anamnesis':
                if (draft.anamnesis !== undefined) {
                    patch.anamnesis = draft.anamnesis;
                    recordScalarDiff(
                        'anamnesis',
                        draft.anamnesis,
                        baseline.anamnesis,
                    );
                }
                if (draft.complaint_snomed !== undefined)
                    patch.complaint_snomed = draft.complaint_snomed;
                break;
            case 'history':
                if (draft.history !== undefined) {
                    patch.history = draft.history;
                    recordScalarDiff(
                        'history',
                        draft.history,
                        baseline.history,
                    );
                }
                if (draft.allergy !== undefined) patch.allergy = draft.allergy;
                if (draft.domain_snomed !== undefined)
                    patch.domain_snomed = draft.domain_snomed;
                break;
            case 'status':
                if (draft.status !== undefined) {
                    patch.status = draft.status;
                    recordScalarDiff('status', draft.status, baseline.status);
                }
                break;
            case 'physical':
                if (draft.physical !== undefined) {
                    patch.physical = draft.physical;
                    recordScalarDiff(
                        'physical',
                        draft.physical,
                        baseline.physical,
                    );
                }
                break;
            case 'pain':
                if (draft.pain !== undefined) {
                    patch.pain = draft.pain;
                    recordScalarDiff('pain', draft.pain, baseline.pain);
                }
                break;
            case 'fall_risk':
                if (draft.fall_risk !== undefined) {
                    patch.fall_risk = draft.fall_risk;
                    recordScalarDiff(
                        'fall_risk',
                        draft.fall_risk,
                        baseline.fall_risk,
                    );
                }
                break;
            case 'dental':
                if (draft.dental !== undefined) {
                    patch.dental = draft.dental;
                    recordScalarDiff('dental', draft.dental, baseline.dental);
                }
                break;
            case 'findings':
                if (draft.findings !== undefined)
                    patch.findings = draft.findings;
                break;
            case 'anatomy':
                if (draft.anatomy !== undefined) patch.anatomy = draft.anatomy;
                break;
            case 'other':
                if (draft.other !== undefined) {
                    patch.other = draft.other;
                    recordScalarDiff('other', draft.other, baseline.other);
                }
                if (draft.domain_snomed !== undefined)
                    patch.domain_snomed = draft.domain_snomed;
                break;
            case 'diagnoses':
                if (draft.diagnoses !== undefined) {
                    patch.diagnoses = draft.diagnoses;
                    const baseByIcd = new Map(
                        (baseline.diagnoses ?? []).map((row) => [
                            row.icd10_id,
                            row,
                        ]),
                    );
                    const draftByIcd = new Map(
                        draft.diagnoses.map((row) => [row.icd10_id, row]),
                    );
                    const added = draft.diagnoses.filter((row) => {
                        const prev = baseByIcd.get(row.icd10_id);
                        return (
                            !prev ||
                            JSON.stringify(prev) !== JSON.stringify(row)
                        );
                    });
                    const removedIds = (baseline.diagnoses ?? [])
                        .filter((row) => !draftByIcd.has(row.icd10_id))
                        .map((row) => row.icd10_id)
                        .filter((id): id is string => typeof id === 'string');
                    lineDeltas.diagnoses = {
                        added,
                        removed_icd10_ids: removedIds,
                    };
                    patch.line_deltas = lineDeltas;
                }
                break;
            case 'prognosis':
                if (draft.prognosis_id !== undefined)
                    patch.prognosis_id = draft.prognosis_id;
                if (draft.chronic_disease_ids !== undefined)
                    patch.chronic_disease_ids = draft.chronic_disease_ids;
                break;
            case 'procedures':
                if (draft.procedures !== undefined)
                    patch.procedures = draft.procedures;
                break;
            case 'prescriptions':
                if (draft.prescriptions !== undefined)
                    patch.prescriptions = draft.prescriptions;
                break;
            case 'discharge':
                if (draft.discharge !== undefined)
                    patch.discharge = draft.discharge;
                break;
            default: {
                const unknown: never = panel;
                throw new Error(`Panel tidak dikenal: ${String(unknown)}`);
            }
        }
    }

    return patch;
}

export function mergeNonDirtyPanels(
    draft: MedicalRecordDraft,
    serverData: ServerData,
    dirtyPanels: readonly WritablePanel[],
): MedicalRecordDraft {
    const dirtySet = new Set<WritablePanel>(dirtyPanels);
    const merged: MedicalRecordDraft = {
        ...draft,
        id: serverData.id,
        version: serverData.version,
        panel_versions: {
            ...(serverData.panel_versions ?? {}),
        },
    };

    for (const panel of WRITABLE_PANELS) {
        if (dirtySet.has(panel)) continue;
        switch (panel) {
            case 'anamnesis':
                if (serverData.anamnesis !== undefined)
                    merged.anamnesis = serverData.anamnesis;
                if (serverData.complaint_snomed !== undefined)
                    merged.complaint_snomed = serverData.complaint_snomed;
                break;
            case 'history':
                if (serverData.history !== undefined)
                    merged.history = serverData.history;
                if (serverData.allergy !== undefined)
                    merged.allergy = serverData.allergy;
                if (
                    serverData.domain_snomed !== undefined &&
                    !dirtySet.has('other')
                ) {
                    merged.domain_snomed = serverData.domain_snomed;
                }
                break;
            case 'status':
                if (serverData.status !== undefined)
                    merged.status = serverData.status;
                break;
            case 'physical':
                if (serverData.physical !== undefined)
                    merged.physical = serverData.physical;
                break;
            case 'pain':
                if (serverData.pain !== undefined)
                    merged.pain = serverData.pain;
                break;
            case 'fall_risk':
                if (serverData.fall_risk !== undefined)
                    merged.fall_risk = serverData.fall_risk;
                break;
            case 'dental':
                if (serverData.dental !== undefined)
                    merged.dental = serverData.dental;
                break;
            case 'findings':
                if (serverData.findings !== undefined)
                    merged.findings = serverData.findings;
                break;
            case 'anatomy':
                if (serverData.anatomy !== undefined)
                    merged.anatomy = serverData.anatomy;
                break;
            case 'other':
                if (serverData.other !== undefined)
                    merged.other = serverData.other;
                if (
                    serverData.domain_snomed !== undefined &&
                    !dirtySet.has('history')
                ) {
                    merged.domain_snomed = serverData.domain_snomed;
                }
                break;
            case 'diagnoses':
                if (serverData.diagnoses !== undefined)
                    merged.diagnoses = serverData.diagnoses;
                break;
            case 'prognosis':
                if (serverData.prognosis_id !== undefined)
                    merged.prognosis_id = serverData.prognosis_id;
                if (serverData.chronic_disease_ids !== undefined)
                    merged.chronic_disease_ids = serverData.chronic_disease_ids;
                break;
            case 'procedures':
                if (serverData.procedures !== undefined)
                    merged.procedures = serverData.procedures;
                break;
            case 'prescriptions':
                if (serverData.prescriptions !== undefined)
                    merged.prescriptions = serverData.prescriptions;
                break;
            case 'discharge':
                if (serverData.discharge !== undefined)
                    merged.discharge = serverData.discharge;
                break;
            default: {
                const unknown: never = panel;
                throw new Error(`Panel tidak dikenal: ${String(unknown)}`);
            }
        }
    }

    return merged;
}
