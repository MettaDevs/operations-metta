import { ActionButton } from '@operations-metta/ui/action-button';
import { Button } from '@operations-metta/ui/button';
import { Checkbox } from '@operations-metta/ui/checkbox';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { FieldLegend, FieldSet } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import { Label } from '@operations-metta/ui/label';
import { RadioGroup, RadioGroupItem } from '@operations-metta/ui/radio-group';
import { Select } from '@operations-metta/ui/select';
import { Slider } from '@operations-metta/ui/slider';
import { Textarea } from '@operations-metta/ui/textarea';
import {
    Pencil,
    Redo2,
    RefreshCw,
    Sparkles,
    Trash2,
    Undo2,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, type ApiBody } from '@core/platform/shell/index.ts';
import { AllergyLines } from './allergy-panels.tsx';
import {
    CrossFieldSuggestionList,
    DomainSnomedStrip,
} from './domain-snomed-strip.tsx';
import type {
    ClinicalDomainSnomedItem,
    CrossFieldSuggestion,
    DomainSnomedSourceField,
} from '../../clinical/snomed/snomed.schema.ts';

// Panel tab Rekam Medis poli sistem lama (rekammedis/index.php), dalam urutan dan susunan kolom aslinya: Anamnesa,
// Riwayat penyakit dan alergi, Status fisik, Periksa fisik, Asesmen nyeri, Risiko jatuh, Pemeriksaan dasar gigi, Keadaan
// fisik, Anatomi tubuh, dan Lainnya. Panel tampil bila isi rekam medis memuatnya, yaitu bila section tujuan memakainya.

export type MedicalRecordMetadata = ApiBody<'healthcareMedicalRecordMetadata'>;
export type MedicalRecordShown = ApiBody<'healthcareMedicalRecordShow'>;
type RecordData = MedicalRecordShown['data'];
type Context = MedicalRecordShown['context'];
type Option = { code: string; name: string; color: string | null };
type Practitioner = MedicalRecordMetadata['practitioners'][number];

// Isian angka disimpan apa adanya selama diketik; server yang memeriksanya.
type Loose<T> = T extends number
    ? number | string
    : T extends (infer U)[]
      ? Loose<U>[]
      : T extends object
        ? { [K in keyof T]: Loose<T[K]> }
        : T;
export type MedicalRecordDraft = Loose<RecordData>;
type Panel = Exclude<
    keyof MedicalRecordDraft,
    | 'id'
    | 'version'
    | 'complaint_snomed'
    | 'domain_snomed'
    | 'findings'
    | 'anatomy'
    | 'diagnoses'
    | 'prognosis_id'
    | 'chronic_disease_ids'
    | 'procedures'
    | 'prescriptions'
>;
type ComplaintSnomedRow = NonNullable<
    MedicalRecordDraft['complaint_snomed']
>[number];

type ComplaintField = 'chief_complaint' | 'additional_complaint';

type FieldSnomedMeta = {
    source: 'auto' | 'ai';
    aiName?: string;
    previous?: ComplaintSnomedRow[];
    loading: boolean;
};

function isLiteralSubstring(sourceText: string, span: string): boolean {
    const cleanSource = sourceText.toLowerCase().replace(/\s+/g, ' ').trim();
    const cleanSpan = span.toLowerCase().replace(/\s+/g, ' ').trim();
    return cleanSpan.length > 0 && cleanSource.includes(cleanSpan);
}

// Idempotent per-field reconciliation: preserves verified AI (`closed_pool_llm`) and manual
// (`manual_clinician`) chips whose `source_span` still exists in `fieldText`, and suppresses
// duplicate `narrative_only` chips for those already-covered spans.
function reconcileFieldSnomedItems(
    existingFieldItems: ComplaintSnomedRow[],
    incomingFieldItems: ComplaintSnomedRow[],
    fieldText: string,
): { items: ComplaintSnomedRow[]; remainingUnresolved: number } {
    const preserved = existingFieldItems.filter(
        (item) =>
            item.status === 'matched' &&
            Boolean(item.snomed_code) &&
            (item.method === 'manual_clinician' ||
                item.method === 'closed_pool_llm') &&
            isLiteralSubstring(fieldText, item.source_span),
    );
    const seenMatched = new Set(
        preserved.map((item) => `${item.snomed_code}:${item.assertion}`),
    );
    const preservedSpans = preserved.map((item) =>
        item.source_span.toLowerCase().replace(/\s+/g, ' ').trim(),
    );
    const preservedTerms = preserved.map((item) =>
        item.term_id.toLowerCase().replace(/\s+/g, ' ').trim(),
    );

    const merged: ComplaintSnomedRow[] = [...preserved];
    let remainingUnresolved = 0;

    for (const item of incomingFieldItems) {
        if (item.status === 'matched' && item.snomed_code) {
            const key = `${item.snomed_code}:${item.assertion}`;
            if (seenMatched.has(key)) continue;
            seenMatched.add(key);
            merged.push(item);
            continue;
        }
        const normSpan = item.source_span
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
        const normTerm = item.term_id.toLowerCase().replace(/\s+/g, ' ').trim();
        const fullyContainedByPreserved =
            preservedSpans.some(
                (s) => s === normSpan || s.includes(normSpan),
            ) || preservedTerms.some((t) => t === normTerm);
        let coveredBySubtraction = false;
        if (!fullyContainedByPreserved) {
            let residual = normSpan;
            for (const s of preservedSpans) {
                if (s && residual.includes(s)) {
                    residual = residual.replace(s, ' ');
                }
            }
            const leftoverTokens = residual
                .replace(/[^a-z0-9]+/g, ' ')
                .trim()
                .split(/\s+/)
                .filter(
                    (tok) =>
                        tok.length >= 3 &&
                        ![
                            'dan',
                            'yang',
                            'pada',
                            'dengan',
                            'untuk',
                            'dari',
                            'serta',
                            'seta',
                            'ada',
                            'juga',
                        ].includes(tok),
                );
            coveredBySubtraction = leftoverTokens.length === 0;
        }
        const alreadyCovered =
            fullyContainedByPreserved || coveredBySubtraction;
        if (alreadyCovered) continue;
        merged.push(item);
        if (
            item.status === 'needs_review' ||
            (item.status === 'narrative_only' &&
                !item.reason?.startsWith('Alasan kunjungan'))
        ) {
            remainingUnresolved += 1;
        }
    }

    return { items: merged, remainingUnresolved };
}

function replaceFieldSnomedRows(
    allItems: ComplaintSnomedRow[],
    field: ComplaintField,
    nextFieldItems: ComplaintSnomedRow[],
): ComplaintSnomedRow[] {
    const others = allItems.filter((item) => item.source_field !== field);
    return field === 'chief_complaint'
        ? [...nextFieldItems, ...others]
        : [...others, ...nextFieldItems];
}

function replaceDomainSnomedRows(
    allItems: ClinicalDomainSnomedItem[],
    sourceField: DomainSnomedSourceField,
    nextFieldItems: ClinicalDomainSnomedItem[],
): ClinicalDomainSnomedItem[] {
    const others = allItems.filter((item) => item.source_field !== sourceField);
    return [
        ...others,
        ...nextFieldItems.map((item) => ({
            ...item,
            source_field: sourceField,
        })),
    ];
}

function numberOf(value: number | string | null): number | null {
    if (value === null || value === '') return null;
    const number =
        typeof value === 'number' ? value : Number(value.replace(',', '.'));
    return Number.isFinite(number) ? number : null;
}

const textOf = (value: number | string | null) =>
    value === null ? '' : String(value);
const valueOf = (value: string) => (value === '' ? null : value);

// IMT dan hasilnya seperti sistem lama: BB / (TB/100)², dua desimal; ≤18,5 Kurus, ≤25 Normal, ≤30 Gemuk, selain itu
// Obesitas.
function bodyMassIndex(height: number | null, weight: number | null) {
    if (!height || !weight) return null;
    const value = Math.round((weight / (height / 100) ** 2) * 100) / 100;
    const result =
        value <= 18.5
            ? 'Kurus'
            : value <= 25
              ? 'Normal'
              : value <= 30
                ? 'Gemuk'
                : 'Obesitas';
    return { value, result };
}

// MAP sistem lama: 1/3 sistole + 2/3 diastole, dua desimal.
function meanArterialPressure(
    systolic: number | null,
    diastolic: number | null,
) {
    if (systolic === null || diastolic === null) return null;
    return (systolic / 3 + (diastolic * 2) / 3).toFixed(2);
}

// Skala nyeri sistem lama.
function painLabel(scale: number): string {
    if (scale === 0) return 'Tidak Ada Nyeri';
    if (scale <= 2) return 'Nyeri Ringan';
    if (scale <= 5) return 'Nyeri Sedang';
    if (scale <= 8) return 'Nyeri Tinggi';
    return 'Nyeri Sangat Hebat';
}

// Hasil Get Up and Go sistem lama: jumlah jawaban Ya.
export const fallRiskResults = [
    { label: 'Tidak Beresiko', className: 'bg-emerald-600 text-white' },
    { label: 'Resiko Rendah', className: 'bg-amber-500 text-white' },
    { label: 'Resiko Tinggi', className: 'bg-red-600 text-white' },
];

// Isian Pemeriksaan dasar gigi dalam urutan PemeriksaanGigiDasar.php: Extraoral lalu Intraoral, dengan kelompok
// pilihannya. Dipakai panel ini dan CPPT.
export const dentalSections = [
    [
        'Pemeriksaan extraoral',
        [
            ['swelling', 'Bengkak', 'gigi_bengkak'],
            ['consistency', 'Konsistensi', 'gigi_konsistensi'],
            ['skin_color', 'Warna kulit', 'gigi_warna_kulit'],
            ['skin_temperature', 'Suhu kulit', 'gigi_suhu_kulit'],
        ],
    ],
    [
        'Pemeriksaan intraoral',
        [
            ['mobility', 'Goyang', 'gigi_goyang'],
            ['gum_color', 'Warna gusi', 'gigi_warna_gusi'],
            ['caries', 'Karies gigi', 'gigi_karies'],
            ['intraoral_swelling', 'Pembengkakan', 'gigi_pembengkakan'],
            ['percussion', 'Perkusi', 'gigi_perkusi'],
            ['pressure', 'Druk', 'gigi_druk'],
            ['palpation', 'Palpasi', 'gigi_palpasi'],
            ['caries_status', 'Status karies', 'gigi_status_karies'],
        ],
    ],
] as const;

function TextField({
    id,
    label,
    value,
    error,
    rows = 2,
    onChange,
}: {
    id: string;
    label: string;
    value: string | null;
    error: string | undefined;
    rows?: number;
    onChange: (value: string | null) => void;
}): ReactNode {
    return (
        <FormControl error={error}>
            <Textarea
                id={id}
                label={label}
                rows={rows}
                value={value ?? ''}
                aria-invalid={error ? true : undefined}
                onChange={(event) => onChange(valueOf(event.target.value))}
            />
        </FormControl>
    );
}

function LineField({
    id,
    label,
    value,
    error,
    required = false,
    readOnly = false,
    numeric = false,
    onChange,
}: {
    id: string;
    label: string;
    value: number | string | null;
    error?: string | undefined;
    required?: boolean;
    readOnly?: boolean;
    numeric?: boolean;
    onChange?: (value: string | null) => void;
}): ReactNode {
    return (
        <FormControl error={error}>
            <Input
                id={id}
                label={label}
                required={required}
                readOnly={readOnly}
                inputMode={numeric ? 'decimal' : undefined}
                value={textOf(value)}
                aria-invalid={error ? true : undefined}
                onChange={(event) => onChange?.(valueOf(event.target.value))}
            />
        </FormControl>
    );
}

function OptionField({
    field,
    label,
    options,
    value,
    error,
    required = false,
    scored = false,
    onChange,
}: {
    field: string;
    label: string;
    options: Option[];
    value: string | null;
    error: string | undefined;
    required?: boolean;
    scored?: boolean;
    onChange: (value: string | null) => void;
}): ReactNode {
    return (
        <FormControl error={error} data-error-field={field}>
            <Select
                label={label}
                required={required}
                items={options.map((option) => ({
                    value: option.code,
                    label: scored
                        ? `[${option.code}] ${option.name}`
                        : option.name,
                }))}
                value={value}
                onValueChange={onChange}
            />
        </FormControl>
    );
}

function ChoiceField({
    field,
    legend,
    options,
    value,
    error,
    onChange,
}: {
    field: string;
    legend: string;
    options: Option[];
    value: string | null;
    error: string | undefined;
    onChange: (value: string) => void;
}): ReactNode {
    return (
        <FormControl error={error} data-error-field={field}>
            <FieldSet className="gap-1.5">
                <FieldLegend variant="label">{legend}</FieldLegend>
                <RadioGroup
                    aria-label={legend}
                    className="flex flex-wrap gap-x-6 gap-y-1.5"
                    value={value ?? ''}
                    onValueChange={onChange}
                >
                    {options.map((option) => (
                        <div
                            key={option.code}
                            className="flex items-center gap-2"
                        >
                            <RadioGroupItem
                                id={`${field}-${option.code}`}
                                value={option.code}
                            />
                            <Label
                                htmlFor={`${field}-${option.code}`}
                                className="font-normal"
                            >
                                {option.color ? (
                                    <span
                                        className="rounded px-2 py-0.5 text-xs font-semibold text-white"
                                        style={{
                                            backgroundColor: option.color,
                                        }}
                                    >
                                        {option.name}
                                    </span>
                                ) : (
                                    option.name
                                )}
                            </Label>
                        </div>
                    ))}
                </RadioGroup>
            </FieldSet>
        </FormControl>
    );
}

const yesNo: Option[] = [
    { code: 'yes', name: 'Ya', color: null },
    { code: 'no', name: 'Tidak', color: null },
];

function YesNoField({
    field,
    legend,
    value,
    error,
    onChange,
}: {
    field: string;
    legend: string;
    value: boolean | null;
    error: string | undefined;
    onChange: (value: boolean) => void;
}): ReactNode {
    return (
        <ChoiceField
            field={field}
            legend={legend}
            options={yesNo}
            value={value === null ? null : value ? 'yes' : 'no'}
            error={error}
            onChange={(choice) => onChange(choice === 'yes')}
        />
    );
}

export function PractitionerField({
    field,
    label,
    practitioners,
    fills,
    value,
    error,
    disabled,
    onChange,
}: {
    field: string;
    label: string;
    practitioners: Practitioner[];
    fills: (practitioner: Practitioner) => boolean;
    value: string | null;
    error: string | undefined;
    disabled: boolean;
    onChange: (value: string) => void;
}): ReactNode {
    const current = practitioners.find((row) => row.id === value) ?? null;
    return (
        <FormControl error={error} data-error-field={field}>
            <InlineLookup
                label={label}
                disabled={disabled}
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

function Subheading({ children }: { children: ReactNode }): ReactNode {
    return <h3 className="text-sm font-semibold">{children}</h3>;
}

export function MedicalRecordPanels({
    draft,
    setDraft,
    metadata,
    context,
    errors,
    disabled,
}: {
    draft: MedicalRecordDraft;
    setDraft: (
        update: (draft: MedicalRecordDraft) => MedicalRecordDraft,
    ) => void;
    metadata: MedicalRecordMetadata;
    context: Context;
    errors: Record<string, string[]>;
    disabled: boolean;
}): ReactNode {
    const error = (field: string) => errors[field]?.join(' ');
    const options = (group: string): Option[] => metadata.options[group] ?? [];
    const required = new Set<string>(metadata.required.map((row) => row.field));
    const patch = <P extends Panel>(
        panel: P,
        values: Partial<NonNullable<MedicalRecordDraft[P]>>,
    ) =>
        setDraft((current) => ({
            ...current,
            [panel]: { ...current[panel], ...values },
        }));
    const {
        anamnesis,
        history,
        allergy,
        status,
        physical,
        pain,
        dental,
        other,
    } = draft;
    const fallRisk = draft.fall_risk;
    const bmi = physical
        ? bodyMassIndex(numberOf(physical.height), numberOf(physical.weight))
        : null;
    const map = physical
        ? meanArterialPressure(
              numberOf(physical.systolic),
              numberOf(physical.diastolic),
          )
        : null;
    const score = (values: (string | null)[]) =>
        values.reduce((total, value) => total + (Number(value) || 0), 0);
    const fallScore =
        !fallRisk ||
        (fallRisk.unsteady_gait === null && fallRisk.uses_support === null)
            ? null
            : Number(fallRisk.unsteady_gait === true) +
              Number(fallRisk.uses_support === true);
    const findings = new Map(
        (draft.findings ?? []).map((row) => [row.aspect_id, row.result]),
    );
    const bodyParts = metadata.findings.filter(
        (part) => part.gender === null || part.gender === context.gender,
    );
    const physicalField = (
        field: keyof NonNullable<MedicalRecordDraft['physical']>,
        label: string,
    ) => (
        <LineField
            id={`physical.${field}`}
            label={label}
            numeric
            required={required.has(field)}
            value={physical?.[field] ?? null}
            error={error(`physical.${field}`)}
            onChange={(value) => patch('physical', { [field]: value })}
        />
    );
    const statusQuestion = (
        field:
            | 'uses_mobility_aid'
            | 'communication_barrier'
            | 'caregiver_at_home'
            | 'needs_assistance',
        note:
            | 'mobility_aid_note'
            | 'communication_barrier_note'
            | 'caregiver_at_home_note'
            | 'needs_assistance_note',
        legend: string,
    ) => {
        return (
            <div className="space-y-2">
                <YesNoField
                    field={`status.${field}`}
                    legend={legend}
                    value={status?.[field] ?? null}
                    error={error(`status.${field}`)}
                    onChange={(value) =>
                        patch('status', {
                            [field]: value,
                            ...(value ? {} : { [note]: null }),
                        })
                    }
                />
                {status?.[field] === true && (
                    <LineField
                        id={`status.${note}`}
                        label="Jelaskan"
                        value={status[note]}
                        error={error(`status.${note}`)}
                        onChange={(value) => patch('status', { [note]: value })}
                    />
                )}
            </div>
        );
    };
    const otherFlag = (
        field: 'smoking' | 'alcohol' | 'low_vegetable_fruit',
        legend: string,
    ) => (
        <YesNoField
            field={`other.${field}`}
            legend={legend}
            value={other?.[field] ?? null}
            error={error(`other.${field}`)}
            onChange={(value) => patch('other', { [field]: value })}
        />
    );
    type OtherTextFieldKey =
        | 'drug_therapy'
        | 'non_drug_therapy'
        | 'consumables'
        | 'plan'
        | 'education'
        | 'nursing_care_description'
        | 'observation'
        | 'notes'
        | 'biopsychosocial'
        | 'nursing_actions';

    type AiFieldSuggestion = {
        previousValue: string | null;
        aiValue: string;
        aiName: string;
        status: 'applied' | 'undone';
    };

    const [aiSuggestions, setAiSuggestions] = useState<
        Partial<Record<OtherTextFieldKey, AiFieldSuggestion>>
    >({});
    const [snomedMetaByField, setSnomedMetaByField] = useState<
        Record<ComplaintField, FieldSnomedMeta>
    >({
        chief_complaint: { source: 'auto', loading: false },
        additional_complaint: { source: 'auto', loading: false },
    });
    const [crossSuggestionsByField, setCrossSuggestionsByField] = useState<
        Record<ComplaintField, CrossFieldSuggestion[]>
    >({
        chief_complaint: [],
        additional_complaint: [],
    });

    // Only suggest 1-click "Tidak ada keluhan" (248264000) when a definitively healthy visit
    // procedure (Surat Keterangan Sehat, Cek Golda, KB rutin, MCU, PHBS) is moved out and
    // leaves Keluhan utama / Keluhan tambahan empty. Never suggest for sick/uncertain visits.
    const [healthyVisitPrompt, setHealthyVisitPrompt] = useState<{
        chief_complaint: boolean;
        additional_complaint: boolean;
    }>({ chief_complaint: false, additional_complaint: false });

    const isHealthyVisitMove = (suggestion: CrossFieldSuggestion): boolean =>
        (suggestion.snomed_code === '103695000' &&
            !/sakit|\bsks\b/i.test(suggestion.source_span)) ||
        suggestion.snomed_code === '44608003' ||
        suggestion.snomed_code === '389095005' ||
        suggestion.snomed_code === '275926002' ||
        suggestion.snomed_code === '385827001';

    type OriginTextField =
        | 'chief_complaint'
        | 'additional_complaint'
        | 'history_present'
        | 'history_past'
        | 'history_family'
        | 'education'
        | 'plan';

    const cleanMovedPlanText = (suggestion: CrossFieldSuggestion): string => {
        const rawSpan = suggestion.source_span.trim();
        if (!rawSpan) return suggestion.term_id;
        const strippedLead = rawSpan
            .replace(
                /^(?:(?:klg\s+)?(?:pasien|pasein|px|os|ibu|bapak|anak)\s+)?(?:(?:dtg|datang\w*|datnag|datng)\s+)?(?:(?:(?:dengan|dgn|dg)\s+)?(?:keluhan|untuk|utk|utnuk|ut)\s+|(?:dikeluhkan|keluhan|dg|dgn)\s+)?/i,
                '',
            )
            .replace(/^(?:dan\s+|serta\s+)/i, '')
            .trim();
        const candidate = strippedLead || rawSpan;
        return candidate.split(/\s+/).length >= 2 ||
            /(?:rs\w*|rumah\s+sakit|poli|sp\.|dr\.|klinik|puskesmas)/i.test(
                candidate,
            )
            ? candidate
            : suggestion.term_id;
    };

    const stripMovedPhrase = (
        raw: string | null | undefined,
        suggestion: CrossFieldSuggestion,
    ): string | null => {
        const text = (raw ?? '').trim();
        if (!text) return null;
        const escapeRe = (s: string) =>
            s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const span = suggestion.source_span.trim();
        if (!span) return text;
        const escSpan = escapeRe(span);
        const hasConjoinedSiblingAfter = new RegExp(
            `${escSpan}\\s*(?:[+-])?\\s+(?:dan|serta|,)\\s+[a-z]`,
            'i',
        ).test(text);
        const hasConjoinedSiblingBefore = new RegExp(
            `(?:dan|serta|,)\\s+${escSpan}(?=[.,;:\\s+-]|$)`,
            'i',
        ).test(text);
        const prefixRe =
            suggestion.target_panel === 'allergy'
                ? '(?:alergi\\s*(?:=|:)?\\s*)?(?:-\\s*)?'
                : suggestion.target_panel === 'history_past'
                  ? hasConjoinedSiblingAfter
                      ? ''
                      : hasConjoinedSiblingBefore
                        ? '(?:(?:dan|serta|,)\\s+)?'
                        : '(?:(?:(?:karena|karna|krn)\\s+)?(?:(?:pasien|px|os)\\s+)?(?:(?:ada|memiliki|mempunyai|punya)\\s+)?(?:(?:riwayat|rpd|riw\\.?)\\s*:?\\s+)+)?'
                  : '';
        const suffixRe =
            suggestion.target_panel === 'history_past'
                ? hasConjoinedSiblingAfter
                    ? '(?:\\s*[+-])?(?:\\s+(?:dan|serta)\\b|\\s*,)?'
                    : '(?:\\s+sejak\\s+(?:lama|\\d+\\s*(?:tahun|thn|bulan|bln|minggu|mgg))|\\s+(?:ada\\b|\\(\\s*\\+\\s*\\)|\\+)|\\s*\\+)?'
                : '';
        // For history_past and allergy, prefer matching the occurrence preceded by its
        // explicit cue ("riwayat batuk" / "alergi antalgin") so an earlier identical symptom
        // word ("saat batuk nyeri dada..., riwayat batuk di lingkungan kerja") is NEVER hit.
        const explicitCueRe =
            suggestion.target_panel === 'history_past' &&
            !hasConjoinedSiblingAfter &&
            !hasConjoinedSiblingBefore
                ? new RegExp(
                      `(?:^|[.,;:\\s=\\r\\n]+)(?:(?:karena|karna|krn)\\s+)?(?:(?:pasien|px|os)\\s+)?(?:(?:ada|memiliki|mempunyai|punya)\\s+)?(?:(?:riwayat|rpd|riw\\.?)\\s*:?\\s+)+${escSpan}${suffixRe}(?=[.,;:\\s\\r\\n\\\\]|$)`,
                      'i',
                  )
                : suggestion.target_panel === 'allergy'
                  ? new RegExp(
                        `(?:^|[.,;:\\s=\\r\\n]+)(?:alergi\\s*(?:=|:)?\\s*)?-?\\s*${escSpan}(?=[.,;:\\s\\r\\n\\\\]|$)`,
                        'i',
                    )
                  : null;
        const re =
            explicitCueRe && explicitCueRe.test(text)
                ? explicitCueRe
                : new RegExp(
                      `(?:^|[.,;:\\s=\\r\\n]+)${prefixRe}${escSpan}${suffixRe}(?=[.,;:\\s\\r\\n\\\\]|$)`,
                      'i',
                  );
        const cleaned = text
            .replace(re, ' ')
            .replace(/\s*([.,;])\s*([.,;])+/g, '$1 ')
            .replace(/^[\s.,;]+|[\s.,;]+$/g, '')
            .replace(/^(?:dan|serta|dengan|dgn|dg)\s+/i, '')
            .replace(
                /(?:[.,;]\s*|\s+)(?:dan|serta|untuk|utk|karena|karna|krn|dengan|dgn|dg|pasien|px|os)$/i,
                '',
            )
            .replace(/^[\s.,;]+|[\s.,;]+$/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
        if (
            !cleaned ||
            /^(?:(?:klg\s+)?(?:pasien|pasein|px|os|ibu|bapak|anak)(?:\s+(?:dtg|datang\w*))?(?:\s+(?:untuk|utk|dengan(?:\s+keluhan)?|dgn|dg|dikeluhkan|keluhan|mengeluh))?|ada|ingin|mau|rencana|karena|karna|krn|dengan\s+keluhan|keluhan)$/i.test(
                cleaned,
            )
        ) {
            return null;
        }
        return cleaned;
    };

    const removeFromOrigin = (
        current: MedicalRecordDraft,
        originField: OriginTextField,
        suggestion: CrossFieldSuggestion,
    ): MedicalRecordDraft => {
        switch (originField) {
            case 'chief_complaint':
                return current.anamnesis
                    ? {
                          ...current,
                          anamnesis: {
                              ...current.anamnesis,
                              chief_complaint: stripMovedPhrase(
                                  current.anamnesis.chief_complaint,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'additional_complaint':
                return current.anamnesis
                    ? {
                          ...current,
                          anamnesis: {
                              ...current.anamnesis,
                              additional_complaint: stripMovedPhrase(
                                  current.anamnesis.additional_complaint,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'history_present':
                return current.history
                    ? {
                          ...current,
                          history: {
                              ...current.history,
                              present: stripMovedPhrase(
                                  current.history.present,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'history_past':
                return current.history
                    ? {
                          ...current,
                          history: {
                              ...current.history,
                              past: stripMovedPhrase(
                                  current.history.past,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'history_family':
                return current.history
                    ? {
                          ...current,
                          history: {
                              ...current.history,
                              family: stripMovedPhrase(
                                  current.history.family,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'education':
                return current.other
                    ? {
                          ...current,
                          other: {
                              ...current.other,
                              education: stripMovedPhrase(
                                  current.other.education,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            case 'plan':
                return current.other
                    ? {
                          ...current,
                          other: {
                              ...current.other,
                              plan: stripMovedPhrase(
                                  current.other.plan,
                                  suggestion,
                              ),
                          },
                      }
                    : current;
            default: {
                const exhaustive: never = originField;
                throw new Error(
                    `Unsupported origin field: ${String(exhaustive)}`,
                );
            }
        }
    };

    const applyCrossFieldSuggestion = (
        suggestion: CrossFieldSuggestion,
        originField: OriginTextField,
    ) => {
        switch (suggestion.target_panel) {
            case 'allergy': {
                const needle = suggestion.term_id.trim().toLowerCase();
                const findMaster = (
                    list: ReadonlyArray<{ id: string; name: string }>,
                ) =>
                    list.find((m) => m.name.trim().toLowerCase() === needle) ??
                    list.find(
                        (m) =>
                            m.name.trim().toLowerCase().includes(needle) ||
                            needle.includes(m.name.trim().toLowerCase()),
                    ) ??
                    null;

                const airborneHit = findMaster(metadata.allergies.airborne);
                const foodHit = airborneHit
                    ? null
                    : findMaster(metadata.allergies.food);
                const drugClassHit =
                    airborneHit || foodHit
                        ? null
                        : findMaster(metadata.allergies.drug_classes);

                const masterHit = airborneHit
                    ? {
                          category: 'udara' as const,
                          allergen_id: airborneHit.id,
                          allergen_name: airborneHit.name,
                          name: null,
                      }
                    : foodHit
                      ? {
                            category: 'makanan' as const,
                            allergen_id: foodHit.id,
                            allergen_name: foodHit.name,
                            name: null,
                        }
                      : drugClassHit
                        ? {
                              category: 'obat' as const,
                              allergen_id: drugClassHit.id,
                              allergen_name: drugClassHit.name,
                              name: null,
                          }
                        : {
                              category: 'lainnya' as const,
                              allergen_id: null,
                              allergen_name: null,
                              name: suggestion.term_id,
                          };

                setDraft((current) => {
                    const cleaned = removeFromOrigin(
                        current,
                        originField,
                        suggestion,
                    );
                    if (!cleaned.allergy) return cleaned;
                    const alreadyExists = cleaned.allergy.items.some((row) =>
                        masterHit.allergen_id
                            ? row.allergen_id === masterHit.allergen_id
                            : (row.name ?? '').trim().toLowerCase() === needle,
                    );
                    if (alreadyExists) return cleaned;

                    const nextRow = {
                        id: null,
                        version: null,
                        category: masterHit.category,
                        allergen_id: masterHit.allergen_id,
                        allergen_name: masterHit.allergen_name,
                        drug_id: null,
                        drug_code: null,
                        drug_name: null,
                        name: masterHit.name,
                        reaction: null,
                        status: 'aktif' as const,
                        recorded_at: null,
                        recorded_by: null,
                    };

                    const emptyIdx = cleaned.allergy.items.findIndex(
                        (row) =>
                            !row.id &&
                            !row.allergen_id &&
                            !row.drug_id &&
                            !(row.name ?? '').trim(),
                    );
                    const nextItems =
                        emptyIdx >= 0
                            ? cleaned.allergy.items.map((row, idx) =>
                                  idx === emptyIdx ? nextRow : row,
                              )
                            : [...cleaned.allergy.items, nextRow];

                    return {
                        ...cleaned,
                        allergy: {
                            ...cleaned.allergy,
                            none: false,
                            items: nextItems,
                        },
                    };
                });
                toast.success(
                    `Dipindahkan ke Alergi pasien: ${masterHit.allergen_name ?? suggestion.term_id}`,
                );
                return;
            }
            case 'history_past':
                setDraft((current) => {
                    const cleaned = removeFromOrigin(
                        current,
                        originField,
                        suggestion,
                    );
                    if (!cleaned.history) return cleaned;
                    const cur = (cleaned.history.past ?? '').trim();
                    if (
                        cur
                            .toLowerCase()
                            .includes(suggestion.term_id.toLowerCase())
                    ) {
                        return cleaned;
                    }
                    return {
                        ...cleaned,
                        history: {
                            ...cleaned.history,
                            none: false,
                            past: cur
                                ? `${cur}; ${suggestion.term_id}`
                                : suggestion.term_id,
                        },
                    };
                });
                toast.success(
                    `Dipindahkan ke Riwayat penyakit dahulu: ${suggestion.term_id}`,
                );
                return;
            case 'education': {
                let becameEmpty = false;
                const movedText = cleanMovedPlanText(suggestion);
                setDraft((current) => {
                    const cleaned = removeFromOrigin(
                        current,
                        originField,
                        suggestion,
                    );
                    if (
                        originField === 'chief_complaint' &&
                        !cleaned.anamnesis?.chief_complaint?.trim()
                    ) {
                        becameEmpty = true;
                    } else if (
                        originField === 'additional_complaint' &&
                        !cleaned.anamnesis?.additional_complaint?.trim()
                    ) {
                        becameEmpty = true;
                    }
                    if (!cleaned.other) return cleaned;
                    const cur = (cleaned.other.education ?? '').trim();
                    const curLower = cur.toLowerCase();
                    if (
                        curLower.includes(movedText.toLowerCase()) ||
                        curLower.includes(suggestion.term_id.toLowerCase())
                    ) {
                        return cleaned;
                    }
                    return {
                        ...cleaned,
                        other: {
                            ...cleaned.other,
                            education: cur ? `${cur}; ${movedText}` : movedText,
                        },
                    };
                });
                if (
                    becameEmpty &&
                    isHealthyVisitMove(suggestion) &&
                    (originField === 'chief_complaint' ||
                        originField === 'additional_complaint')
                ) {
                    setHealthyVisitPrompt((prev) => ({
                        ...prev,
                        [originField]: true,
                    }));
                }
                toast.success(`Dipindahkan ke Edukasi: ${movedText}`);
                return;
            }
            case 'plan': {
                let becameEmpty = false;
                const movedText = cleanMovedPlanText(suggestion);
                setDraft((current) => {
                    const cleaned = removeFromOrigin(
                        current,
                        originField,
                        suggestion,
                    );
                    if (
                        originField === 'chief_complaint' &&
                        !cleaned.anamnesis?.chief_complaint?.trim()
                    ) {
                        becameEmpty = true;
                    } else if (
                        originField === 'additional_complaint' &&
                        !cleaned.anamnesis?.additional_complaint?.trim()
                    ) {
                        becameEmpty = true;
                    }
                    if (!cleaned.other) return cleaned;
                    const cur = (cleaned.other.plan ?? '').trim();
                    const curLower = cur.toLowerCase();
                    if (
                        curLower.includes(movedText.toLowerCase()) ||
                        curLower.includes(suggestion.term_id.toLowerCase())
                    ) {
                        return cleaned;
                    }
                    return {
                        ...cleaned,
                        other: {
                            ...cleaned.other,
                            plan: cur ? `${cur}; ${movedText}` : movedText,
                        },
                    };
                });
                if (
                    becameEmpty &&
                    isHealthyVisitMove(suggestion) &&
                    (originField === 'chief_complaint' ||
                        originField === 'additional_complaint')
                ) {
                    setHealthyVisitPrompt((prev) => ({
                        ...prev,
                        [originField]: true,
                    }));
                }
                toast.success(`Dipindahkan ke Rencana: ${movedText}`);
                return;
            }
            case 'additional_complaint':
                setDraft((current) => {
                    const cleaned = removeFromOrigin(
                        current,
                        originField,
                        suggestion,
                    );
                    if (!cleaned.anamnesis) return cleaned;
                    const cur = (
                        cleaned.anamnesis.additional_complaint ?? ''
                    ).trim();
                    const addition =
                        suggestion.source_span || suggestion.term_id;
                    if (cur.toLowerCase().includes(addition.toLowerCase())) {
                        return cleaned;
                    }
                    return {
                        ...cleaned,
                        anamnesis: {
                            ...cleaned.anamnesis,
                            additional_complaint: cur
                                ? `${cur}; ${addition}`
                                : addition,
                        },
                    };
                });
                toast.success(
                    `Dipindahkan ke Keluhan tambahan: ${suggestion.term_id}`,
                );
                return;
            default: {
                const exhaustive: never = suggestion.target_panel;
                throw new Error(
                    `Unsupported cross-field target: ${String(exhaustive)}`,
                );
            }
        }
    };
    const otherRef = useRef(other);
    otherRef.current = other;
    const patchRef = useRef(patch);
    patchRef.current = patch;
    const setDraftRef = useRef(setDraft);
    setDraftRef.current = setDraft;
    const complaintSnomedRef = useRef<ComplaintSnomedRow[]>(
        draft.complaint_snomed ?? [],
    );
    complaintSnomedRef.current = draft.complaint_snomed ?? [];
    const lastMappedTextRef = useRef<Record<ComplaintField, string>>({
        chief_complaint: anamnesis?.chief_complaint ?? '',
        additional_complaint: anamnesis?.additional_complaint ?? '',
    });

    const hasAnamnesis = anamnesis !== undefined;
    const chiefText = anamnesis?.chief_complaint ?? '';
    const additionalText = anamnesis?.additional_complaint ?? '';
    const [remapNonce, setRemapNonce] = useState<{
        chief_complaint: number;
        additional_complaint: number;
    }>({ chief_complaint: 0, additional_complaint: 0 });

    const requestFieldRemap = (field: ComplaintField) => {
        lastMappedTextRef.current[field] = '';
        setRemapNonce((prev) => ({ ...prev, [field]: prev[field] + 1 }));
    };

    const useFieldSnomedSync = (
        field: ComplaintField,
        fieldText: string,
        nonce: number,
    ) => {
        useEffect(() => {
            if (!hasAnamnesis || disabled) return;
            const existingForField = complaintSnomedRef.current.filter(
                (item) => item.source_field === field,
            );
            if (
                nonce === 0 &&
                fieldText === lastMappedTextRef.current[field] &&
                (existingForField.length > 0 || !fieldText.trim())
            ) {
                return;
            }
            let cancelled = false;
            let aiTimer: number | undefined;
            if (!fieldText.trim()) {
                const clearTimer = window.setTimeout(() => {
                    if (cancelled) return;
                    lastMappedTextRef.current[field] = fieldText;
                    setDraftRef.current((current) => ({
                        ...current,
                        complaint_snomed: replaceFieldSnomedRows(
                            current.complaint_snomed ?? [],
                            field,
                            [],
                        ),
                    }));
                    setSnomedMetaByField((prev) => ({
                        ...prev,
                        [field]: { source: 'auto', loading: false },
                    }));
                    setCrossSuggestionsByField((prev) => ({
                        ...prev,
                        [field]: [],
                    }));
                }, 0);
                return () => {
                    cancelled = true;
                    window.clearTimeout(clearTimer);
                };
            }
            const payload =
                field === 'chief_complaint'
                    ? { chief_complaint: fieldText, additional_complaint: null }
                    : {
                          chief_complaint: null,
                          additional_complaint: fieldText,
                      };
            const timer = window.setTimeout(async () => {
                setSnomedMetaByField((prev) => ({
                    ...prev,
                    [field]: { ...prev[field], loading: true },
                }));
                try {
                    const res = await api.healthcareSnomedMapComplaints({
                        body: payload,
                    });
                    if (cancelled) return;
                    lastMappedTextRef.current[field] = fieldText;
                    const incomingForField = res.body.items.filter(
                        (item) => item.source_field === field,
                    );
                    const currentForField = complaintSnomedRef.current.filter(
                        (item) => item.source_field === field,
                    );
                    const reconciled = reconcileFieldSnomedItems(
                        currentForField,
                        incomingForField,
                        fieldText,
                    );
                    setDraftRef.current((current) => ({
                        ...current,
                        complaint_snomed: replaceFieldSnomedRows(
                            current.complaint_snomed ?? [],
                            field,
                            reconciled.items,
                        ),
                    }));
                    setCrossSuggestionsByField((prev) => ({
                        ...prev,
                        [field]: res.body.suggestions ?? [],
                    }));
                    const shouldEscalateAi =
                        res.body.needs_ai &&
                        (reconciled.remainingUnresolved > 0 ||
                            reconciled.items.every(
                                (i) =>
                                    i.method !== 'closed_pool_llm' &&
                                    i.method !== 'manual_clinician',
                            ));
                    if (!shouldEscalateAi) {
                        setSnomedMetaByField((prev) => ({
                            ...prev,
                            [field]: { source: 'auto', loading: false },
                        }));
                        return;
                    }
                    setSnomedMetaByField((prev) => ({
                        ...prev,
                        [field]: {
                            source: 'auto',
                            loading: true,
                            aiName: 'Asisten AI',
                        },
                    }));
                    aiTimer = window.setTimeout(async () => {
                        try {
                            const aiRes =
                                await api.healthcareSnomedMapComplaintsAi({
                                    body: payload,
                                });
                            if (cancelled) return;
                            if (aiRes.body.source === 'ai') {
                                const aiIncoming = aiRes.body.items.filter(
                                    (item) => item.source_field === field,
                                );
                                const latestForField =
                                    complaintSnomedRef.current.filter(
                                        (item) => item.source_field === field,
                                    );
                                const manualOnly = latestForField.filter(
                                    (item) =>
                                        item.method === 'manual_clinician',
                                );
                                const finalReconciled =
                                    reconcileFieldSnomedItems(
                                        manualOnly,
                                        aiIncoming,
                                        fieldText,
                                    );
                                setDraftRef.current((current) => ({
                                    ...current,
                                    complaint_snomed: replaceFieldSnomedRows(
                                        current.complaint_snomed ?? [],
                                        field,
                                        finalReconciled.items,
                                    ),
                                }));
                                setSnomedMetaByField((prev) => ({
                                    ...prev,
                                    [field]: {
                                        source: 'ai',
                                        aiName: 'Asisten AI',
                                        previous: reconciled.items,
                                        loading: false,
                                    },
                                }));
                            } else {
                                setSnomedMetaByField((prev) => ({
                                    ...prev,
                                    [field]: {
                                        source: 'auto',
                                        loading: false,
                                    },
                                }));
                            }
                        } catch {
                            if (!cancelled) {
                                setSnomedMetaByField((prev) => ({
                                    ...prev,
                                    [field]: {
                                        source: 'auto',
                                        loading: false,
                                    },
                                }));
                            }
                        }
                    }, 700);
                } catch {
                    if (!cancelled) {
                        setSnomedMetaByField((prev) => ({
                            ...prev,
                            [field]: { ...prev[field], loading: false },
                        }));
                    }
                }
            }, 450);
            return () => {
                cancelled = true;
                window.clearTimeout(timer);
                if (aiTimer !== undefined) {
                    window.clearTimeout(aiTimer);
                }
            };
        }, [field, fieldText, nonce]);
    };

    useFieldSnomedSync(
        'chief_complaint',
        chiefText,
        remapNonce.chief_complaint,
    );
    useFieldSnomedSync(
        'additional_complaint',
        additionalText,
        remapNonce.additional_complaint,
    );

    useEffect(() => {
        const onAiSnomed = (event: Event) => {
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
            if (!Array.isArray(detailMap.items)) return;
            const aiName =
                typeof detailMap.aiName === 'string' && detailMap.aiName.trim()
                    ? detailMap.aiName
                    : 'Asisten AI';
            const validItems: ComplaintSnomedRow[] = [];
            for (const raw of detailMap.items) {
                if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
                    continue;
                }
                const m = Object.fromEntries(Object.entries(raw));
                const sf = m.source_field;
                const assertion = m.assertion;
                const status = m.status;
                const method = m.method;
                if (
                    (sf !== 'chief_complaint' &&
                        sf !== 'additional_complaint') ||
                    (assertion !== 'present' &&
                        assertion !== 'resolved' &&
                        assertion !== 'absent' &&
                        assertion !== 'uncertain') ||
                    (status !== 'matched' &&
                        status !== 'narrative_only' &&
                        status !== 'needs_review') ||
                    typeof m.source_span !== 'string' ||
                    typeof m.term_id !== 'string'
                ) {
                    continue;
                }
                const safeMethod: ComplaintSnomedRow['method'] =
                    method === 'exact_term_gate' ||
                    method === 'closed_pool_llm' ||
                    method === 'literal_gate' ||
                    method === 'no_candidate_gate' ||
                    method === 'manual_clinician'
                        ? method
                        : 'closed_pool_llm';
                validItems.push({
                    source_field: sf,
                    source_span: m.source_span,
                    term_id: m.term_id,
                    assertion,
                    status,
                    snomed_code:
                        typeof m.snomed_code === 'string'
                            ? m.snomed_code
                            : null,
                    snomed_display:
                        typeof m.snomed_display === 'string'
                            ? m.snomed_display
                            : null,
                    reason: typeof m.reason === 'string' ? m.reason : null,
                    method: safeMethod,
                });
            }
            const mergeMode = detailMap.mode === 'merge';
            const prev = complaintSnomedRef.current;
            setDraftRef.current((current) => {
                if (!mergeMode) {
                    return { ...current, complaint_snomed: validItems };
                }
                const existing = [...(current.complaint_snomed ?? [])];
                for (const incoming of validItems) {
                    const normTerm = incoming.term_id.trim().toLowerCase();
                    const normSpan = incoming.source_span.trim().toLowerCase();
                    const filtered = existing.filter((old) => {
                        if (old.source_field !== incoming.source_field) {
                            return true;
                        }
                        if (
                            incoming.snomed_code &&
                            old.snomed_code === incoming.snomed_code
                        ) {
                            return false;
                        }
                        if (
                            old.status !== 'matched' &&
                            (old.term_id.trim().toLowerCase() === normTerm ||
                                old.source_span.trim().toLowerCase() ===
                                    normSpan ||
                                old.source_span
                                    .trim()
                                    .toLowerCase()
                                    .includes(normSpan) ||
                                normSpan.includes(
                                    old.source_span.trim().toLowerCase(),
                                ))
                        ) {
                            return false;
                        }
                        return true;
                    });
                    existing.length = 0;
                    existing.push(...filtered, incoming);
                }
                return { ...current, complaint_snomed: existing };
            });
            const affectedFields = new Set<ComplaintField>(
                validItems.map((i) => i.source_field),
            );
            setSnomedMetaByField((currentMeta) => {
                const next = { ...currentMeta };
                for (const f of affectedFields) {
                    next[f] = {
                        source: 'ai',
                        aiName,
                        previous: prev.filter(
                            (item) => item.source_field === f,
                        ),
                        loading: false,
                    };
                }
                return next;
            });
        };
        window.addEventListener('metta:ai-fill-complaint-snomed', onAiSnomed);
        return () =>
            window.removeEventListener(
                'metta:ai-fill-complaint-snomed',
                onAiSnomed,
            );
    }, []);

    const [snomedPicker, setSnomedPicker] = useState<{
        target: ComplaintSnomedRow;
        query: string;
        loading: boolean;
        candidates: Array<{ kode: string; preferred_term: string }>;
    } | null>(null);

    const searchSnomedPicker = async (
        target: ComplaintSnomedRow,
        query: string,
        seedSearchQuery?: string,
    ) => {
        const effectiveQuery = (seedSearchQuery ?? query).trim();
        setSnomedPicker({
            target,
            query,
            loading: Boolean(effectiveQuery),
            candidates: [],
        });
        if (!effectiveQuery) {
            setSnomedPicker({
                target,
                query,
                loading: false,
                candidates: [],
            });
            return;
        }
        try {
            const res = await api.healthcareSnomedFindingSearch({
                query: { q: effectiveQuery, limit: '8' },
            });
            setSnomedPicker((cur) =>
                cur && cur.target === target && cur.query === query
                    ? {
                          ...cur,
                          loading: false,
                          candidates: res.body.candidates.map((c) => ({
                              kode: c.kode,
                              preferred_term: c.preferred_term,
                          })),
                      }
                    : cur,
            );
        } catch {
            setSnomedPicker((cur) =>
                cur && cur.target === target ? { ...cur, loading: false } : cur,
            );
        }
    };

    const applyManualSnomed = (
        target: ComplaintSnomedRow,
        candidate: { kode: string; preferred_term: string },
    ) => {
        setDraft((current) => ({
            ...current,
            complaint_snomed: (current.complaint_snomed ?? []).map((item) =>
                item === target
                    ? {
                          ...item,
                          status: 'matched',
                          snomed_code: candidate.kode,
                          snomed_display: candidate.preferred_term,
                          reason: 'Dipilih manual oleh tenaga medis dari katalog SNOMED CT.',
                          method: 'manual_clinician',
                          candidates: undefined,
                      }
                    : item,
            ),
        }));
        setSnomedPicker(null);
    };

    const removeSnomedItem = (target: ComplaintSnomedRow) => {
        setDraft((current) => ({
            ...current,
            complaint_snomed: (current.complaint_snomed ?? []).filter(
                (item) => item !== target,
            ),
        }));
        setSnomedPicker((cur) => (cur?.target === target ? null : cur));
    };

    const renderComplaintSnomed = (field: ComplaintField) => {
        const meta = snomedMetaByField[field];
        const rows = (draft.complaint_snomed ?? []).filter(
            (item) => item.source_field === field,
        );
        if (rows.length === 0 && !meta.loading) return null;
        return (
            <div className="space-y-1.5 pt-1" data-snomed-field={field}>
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                        <Sparkles className="size-3 text-primary" />
                        <span>
                            {meta.loading
                                ? meta.aiName
                                    ? 'Memetakan detail keluhan dengan AI…'
                                    : 'Memetakan kode SNOMED CT…'
                                : meta.source === 'ai'
                                  ? `SNOMED CT · Dipetakan oleh ${meta.aiName ?? 'Asisten AI'}`
                                  : 'SNOMED CT · Terpetakan otomatis'}
                        </span>
                    </span>
                    <span className="inline-flex items-center gap-2.5">
                        {!disabled &&
                            !meta.loading &&
                            (field === 'chief_complaint'
                                ? chiefText
                                : additionalText
                            ).trim().length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => requestFieldRemap(field)}
                                    className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground hover:underline"
                                    title="Petakan ulang kode SNOMED CT dengan glosarium terbaru"
                                >
                                    <RefreshCw className="size-3" />
                                    <span>Petakan ulang</span>
                                </button>
                            )}
                        {meta.source === 'ai' && meta.previous && (
                            <button
                                type="button"
                                onClick={() => {
                                    const prevForField = meta.previous ?? [];
                                    setDraft((current) => ({
                                        ...current,
                                        complaint_snomed:
                                            replaceFieldSnomedRows(
                                                current.complaint_snomed ?? [],
                                                field,
                                                prevForField,
                                            ),
                                    }));
                                    setSnomedMetaByField((cur) => ({
                                        ...cur,
                                        [field]: {
                                            source: 'auto',
                                            loading: false,
                                        },
                                    }));
                                }}
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                                <Undo2 className="size-3" />
                                <span>Undo</span>
                            </button>
                        )}
                    </span>
                </div>
                {rows.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {rows.map((item, idx) => {
                            const polarityLabel =
                                item.assertion === 'absent'
                                    ? 'Disangkal'
                                    : item.assertion === 'resolved'
                                      ? 'Sudah hilang'
                                      : item.assertion === 'uncertain'
                                        ? 'Curiga'
                                        : 'Ada';
                            const isMatched =
                                item.status === 'matched' && item.snomed_code;
                            const isNeedsReview =
                                item.status === 'needs_review';
                            const reviewCandidates = item.candidates ?? [];
                            return (
                                <span
                                    key={`${field}-${item.snomed_code ?? item.term_id}-${item.assertion}-${idx}`}
                                    title={item.reason ?? item.source_span}
                                    className={
                                        isMatched
                                            ? item.assertion === 'absent'
                                                ? 'inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-foreground'
                                                : item.assertion === 'resolved'
                                                  ? 'inline-flex items-center gap-1.5 rounded-md border border-emerald-600/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-foreground'
                                                  : 'inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-foreground'
                                            : isNeedsReview
                                              ? 'inline-flex flex-wrap items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[11px] text-foreground'
                                              : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground'
                                    }
                                >
                                    {isMatched ? (
                                        <>
                                            <code className="font-mono font-semibold text-primary">
                                                {item.snomed_code}
                                            </code>
                                            <span>{item.snomed_display}</span>
                                            <span className="text-muted-foreground">
                                                ({item.term_id} ·{' '}
                                                {polarityLabel})
                                            </span>
                                            {!disabled && (
                                                <button
                                                    type="button"
                                                    aria-label={`Ubah kode ${item.snomed_code}`}
                                                    title="Ubah kode SNOMED CT"
                                                    onClick={() =>
                                                        void searchSnomedPicker(
                                                            item,
                                                            '',
                                                            item.snomed_display ??
                                                                item
                                                                    .candidates?.[0]
                                                                    ?.preferred_term ??
                                                                '',
                                                        )
                                                    }
                                                    className="ml-0.5 rounded p-0.5 text-muted-foreground hover:bg-background/70 hover:text-primary"
                                                >
                                                    <Pencil className="size-3" />
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <>
                                            <span className="font-medium">
                                                {item.term_id}
                                            </span>
                                            <span className="text-muted-foreground">
                                                ·{' '}
                                                {item.assertion !== 'present'
                                                    ? `${polarityLabel} · `
                                                    : ''}
                                                {isNeedsReview
                                                    ? 'Perlu pilihan nakes'
                                                    : 'Narasi saja'}
                                            </span>
                                            {!disabled &&
                                                isNeedsReview &&
                                                reviewCandidates.length > 0 && (
                                                    <span className="inline-flex flex-wrap items-center gap-1">
                                                        {reviewCandidates.map(
                                                            (cand) => (
                                                                <button
                                                                    key={
                                                                        cand.kode
                                                                    }
                                                                    type="button"
                                                                    title={`${cand.kode} · ${cand.preferred_term}`}
                                                                    onClick={() =>
                                                                        applyManualSnomed(
                                                                            item,
                                                                            cand,
                                                                        )
                                                                    }
                                                                    className="inline-flex items-center gap-1 rounded border border-amber-600/35 bg-background px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:border-primary hover:bg-primary/10"
                                                                >
                                                                    <code className="font-mono text-[10px] text-primary">
                                                                        {
                                                                            cand.kode
                                                                        }
                                                                    </code>
                                                                    <span>
                                                                        {cand.label_id &&
                                                                        cand.label_id !==
                                                                            cand.kode &&
                                                                        !/^\d+$/.test(
                                                                            cand.label_id,
                                                                        )
                                                                            ? cand.label_id
                                                                            : cand.preferred_term}
                                                                    </span>
                                                                </button>
                                                            ),
                                                        )}
                                                    </span>
                                                )}
                                            {!disabled && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        void searchSnomedPicker(
                                                            item,
                                                            '',
                                                            reviewCandidates[0]
                                                                ?.preferred_term ??
                                                                '',
                                                        )
                                                    }
                                                    className="ml-0.5 rounded px-1 font-medium text-primary hover:bg-background/70"
                                                >
                                                    {isNeedsReview &&
                                                    reviewCandidates.length > 0
                                                        ? 'Cari lain…'
                                                        : '+ Kode'}
                                                </button>
                                            )}
                                        </>
                                    )}
                                    {!disabled && (
                                        <button
                                            type="button"
                                            aria-label={`Hapus kode ${item.snomed_code ?? item.term_id}`}
                                            onClick={() =>
                                                removeSnomedItem(item)
                                            }
                                            className="ml-0.5 rounded p-0.5 hover:bg-background/70"
                                        >
                                            <X className="size-3" />
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </div>
                )}
                {!disabled && snomedPicker?.target.source_field === field && (
                    <div className="rounded-md border border-border bg-background p-2 text-xs shadow-xs">
                        <div className="flex items-center gap-1.5">
                            <input
                                type="text"
                                autoFocus
                                value={snomedPicker.query}
                                onChange={(e) =>
                                    void searchSnomedPicker(
                                        snomedPicker.target,
                                        e.target.value,
                                    )
                                }
                                placeholder="Cari istilah Inggris / kode SNOMED (mis. appendicitis, 74400008)…"
                                className="h-7 flex-1 rounded border border-input bg-background px-2 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                            />
                            <button
                                type="button"
                                onClick={() => setSnomedPicker(null)}
                                className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted"
                            >
                                Tutup
                            </button>
                        </div>
                        <div className="mt-1.5 space-y-1">
                            {snomedPicker.loading ? (
                                <div className="text-[11px] text-muted-foreground">
                                    Mencari di katalog SNOMED CT…
                                </div>
                            ) : snomedPicker.candidates.length === 0 ? (
                                <div className="text-[11px] text-muted-foreground">
                                    Ketik istilah medis Inggris (mis.
                                    appendicitis, gastritis) atau kode SNOMED.
                                </div>
                            ) : (
                                snomedPicker.candidates.map((cand) => (
                                    <button
                                        key={cand.kode}
                                        type="button"
                                        onClick={() =>
                                            applyManualSnomed(
                                                snomedPicker.target,
                                                cand,
                                            )
                                        }
                                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] hover:bg-primary/10"
                                    >
                                        <code className="font-mono font-semibold text-primary">
                                            {cand.kode}
                                        </code>
                                        <span className="truncate">
                                            {cand.preferred_term}
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                )}
                <CrossFieldSuggestionList
                    suggestions={crossSuggestionsByField[field]}
                    disabled={disabled}
                    onApply={(s) => {
                        applyCrossFieldSuggestion(s, field);
                        setCrossSuggestionsByField((prev) => ({
                            ...prev,
                            [field]: prev[field].filter(
                                (x) =>
                                    !(
                                        x.target_panel === s.target_panel &&
                                        x.snomed_code === s.snomed_code
                                    ),
                            ),
                        }));
                    }}
                    onDismiss={(s) =>
                        setCrossSuggestionsByField((prev) => ({
                            ...prev,
                            [field]: prev[field].filter(
                                (x) =>
                                    !(
                                        x.target_panel === s.target_panel &&
                                        x.snomed_code === s.snomed_code
                                    ),
                            ),
                        }))
                    }
                />
            </div>
        );
    };

    useEffect(() => {
        const validKeys = new Set<string>([
            'drug_therapy',
            'non_drug_therapy',
            'consumables',
            'plan',
            'education',
            'nursing_care_description',
            'observation',
            'notes',
            'biopsychosocial',
            'nursing_actions',
        ]);
        const isOtherKey = (key: string): key is OtherTextFieldKey =>
            validKeys.has(key);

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
            const rawFields = detailMap.fields;
            const currentOther = otherRef.current;
            if (
                !rawFields ||
                typeof rawFields !== 'object' ||
                Array.isArray(rawFields) ||
                !currentOther
            ) {
                return;
            }
            const aiName =
                typeof detailMap.aiName === 'string' && detailMap.aiName.trim()
                    ? detailMap.aiName
                    : 'Asisten AI';

            const nextSuggestions: Partial<
                Record<OtherTextFieldKey, AiFieldSuggestion>
            > = {};
            const patchValues: Record<string, string> = {};

            for (const [key, val] of Object.entries(rawFields)) {
                if (
                    !isOtherKey(key) ||
                    typeof val !== 'string' ||
                    !val.trim()
                ) {
                    continue;
                }
                nextSuggestions[key] = {
                    previousValue: currentOther[key] ?? null,
                    aiValue: val,
                    aiName,
                    status: 'applied',
                };
                patchValues[key] = val;
            }

            if (Object.keys(patchValues).length === 0) return;
            patchRef.current('other', patchValues);
            setAiSuggestions((prev) => ({ ...prev, ...nextSuggestions }));
        };

        window.addEventListener('metta:ai-fill-medical-record', handler);
        return () =>
            window.removeEventListener('metta:ai-fill-medical-record', handler);
    }, []);

    const undoAiField = (field: OtherTextFieldKey) => {
        const suggestion = aiSuggestions[field];
        if (!suggestion) return;
        patch('other', { [field]: suggestion.previousValue });
        setAiSuggestions((prev) => ({
            ...prev,
            [field]: { ...suggestion, status: 'undone' },
        }));
        window.dispatchEvent(
            new CustomEvent('metta:ai-behavior-signal', {
                detail: {
                    signal: 'reject',
                    intentId: 'exam_fill_lainnya_icd',
                },
            }),
        );
    };

    const redoAiField = (field: OtherTextFieldKey) => {
        const suggestion = aiSuggestions[field];
        if (!suggestion) return;
        patch('other', { [field]: suggestion.aiValue });
        setAiSuggestions((prev) => ({
            ...prev,
            [field]: { ...suggestion, status: 'applied' },
        }));
    };

    const otherText = (field: OtherTextFieldKey, label: string) => {
        const suggestion = aiSuggestions[field];
        return (
            <div className="space-y-1">
                <TextField
                    id={`other.${field}`}
                    label={label}
                    value={other?.[field] ?? null}
                    error={error(`other.${field}`)}
                    onChange={(value) => {
                        patch('other', { [field]: value });
                        if (suggestion) {
                            setAiSuggestions((prev) => {
                                const copy = { ...prev };
                                delete copy[field];
                                return copy;
                            });
                        }
                    }}
                />
                {suggestion && (
                    <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                            <Sparkles className="size-3 text-primary" />
                            <span>
                                {suggestion.status === 'applied'
                                    ? `Suggested by ${suggestion.aiName}`
                                    : 'Dikembalikan ke inputan sebelumnya'}
                            </span>
                        </span>
                        {suggestion.status === 'applied' ? (
                            <button
                                type="button"
                                onClick={() => undoAiField(field)}
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                                <Undo2 className="size-3" />
                                <span>Undo</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => redoAiField(field)}
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                                <Redo2 className="size-3" />
                                <span>Redo ({suggestion.aiName})</span>
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    return (
        <CollapsibleSectionGroup
            defaultValue={[
                'anamnesis',
                'history',
                'status',
                'physical',
                'pain',
                'fall-risk',
                'dental',
                'findings',
                'anatomy',
                'other',
            ]}
        >
            {anamnesis && (
                <CollapsibleSection
                    value="anamnesis"
                    title="Anamnesa"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <PractitionerField
                            field="anamnesis.doctor_id"
                            label="Dokter / Tenaga medis"
                            practitioners={metadata.practitioners}
                            fills={(row) => row.fills_medical_staff}
                            value={anamnesis.doctor_id}
                            error={error('anamnesis.doctor_id')}
                            disabled={disabled}
                            onChange={(value) =>
                                patch('anamnesis', { doctor_id: value })
                            }
                        />
                        <PractitionerField
                            field="anamnesis.nurse_id"
                            label="Perawat / Bidan / Nutrisionist / Sanitarian"
                            practitioners={metadata.practitioners}
                            fills={(row) => row.fills_nurse}
                            value={anamnesis.nurse_id}
                            error={error('anamnesis.nurse_id')}
                            disabled={disabled}
                            onChange={(value) =>
                                patch('anamnesis', { nurse_id: value })
                            }
                        />
                        <div className="space-y-1">
                            <TextField
                                id="anamnesis.chief_complaint"
                                label="Keluhan utama"
                                value={anamnesis.chief_complaint}
                                error={error('anamnesis.chief_complaint')}
                                onChange={(value) =>
                                    patch('anamnesis', {
                                        chief_complaint: value,
                                    })
                                }
                            />
                            {renderComplaintSnomed('chief_complaint')}
                            {!disabled &&
                                healthyVisitPrompt.chief_complaint &&
                                !(anamnesis.chief_complaint ?? '').trim() && (
                                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-success/35 bg-success/10 px-2.5 py-1.5 text-xs text-foreground">
                                        <span>
                                            Kunjungan sehat? Isi kolom wajib ini
                                            dengan kode 248264000:
                                        </span>
                                        <button
                                            type="button"
                                            className="rounded bg-success px-2 py-0.5 font-medium text-success-foreground hover:bg-success/90"
                                            onClick={() => {
                                                patch('anamnesis', {
                                                    chief_complaint:
                                                        'Tidak ada keluhan',
                                                });
                                                setHealthyVisitPrompt(
                                                    (prev) => ({
                                                        ...prev,
                                                        chief_complaint: false,
                                                    }),
                                                );
                                            }}
                                        >
                                            + Isi &quot;Tidak ada keluhan&quot;
                                        </button>
                                        <button
                                            type="button"
                                            className="text-success hover:underline"
                                            onClick={() =>
                                                setHealthyVisitPrompt(
                                                    (prev) => ({
                                                        ...prev,
                                                        chief_complaint: false,
                                                    }),
                                                )
                                            }
                                        >
                                            Abaikan
                                        </button>
                                    </div>
                                )}
                        </div>
                        <div className="space-y-1">
                            <TextField
                                id="anamnesis.additional_complaint"
                                label="Keluhan tambahan / Anamnesa"
                                value={anamnesis.additional_complaint}
                                error={error('anamnesis.additional_complaint')}
                                onChange={(value) =>
                                    patch('anamnesis', {
                                        additional_complaint: value,
                                    })
                                }
                            />
                            {renderComplaintSnomed('additional_complaint')}
                            {!disabled &&
                                healthyVisitPrompt.additional_complaint &&
                                !(
                                    anamnesis.additional_complaint ?? ''
                                ).trim() && (
                                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-success/35 bg-success/10 px-2.5 py-1.5 text-xs text-foreground">
                                        <span>
                                            Kunjungan sehat? Isi kolom wajib ini
                                            dengan kode 248264000:
                                        </span>
                                        <button
                                            type="button"
                                            className="rounded bg-success px-2 py-0.5 font-medium text-success-foreground hover:bg-success/90"
                                            onClick={() => {
                                                patch('anamnesis', {
                                                    additional_complaint:
                                                        'Tidak ada keluhan',
                                                });
                                                setHealthyVisitPrompt(
                                                    (prev) => ({
                                                        ...prev,
                                                        additional_complaint: false,
                                                    }),
                                                );
                                            }}
                                        >
                                            + Isi &quot;Tidak ada keluhan&quot;
                                        </button>
                                        <button
                                            type="button"
                                            className="text-success hover:underline"
                                            onClick={() =>
                                                setHealthyVisitPrompt(
                                                    (prev) => ({
                                                        ...prev,
                                                        additional_complaint: false,
                                                    }),
                                                )
                                            }
                                        >
                                            Abaikan
                                        </button>
                                    </div>
                                )}
                        </div>
                        <FieldSet className="gap-1.5">
                            <FieldLegend variant="label">
                                Lama sakit
                            </FieldLegend>
                            <div className="grid grid-cols-3 gap-2">
                                {(
                                    [
                                        ['illness_years', 'Tahun'],
                                        ['illness_months', 'Bulan'],
                                        ['illness_days', 'Hari'],
                                    ] as const
                                ).map(([field, label]) => (
                                    <LineField
                                        key={field}
                                        id={`anamnesis.${field}`}
                                        label={label}
                                        numeric
                                        value={anamnesis[field]}
                                        error={error(`anamnesis.${field}`)}
                                        onChange={(value) =>
                                            patch('anamnesis', {
                                                [field]: value,
                                            })
                                        }
                                    />
                                ))}
                            </div>
                        </FieldSet>
                    </div>
                </CollapsibleSection>
            )}

            {history && allergy && (
                <CollapsibleSection
                    value="history"
                    title="Riwayat penyakit dan alergi"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3">
                                <Subheading>Riwayat penyakit</Subheading>
                                <div className="flex items-center gap-2">
                                    <Checkbox
                                        id="history.none"
                                        checked={history.none}
                                        onCheckedChange={(checked) =>
                                            patch('history', {
                                                none: checked === true,
                                            })
                                        }
                                    />
                                    <Label
                                        htmlFor="history.none"
                                        className="font-normal"
                                    >
                                        Tidak ada
                                    </Label>
                                </div>
                            </div>
                            {!history.none && (
                                <FormGrid columns={1}>
                                    <div className="space-y-1">
                                        <TextField
                                            id="history.present"
                                            label="Riwayat penyakit pasien"
                                            value={history.present}
                                            error={error('history.present')}
                                            onChange={(value) =>
                                                patch('history', {
                                                    present: value,
                                                })
                                            }
                                        />
                                        <DomainSnomedStrip
                                            domain="personal_history"
                                            sourceField="history_present"
                                            text={history.present ?? ''}
                                            items={(
                                                draft.domain_snomed ?? []
                                            ).filter(
                                                (i) =>
                                                    i.source_field ===
                                                    'history_present',
                                            )}
                                            disabled={disabled}
                                            onApplySuggestion={(s) =>
                                                applyCrossFieldSuggestion(
                                                    s,
                                                    'history_present',
                                                )
                                            }
                                            onChangeItems={(next) =>
                                                setDraft((current) => ({
                                                    ...current,
                                                    domain_snomed:
                                                        replaceDomainSnomedRows(
                                                            current.domain_snomed ??
                                                                [],
                                                            'history_present',
                                                            next,
                                                        ),
                                                }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <TextField
                                            id="history.past"
                                            label="Riwayat penyakit dahulu"
                                            value={history.past}
                                            error={error('history.past')}
                                            onChange={(value) =>
                                                patch('history', {
                                                    past: value,
                                                })
                                            }
                                        />
                                        <DomainSnomedStrip
                                            domain="personal_history"
                                            sourceField="history_past"
                                            text={history.past ?? ''}
                                            items={(
                                                draft.domain_snomed ?? []
                                            ).filter(
                                                (i) =>
                                                    i.source_field ===
                                                    'history_past',
                                            )}
                                            disabled={disabled}
                                            onApplySuggestion={(s) =>
                                                applyCrossFieldSuggestion(
                                                    s,
                                                    'history_past',
                                                )
                                            }
                                            onChangeItems={(next) =>
                                                setDraft((current) => ({
                                                    ...current,
                                                    domain_snomed:
                                                        replaceDomainSnomedRows(
                                                            current.domain_snomed ??
                                                                [],
                                                            'history_past',
                                                            next,
                                                        ),
                                                }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <TextField
                                            id="history.family"
                                            label="Riwayat penyakit keluarga"
                                            value={history.family}
                                            error={error('history.family')}
                                            onChange={(value) =>
                                                patch('history', {
                                                    family: value,
                                                })
                                            }
                                        />
                                        <DomainSnomedStrip
                                            domain="personal_history"
                                            sourceField="history_family"
                                            text={history.family ?? ''}
                                            items={(
                                                draft.domain_snomed ?? []
                                            ).filter(
                                                (i) =>
                                                    i.source_field ===
                                                    'history_family',
                                            )}
                                            disabled={disabled}
                                            onApplySuggestion={(s) =>
                                                applyCrossFieldSuggestion(
                                                    s,
                                                    'history_family',
                                                )
                                            }
                                            onChangeItems={(next) =>
                                                setDraft((current) => ({
                                                    ...current,
                                                    domain_snomed:
                                                        replaceDomainSnomedRows(
                                                            current.domain_snomed ??
                                                                [],
                                                            'history_family',
                                                            next,
                                                        ),
                                                }))
                                            }
                                        />
                                    </div>
                                </FormGrid>
                            )}
                        </div>
                        <div className="space-y-3 md:col-span-2">
                            <div className="flex items-center justify-between gap-3">
                                <Subheading>Alergi pasien</Subheading>
                                <div className="flex items-center gap-2">
                                    <Checkbox
                                        id="allergy.none"
                                        checked={allergy.none}
                                        onCheckedChange={(checked) =>
                                            patch('allergy', {
                                                none: checked === true,
                                            })
                                        }
                                    />
                                    <Label
                                        htmlFor="allergy.none"
                                        className="font-normal"
                                    >
                                        Tidak ada alergi
                                    </Label>
                                </div>
                            </div>
                            {error('allergy.none') && (
                                <p
                                    role="alert"
                                    data-error-field="allergy.none"
                                    className="text-sm text-destructive"
                                >
                                    {error('allergy.none')}
                                </p>
                            )}
                            <AllergyLines
                                rows={allergy.items}
                                setDraft={setDraft}
                                metadata={metadata}
                                canCreate={metadata.permissions.create_drug}
                                errors={errors}
                                disabled={disabled}
                            />
                            <DomainSnomedStrip
                                domain="allergy_substance"
                                sourceField="allergy_other"
                                text={allergy.items
                                    .filter(
                                        (row) =>
                                            row.category === 'lainnya' &&
                                            row.name?.trim(),
                                    )
                                    .map((row) => row.name?.trim() ?? '')
                                    .join(', ')}
                                items={(draft.domain_snomed ?? []).filter(
                                    (i) => i.source_field === 'allergy_other',
                                )}
                                disabled={disabled}
                                onChangeItems={(next) =>
                                    setDraft((current) => ({
                                        ...current,
                                        domain_snomed: replaceDomainSnomedRows(
                                            current.domain_snomed ?? [],
                                            'allergy_other',
                                            next,
                                        ),
                                    }))
                                }
                            />
                            <DomainSnomedStrip
                                domain="allergy_reaction"
                                sourceField="allergy_reaction"
                                text={allergy.items
                                    .filter((row) => row.reaction?.trim())
                                    .map((row) => row.reaction?.trim() ?? '')
                                    .join(', ')}
                                items={(draft.domain_snomed ?? []).filter(
                                    (i) =>
                                        i.source_field === 'allergy_reaction',
                                )}
                                disabled={disabled}
                                onChangeItems={(next) =>
                                    setDraft((current) => ({
                                        ...current,
                                        domain_snomed: replaceDomainSnomedRows(
                                            current.domain_snomed ?? [],
                                            'allergy_reaction',
                                            next,
                                        ),
                                    }))
                                }
                            />
                        </div>
                    </div>
                </CollapsibleSection>
            )}

            {status && (
                <CollapsibleSection
                    value="status"
                    title="Status fisik / neurologis / mental, biologis, psikososiospiritual dan ekonomi"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        {statusQuestion(
                            'uses_mobility_aid',
                            'mobility_aid_note',
                            'Apakah menggunakan alat bantu saat beraktifitas',
                        )}
                        <LineField
                            id="status.religion"
                            label="Agama/Kepercayaan"
                            readOnly
                            value={context.religion}
                        />
                        {statusQuestion(
                            'communication_barrier',
                            'communication_barrier_note',
                            'Adakah kendala komunikasi',
                        )}
                        {statusQuestion(
                            'caregiver_at_home',
                            'caregiver_at_home_note',
                            'Adakah yang merawat dirumah',
                        )}
                        {statusQuestion(
                            'needs_assistance',
                            'needs_assistance_note',
                            'Apakah membutuhkan bantuan orang lain saat beraktifitas',
                        )}
                        <OptionField
                            field="status.emotional_expression"
                            label="Ekspresi dan emosi"
                            options={options('ekspresi_emosi')}
                            value={status.emotional_expression}
                            error={error('status.emotional_expression')}
                            onChange={(value) =>
                                patch('status', { emotional_expression: value })
                            }
                        />
                        <div className="space-y-2">
                            <ChoiceField
                                field="status.language"
                                legend="Bahasa yang digunakan"
                                options={options('bahasa')}
                                value={status.language}
                                error={error('status.language')}
                                onChange={(value) =>
                                    patch('status', {
                                        language: value,
                                        ...(value === 'Lainnya'
                                            ? {}
                                            : { language_note: null }),
                                    })
                                }
                            />
                            {status.language === 'Lainnya' && (
                                <LineField
                                    id="status.language_note"
                                    label="Jelaskan"
                                    value={status.language_note}
                                    error={error('status.language_note')}
                                    onChange={(value) =>
                                        patch('status', {
                                            language_note: value,
                                        })
                                    }
                                />
                            )}
                        </div>
                        <LineField
                            id="status.occupation"
                            label="Pekerjaan"
                            readOnly
                            value={context.occupation}
                        />
                        <div className="space-y-2">
                            <ChoiceField
                                field="status.lives_with"
                                legend="Tinggal dengan"
                                options={options('tinggal_dengan')}
                                value={status.lives_with}
                                error={error('status.lives_with')}
                                onChange={(value) =>
                                    patch('status', {
                                        lives_with: value,
                                        ...(value === 'Lainnya'
                                            ? {}
                                            : { lives_with_note: null }),
                                    })
                                }
                            />
                            {status.lives_with === 'Lainnya' && (
                                <LineField
                                    id="status.lives_with_note"
                                    label="Jelaskan"
                                    value={status.lives_with_note}
                                    error={error('status.lives_with_note')}
                                    onChange={(value) =>
                                        patch('status', {
                                            lives_with_note: value,
                                        })
                                    }
                                />
                            )}
                        </div>
                        <ChoiceField
                            field="status.social_economy"
                            legend="Sosial ekonomi"
                            options={options('ekonomi')}
                            value={status.social_economy}
                            error={error('status.social_economy')}
                            onChange={(value) =>
                                patch('status', { social_economy: value })
                            }
                        />
                        <LineField
                            id="status.guarantee"
                            label="Jaminan"
                            readOnly
                            value={context.guarantee}
                        />
                        <ChoiceField
                            field="status.past_mental_disorder"
                            legend="Gangguan jiwa dimasa lalu"
                            options={options('gangguan_jiwa')}
                            value={status.past_mental_disorder}
                            error={error('status.past_mental_disorder')}
                            onChange={(value) =>
                                patch('status', { past_mental_disorder: value })
                            }
                        />
                        <LineField
                            id="status.marital_status"
                            label="Status perkawinan"
                            readOnly
                            value={context.marital_status}
                        />
                        <ChoiceField
                            field="status.economic_status"
                            legend="Status ekonomi"
                            options={options('ekonomi')}
                            value={status.economic_status}
                            error={error('status.economic_status')}
                            onChange={(value) =>
                                patch('status', { economic_status: value })
                            }
                        />
                        <OptionField
                            field="status.family_relationship"
                            label="Hubungan dengan keluarga"
                            options={options('hubungan_keluarga')}
                            value={status.family_relationship}
                            error={error('status.family_relationship')}
                            onChange={(value) =>
                                patch('status', { family_relationship: value })
                            }
                        />
                    </div>
                </CollapsibleSection>
            )}

            {physical && (
                <CollapsibleSection
                    value="physical"
                    title="Periksa fisik"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <FormGrid columns={1}>
                            <OptionField
                                field="physical.consciousness"
                                label="Kesadaran"
                                required={required.has('consciousness')}
                                options={options('kesadaran')}
                                value={physical.consciousness}
                                error={error('physical.consciousness')}
                                onChange={(value) =>
                                    patch('physical', { consciousness: value })
                                }
                            />
                            {physicalField('systolic', 'Sistole (mm/Hg)')}
                            {physicalField('diastolic', 'Diastole (mm/Hg)')}
                            <LineField
                                id="physical-map"
                                label="MAP (mm/Hg)"
                                numeric
                                readOnly
                                value={map}
                            />
                            {physicalField('height', 'Tinggi badan (cm)')}
                            <OptionField
                                field="physical.height_method"
                                label="Cara ukur tinggi badan"
                                options={options('cara_ukur_tinggi')}
                                value={physical.height_method}
                                error={error('physical.height_method')}
                                onChange={(value) =>
                                    patch('physical', { height_method: value })
                                }
                            />
                            {physicalField('weight', 'Berat badan (kg)')}
                            {physicalField(
                                'waist_circumference',
                                'Lingkar perut (cm)',
                            )}
                            <div className="grid grid-cols-2 gap-2">
                                <LineField
                                    id="physical-bmi"
                                    label="IMT"
                                    numeric
                                    readOnly
                                    value={bmi?.value ?? null}
                                />
                                <LineField
                                    id="physical-bmi-result"
                                    label="IMT hasil"
                                    readOnly
                                    value={bmi?.result ?? null}
                                />
                            </div>
                            <Subheading>Glasgow Coma Scale (GCS)</Subheading>
                            {(
                                [
                                    ['eye_opening', 'Membuka mata', 'gcs_mata'],
                                    [
                                        'verbal_response',
                                        'Respon verbal',
                                        'gcs_verbal',
                                    ],
                                    [
                                        'motor_response',
                                        'Respon motorik',
                                        'gcs_motorik',
                                    ],
                                ] as const
                            ).map(([field, label, group]) => (
                                <OptionField
                                    key={field}
                                    field={`physical.${field}`}
                                    label={label}
                                    scored
                                    options={options(group)}
                                    value={physical[field]}
                                    error={error(`physical.${field}`)}
                                    onChange={(value) =>
                                        patch('physical', { [field]: value })
                                    }
                                />
                            ))}
                            <p className="text-sm">
                                Total GCS:{' '}
                                <span className="font-semibold tabular-nums">
                                    {score([
                                        physical.eye_opening,
                                        physical.verbal_response,
                                        physical.motor_response,
                                    ])}
                                </span>
                            </p>
                        </FormGrid>
                        <FormGrid columns={1}>
                            {physicalField(
                                'pulse_rate',
                                'Detak nadi (x / menit)',
                            )}
                            {physicalField(
                                'respiratory_rate',
                                'Nafas (x / menit)',
                            )}
                            {physicalField(
                                'oxygen_saturation',
                                'Saturasi (SpO2) (%)',
                            )}
                            {physicalField('temperature', 'Suhu (°C)')}
                            <Subheading>
                                Aktifitas fisik dan assessment fungsional
                            </Subheading>
                            {(
                                [
                                    ['mobility', 'Mobilisasi'],
                                    ['toileting', 'Toileting'],
                                    ['eating', 'Makan / Minum'],
                                    ['bathing', 'Mandi'],
                                    ['dressing', 'Berpakaian'],
                                ] as const
                            ).map(([field, label]) => (
                                <OptionField
                                    key={field}
                                    field={`physical.${field}`}
                                    label={label}
                                    scored
                                    options={options('aktivitas')}
                                    value={physical[field]}
                                    error={error(`physical.${field}`)}
                                    onChange={(value) =>
                                        patch('physical', { [field]: value })
                                    }
                                />
                            ))}
                            <p className="text-sm">
                                Total:{' '}
                                <span className="font-semibold tabular-nums">
                                    {score([
                                        physical.mobility,
                                        physical.toileting,
                                        physical.eating,
                                        physical.bathing,
                                        physical.dressing,
                                    ])}
                                </span>
                            </p>
                            <ChoiceField
                                field="physical.heart_rhythm"
                                legend="Detak jantung"
                                options={options('detak_jantung')}
                                value={physical.heart_rhythm}
                                error={error('physical.heart_rhythm')}
                                onChange={(value) =>
                                    patch('physical', { heart_rhythm: value })
                                }
                            />
                            <ChoiceField
                                field="physical.triage"
                                legend="Triage"
                                options={options('triage')}
                                value={physical.triage}
                                error={error('physical.triage')}
                                onChange={(value) =>
                                    patch('physical', { triage: value })
                                }
                            />
                        </FormGrid>
                    </div>
                    {context.physical_measured_at && (
                        <p className="mt-4 text-sm text-muted-foreground">
                            Diukur{' '}
                            {new Date(
                                context.physical_measured_at,
                            ).toLocaleString('id-ID', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                            })}
                            {context.physical_measured_by_name
                                ? ` oleh ${context.physical_measured_by_name}`
                                : ''}
                        </p>
                    )}
                </CollapsibleSection>
            )}

            {pain && (
                <CollapsibleSection
                    value="pain"
                    title="Asesmen nyeri"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <YesNoField
                            field="pain.has_pain"
                            legend="Apakah pasien merasakan nyeri?"
                            value={pain.has_pain}
                            error={error('pain.has_pain')}
                            onChange={(value) =>
                                patch('pain', {
                                    has_pain: value,
                                    ...(value ? {} : { timing: null }),
                                })
                            }
                        />
                        <LineField
                            id="pain.trigger"
                            label="Pencetus"
                            value={pain.trigger}
                            error={error('pain.trigger')}
                            onChange={(value) =>
                                patch('pain', { trigger: value })
                            }
                        />
                        <OptionField
                            field="pain.quality"
                            label="Kualitas"
                            options={options('kualitas_nyeri')}
                            value={pain.quality}
                            error={error('pain.quality')}
                            onChange={(value) =>
                                patch('pain', { quality: value })
                            }
                        />
                        <div className="space-y-1.5">
                            <LineField
                                id="pain.location"
                                label="Lokasi"
                                value={pain.location}
                                error={error('pain.location')}
                                onChange={(value) =>
                                    patch('pain', { location: value })
                                }
                            />
                            <DomainSnomedStrip
                                domain="body_structure"
                                sourceField="pain_location"
                                text={pain.location ?? ''}
                                items={(draft.domain_snomed ?? []).filter(
                                    (i) => i.source_field === 'pain_location',
                                )}
                                disabled={disabled}
                                onChangeItems={(next) =>
                                    setDraft((current) => ({
                                        ...current,
                                        domain_snomed: replaceDomainSnomedRows(
                                            current.domain_snomed ?? [],
                                            'pain_location',
                                            next,
                                        ),
                                    }))
                                }
                            />
                        </div>
                        <FormControl
                            error={error('pain.scale')}
                            data-error-field="pain.scale"
                        >
                            <FieldSet className="gap-2">
                                <FieldLegend variant="label">
                                    Skala nyeri
                                </FieldLegend>
                                <Slider
                                    aria-label="Skala nyeri"
                                    min={0}
                                    max={10}
                                    step={1}
                                    disabled={disabled}
                                    value={[numberOf(pain.scale) ?? 0]}
                                    onValueChange={([value]) =>
                                        patch('pain', { scale: value ?? 0 })
                                    }
                                />
                                <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                                    {Array.from({ length: 11 }, (_, index) => (
                                        <span key={index}>{index}</span>
                                    ))}
                                </div>
                                <p className="text-sm">
                                    {numberOf(pain.scale) === null
                                        ? 'Geser untuk memilih skala.'
                                        : `${numberOf(pain.scale)} · ${painLabel(numberOf(pain.scale) ?? 0)}`}
                                </p>
                            </FieldSet>
                        </FormControl>
                        {pain.has_pain !== false && (
                            <ChoiceField
                                field="pain.timing"
                                legend="Waktu"
                                options={options('waktu_nyeri')}
                                value={pain.timing}
                                error={error('pain.timing')}
                                onChange={(value) =>
                                    patch('pain', { timing: value })
                                }
                            />
                        )}
                    </div>
                </CollapsibleSection>
            )}

            {fallRisk && (
                <CollapsibleSection
                    value="fall-risk"
                    title="Asesmen resiko jatuh (Get Up and Go)"
                    keepMounted
                >
                    <div className="space-y-4">
                        <YesNoField
                            field="fall_risk.unsteady_gait"
                            legend="a. Perhatikan cara berjalan pasien saat akan duduk di kursi. Apakah pasien tampak tidak seimbang (sempoyongan/tumbang)?"
                            value={fallRisk.unsteady_gait}
                            error={error('fall_risk.unsteady_gait')}
                            onChange={(value) =>
                                patch('fall_risk', { unsteady_gait: value })
                            }
                        />
                        <YesNoField
                            field="fall_risk.uses_support"
                            legend="b. Apakah pasien memegang pinggiran kursi atau meja atau benda lain sebagai penopang saat duduk?"
                            value={fallRisk.uses_support}
                            error={error('fall_risk.uses_support')}
                            onChange={(value) =>
                                patch('fall_risk', { uses_support: value })
                            }
                        />
                        {fallScore !== null && (
                            <p className="text-sm">
                                Hasil kegiatan:{' '}
                                <span
                                    className={`rounded px-2 py-0.5 text-xs font-semibold ${fallRiskResults[fallScore]?.className ?? ''}`}
                                >
                                    {fallRiskResults[fallScore]?.label}
                                </span>
                            </p>
                        )}
                    </div>
                </CollapsibleSection>
            )}

            {dental && (
                <CollapsibleSection
                    value="dental"
                    title="Pemeriksaan dasar gigi"
                    keepMounted
                >
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        {dentalSections.map(([heading, fields]) => (
                            <FormGrid key={heading} columns={1}>
                                <Subheading>{heading}</Subheading>
                                {fields.map(([field, label, group]) => (
                                    <OptionField
                                        key={field}
                                        field={`dental.${field}`}
                                        label={label}
                                        options={options(group)}
                                        value={dental[field]}
                                        error={error(`dental.${field}`)}
                                        onChange={(value) =>
                                            patch('dental', { [field]: value })
                                        }
                                    />
                                ))}
                            </FormGrid>
                        ))}
                    </div>
                </CollapsibleSection>
            )}

            {draft.findings && (
                <CollapsibleSection
                    value="findings"
                    title="Keadaan fisik"
                    keepMounted
                >
                    <div className="gap-x-6 md:columns-2">
                        {bodyParts.map((part) => {
                            const checked = part.aspects.some((aspect) =>
                                findings.has(aspect.id),
                            );
                            const toggle = (on: boolean) =>
                                setDraft((current) => ({
                                    ...current,
                                    findings: on
                                        ? [
                                              ...(current.findings ?? []),
                                              ...part.aspects
                                                  .filter(
                                                      (aspect) =>
                                                          !findings.has(
                                                              aspect.id,
                                                          ),
                                                  )
                                                  .map((aspect) => ({
                                                      aspect_id: aspect.id,
                                                      result: aspect.normal_text,
                                                  })),
                                          ]
                                        : (current.findings ?? []).filter(
                                              (row) =>
                                                  !part.aspects.some(
                                                      (aspect) =>
                                                          aspect.id ===
                                                          row.aspect_id,
                                                  ),
                                          ),
                                }));
                            return (
                                <div
                                    key={part.id}
                                    className="mb-4 break-inside-avoid space-y-3"
                                >
                                    <div className="flex items-center gap-2">
                                        <Checkbox
                                            id={`finding-${part.id}`}
                                            checked={checked}
                                            onCheckedChange={(value) =>
                                                toggle(value === true)
                                            }
                                        />
                                        <Label
                                            htmlFor={`finding-${part.id}`}
                                            className="font-normal"
                                        >
                                            {part.name}
                                        </Label>
                                    </div>
                                    {checked && (
                                        <FormGrid columns={1}>
                                            {part.aspects.map((aspect) => (
                                                <TextField
                                                    key={aspect.id}
                                                    id={`finding-${aspect.id}`}
                                                    label={aspect.name}
                                                    rows={1}
                                                    value={
                                                        findings.get(
                                                            aspect.id,
                                                        ) ?? null
                                                    }
                                                    error={undefined}
                                                    onChange={(value) =>
                                                        setDraft((current) => ({
                                                            ...current,
                                                            findings: (
                                                                current.findings ??
                                                                []
                                                            ).map((row) =>
                                                                row.aspect_id ===
                                                                aspect.id
                                                                    ? {
                                                                          ...row,
                                                                          result: value,
                                                                      }
                                                                    : row,
                                                            ),
                                                        }))
                                                    }
                                                />
                                            ))}
                                        </FormGrid>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </CollapsibleSection>
            )}

            {draft.anatomy && (
                <CollapsibleSection
                    value="anatomy"
                    title="Anatomi tubuh"
                    keepMounted
                >
                    <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">
                            Catat bagian tubuh dan keterangannya. Peta tubuh
                            yang bisa diklik belum tersedia.
                        </p>
                        {draft.anatomy.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                Belum ada bagian tubuh. Pilih Tambah untuk
                                menambahkan baris.
                            </p>
                        )}
                        {draft.anatomy.map((row, index) => (
                            <div
                                key={row.id ?? `new-${index}`}
                                className="grid items-start gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
                            >
                                <LineField
                                    id={`anatomy.${index}.body_part`}
                                    label="Bagian tubuh"
                                    required
                                    value={row.body_part}
                                    error={error(`anatomy.${index}.body_part`)}
                                    onChange={(value) =>
                                        setDraft((current) => ({
                                            ...current,
                                            anatomy: (
                                                current.anatomy ?? []
                                            ).map((item, position) =>
                                                position === index
                                                    ? {
                                                          ...item,
                                                          body_part: value,
                                                      }
                                                    : item,
                                            ),
                                        }))
                                    }
                                />
                                <TextField
                                    id={`anatomy.${index}.description`}
                                    label="Keterangan"
                                    rows={1}
                                    value={row.description}
                                    error={error(
                                        `anatomy.${index}.description`,
                                    )}
                                    onChange={(value) =>
                                        setDraft((current) => ({
                                            ...current,
                                            anatomy: (
                                                current.anatomy ?? []
                                            ).map((item, position) =>
                                                position === index
                                                    ? {
                                                          ...item,
                                                          description: value,
                                                      }
                                                    : item,
                                            ),
                                        }))
                                    }
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Hapus baris ${index + 1}`}
                                    onClick={() =>
                                        setDraft((current) => ({
                                            ...current,
                                            anatomy: (
                                                current.anatomy ?? []
                                            ).filter(
                                                (_, position) =>
                                                    position !== index,
                                            ),
                                        }))
                                    }
                                >
                                    <Trash2 aria-hidden="true" />
                                </Button>
                            </div>
                        ))}
                        <ActionButton
                            action="add"
                            type="button"
                            onClick={() =>
                                setDraft((current) => ({
                                    ...current,
                                    anatomy: [
                                        ...(current.anatomy ?? []),
                                        {
                                            id: null,
                                            body_part: null,
                                            description: null,
                                        },
                                    ],
                                }))
                            }
                        />
                        <DomainSnomedStrip
                            domain="body_structure"
                            sourceField="anatomy_body_part"
                            text={(draft.anatomy ?? [])
                                .filter((row) => row.body_part?.trim())
                                .map((row) => row.body_part?.trim() ?? '')
                                .join(', ')}
                            items={(draft.domain_snomed ?? []).filter(
                                (i) => i.source_field === 'anatomy_body_part',
                            )}
                            disabled={disabled}
                            onChangeItems={(next) =>
                                setDraft((current) => ({
                                    ...current,
                                    domain_snomed: replaceDomainSnomedRows(
                                        current.domain_snomed ?? [],
                                        'anatomy_body_part',
                                        next,
                                    ),
                                }))
                            }
                        />
                    </div>
                </CollapsibleSection>
            )}

            {other && (
                <CollapsibleSection value="other" title="Lainnya" keepMounted>
                    <div className="grid items-start gap-x-6 gap-y-4 md:grid-cols-2">
                        <FormGrid columns={1}>
                            {otherText(
                                'drug_therapy',
                                'Terapi obat yang dianjurkan',
                            )}
                            {otherText(
                                'non_drug_therapy',
                                'Terapi non obat yang dianjurkan',
                            )}
                            {otherText('consumables', 'BMHP yang digunakan')}
                            <div className="space-y-1">
                                {otherText('plan', 'Rencana')}
                                <DomainSnomedStrip
                                    domain="education"
                                    sourceField="plan"
                                    text={other.plan ?? ''}
                                    items={(draft.domain_snomed ?? []).filter(
                                        (i) => i.source_field === 'plan',
                                    )}
                                    disabled={disabled}
                                    onApplySuggestion={(s) =>
                                        applyCrossFieldSuggestion(s, 'plan')
                                    }
                                    onChangeItems={(next) =>
                                        setDraft((current) => ({
                                            ...current,
                                            domain_snomed:
                                                replaceDomainSnomedRows(
                                                    current.domain_snomed ?? [],
                                                    'plan',
                                                    next,
                                                ),
                                        }))
                                    }
                                />
                            </div>
                            {otherFlag('smoking', 'Merokok')}
                            {otherFlag('alcohol', 'Konsumsi alkohol')}
                            {otherFlag(
                                'low_vegetable_fruit',
                                'Kurang sayur/buah',
                            )}
                        </FormGrid>
                        <FormGrid columns={1}>
                            <ChoiceField
                                field="other.nursing_care_type"
                                legend="Tipe askep"
                                options={options('tipe_askep')}
                                value={other.nursing_care_type}
                                error={error('other.nursing_care_type')}
                                onChange={(value) =>
                                    patch('other', { nursing_care_type: value })
                                }
                            />
                            <div className="space-y-1">
                                {otherText('education', 'Edukasi')}
                                <DomainSnomedStrip
                                    domain="education"
                                    sourceField="education"
                                    text={other.education ?? ''}
                                    items={(draft.domain_snomed ?? []).filter(
                                        (i) => i.source_field === 'education',
                                    )}
                                    disabled={disabled}
                                    hideNarrationOnly
                                    onApplySuggestion={(s) =>
                                        applyCrossFieldSuggestion(
                                            s,
                                            'education',
                                        )
                                    }
                                    onChangeItems={(next) =>
                                        setDraft((current) => ({
                                            ...current,
                                            domain_snomed:
                                                replaceDomainSnomedRows(
                                                    current.domain_snomed ?? [],
                                                    'education',
                                                    next,
                                                ),
                                        }))
                                    }
                                />
                            </div>
                            {other.nursing_care_type !== 'Text' &&
                                otherText(
                                    'nursing_care_description',
                                    'Deskripsi askep',
                                )}
                            {otherText('observation', 'Observasi')}
                            {otherText('notes', 'Keterangan lainnya')}
                            {otherText('biopsychosocial', 'Biopsikososial')}
                            {otherText(
                                'nursing_actions',
                                'Tindakan keperawatan',
                            )}
                        </FormGrid>
                    </div>
                </CollapsibleSection>
            )}
        </CollapsibleSectionGroup>
    );
}
