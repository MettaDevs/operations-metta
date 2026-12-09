import { ActionButton } from '@operations-metta/ui/action-button';
import { Alert, AlertDescription } from '@operations-metta/ui/alert';
import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import {
    DataTable,
    DataTableText,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { DatePicker } from '@operations-metta/ui/date-picker';
import { DateTimePicker } from '@operations-metta/ui/date-time-picker';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT, type TranslateFn } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
    PageDialogToolbar,
    usePageDialogRecord,
} from '@operations-metta/ui/page-dialog';
import { Switch } from '@operations-metta/ui/switch';
import { Textarea } from '@operations-metta/ui/textarea';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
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
} from '@core/platform/shell/index.ts';
import { InlineOptionLookup } from '../../clinical/vaccine/inline-option-lookup.tsx';
import { VaccineDoseUnitSelect } from '../../clinical/vaccine/vaccine-dose-unit-select.tsx';
import { normalizeVaccineDoseUnit } from '../../clinical/vaccine/vaccine-dose-unit.ts';
import { ImmunizationChart } from './immunization-chart.tsx';

type ShowData = ApiBody<'healthcareImmunizationShow'>['data'];
type VaccineOption = ShowData['vaccines'][number];
type DrugOption = ShowData['drugs'][number];
type PractitionerOption = ShowData['practitioners'][number];
type GrowthPoint = ShowData['growth']['points'][number];
type PatientHistoryItem = ShowData['patient_history'][number];

type SourceMode = 'primary' | 'not-done' | 'historical';

type DraftImmunizationRow = {
    key: string;
    id: string | null;
    mode: SourceMode;
    vaccine_id: string | null;
    vaccine_name: string;
    drug_id: string | null;
    batch_id: string | null;
    lot_number: string;
    expiration_date: string;
    report_origin: 'provider' | 'record' | 'recall' | null;
    status_reason: string;
    occurrence_at: string;
    dose_number: string;
    dose_quantity: string;
    dose_unit: string;
    route_code: string;
    site: string;
    program_reason: string;
    kfa_code: string;
    cvx_group_code: string;
    cvx_code: string;
    performer_id: string | null;
    has_aefi: boolean;
    aefi_symptoms: string;
    aefi_at: string;
    notes: string;
};

type DraftKmsProfile = {
    birth_weight_kg: string;
    birth_length_cm: string;
    child_order: string;
    delivery_type: string;
    birth_attendant: string;
    birth_place_type: string;
    note_0_5_hours: string;
    note_6_48_hours: string;
    note_3_7_days: string;
    note_8_28_days: string;
    exclusive_breastfeeding: string;
    vit_a_6_months: boolean;
    version: number | null;
};

type DraftVisitKms = {
    milestone: string;
    child_food: string;
    current_breastfeeding: 'asi_eksklusif' | 'asi_mpasi' | 'non_asi' | null;
    advice: string;
    notes: string;
    version: number | null;
};

const EMPTY_VALUE = '__none__';
const BREASTFEEDING_OPTIONS = [
    'asi_eksklusif',
    'asi_mpasi',
    'non_asi',
] as const;

function nowLocalDateTime(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function isoToLocalDateTime(value: string | null | undefined): string {
    if (!value) return '';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value.slice(0, 16);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

function formatShortDate(value: string | null | undefined): string {
    const localDate = isoToLocalDateTime(value).slice(0, 10);
    const [year, month, day] = localDate.split('-');
    return year && month && day ? `${day}/${month}/${year}` : localDate;
}

function localDateTimeToIso(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const normalized = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    return parsed.toISOString();
}

function parseNumberOrNull(raw: string): number | null {
    const trimmed = raw.trim().replace(',', '.');
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
}

function parseIntOrNull(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const num = Number.parseInt(trimmed, 10);
    return Number.isFinite(num) ? num : null;
}

function toSexCode(gender: string | null | undefined): 'M' | 'F' | null {
    if (!gender) return null;
    const lowered = gender.trim().toLowerCase();
    if (
        lowered === 'l' ||
        lowered === 'm' ||
        lowered === 'male' ||
        lowered.startsWith('laki')
    )
        return 'M';
    if (
        lowered === 'p' ||
        lowered === 'f' ||
        lowered === 'female' ||
        lowered.startsWith('perempuan')
    )
        return 'F';
    return null;
}

function buildInitialItems(data: ShowData): DraftImmunizationRow[] {
    return data.items.map((item) => ({
        key: item.id,
        id: item.id,
        mode:
            item.status === 'not-done'
                ? 'not-done'
                : item.primary_source
                  ? 'primary'
                  : 'historical',
        vaccine_id: item.vaccine_id,
        vaccine_name: item.vaccine_name,
        drug_id: item.drug_id,
        batch_id: item.batch_id,
        lot_number: item.lot_number ?? '',
        expiration_date: item.expiration_date?.slice(0, 10) ?? '',
        report_origin: item.report_origin,
        status_reason: item.status_reason ?? '',
        occurrence_at: isoToLocalDateTime(item.occurrence_at),
        dose_number: item.dose_number !== null ? String(item.dose_number) : '',
        dose_quantity:
            item.dose_quantity !== null ? String(item.dose_quantity) : '',
        dose_unit: normalizeVaccineDoseUnit(item.dose_unit) ?? 'mL',
        route_code: item.route_code ?? 'IM',
        site: item.site ?? '',
        program_reason: item.program_reason ?? '',
        kfa_code: item.kfa_code ?? '',
        cvx_group_code: item.cvx_group_code ?? '',
        cvx_code: item.cvx_code ?? '',
        performer_id: item.performer_id,
        has_aefi: item.has_aefi,
        aefi_symptoms: item.aefi_symptoms ?? '',
        aefi_at: isoToLocalDateTime(item.aefi_at),
        notes: item.notes ?? '',
    }));
}

function buildInitialKmsProfile(data: ShowData): DraftKmsProfile {
    const p = data.kms_profile;
    return {
        birth_weight_kg:
            p?.birth_weight_kg !== null && p?.birth_weight_kg !== undefined
                ? String(p.birth_weight_kg)
                : '',
        birth_length_cm:
            p?.birth_length_cm !== null && p?.birth_length_cm !== undefined
                ? String(p.birth_length_cm)
                : '',
        child_order:
            p?.child_order !== null && p?.child_order !== undefined
                ? String(p.child_order)
                : '',
        delivery_type: p?.delivery_type ?? '',
        birth_attendant: p?.birth_attendant ?? '',
        birth_place_type: p?.birth_place_type ?? '',
        note_0_5_hours: p?.note_0_5_hours ?? '',
        note_6_48_hours: p?.note_6_48_hours ?? '',
        note_3_7_days: p?.note_3_7_days ?? '',
        note_8_28_days: p?.note_8_28_days ?? '',
        exclusive_breastfeeding: p?.exclusive_breastfeeding ?? '',
        vit_a_6_months: p?.vit_a_6_months ?? false,
        version: p?.version ?? null,
    };
}

function buildInitialVisitKms(data: ShowData): DraftVisitKms {
    const v = data.visit_kms;
    return {
        milestone: v?.milestone ?? '',
        child_food: v?.child_food ?? '',
        current_breastfeeding: v?.current_breastfeeding ?? null,
        advice: v?.advice ?? '',
        notes: v?.notes ?? '',
        version: v?.version ?? null,
    };
}

function originText(
    origin: PatientHistoryItem['report_origin'],
    primarySource: boolean,
    t: TranslateFn,
): string {
    if (primarySource) return t('Pemberian faskes');
    switch (origin) {
        case 'record':
            return t('Buku KIA / Catatan');
        case 'provider':
            return t('Kader / Faskes lain');
        case 'recall':
        case null:
        default:
            return t('Ingatan pasien');
    }
}

export function useVisitImmunizationCount(destinationId: string): number {
    const { data } = useQuery({
        ...orpc.healthcareImmunizationShow.queryOptions({
            input: { params: { id: destinationId } },
            select: (response) => response.body.data,
        }),
        enabled: Boolean(destinationId),
    });
    return data?.items.length ?? 0;
}

export function ImmunizationPanel({
    destinationId,
    defaultPerformerId,
    editable,
    open,
    onOpenChange,
}: {
    destinationId: string;
    defaultPerformerId: string | null;
    editable: boolean;
    open: boolean;
    onOpenChange: (next: boolean) => void;
}): ReactNode {
    const t = useT();
    const { data, isLoading, error } = useQuery({
        ...orpc.healthcareImmunizationShow.queryOptions({
            input: { params: { id: destinationId } },
            select: (response) => response.body.data,
        }),
        enabled: open && Boolean(destinationId),
    });

    const dataKey = data
        ? `${destinationId}:${data.kms_profile?.version ?? 'x'}:${data.visit_kms?.version ?? 'x'}:${data.items.map((item) => `${item.id}:${item.version}`).join(',')}`
        : 'empty';

    return (
        <PageDialog open={open} onOpenChange={onOpenChange}>
            <PageDialogContent title={t('Imunisasi & KMS Anak')}>
                {isLoading && (
                    <PageDialogBody className="py-6">
                        <p className="text-center text-sm text-muted-foreground">
                            {t('Memuat data imunisasi dan KMS…')}
                        </p>
                    </PageDialogBody>
                )}
                {error && (
                    <PageDialogBody className="py-4">
                        <p className="text-sm text-destructive">
                            {errorText(
                                error,
                                t('Data imunisasi belum dapat dimuat.'),
                            )}
                        </p>
                    </PageDialogBody>
                )}
                {data && (
                    <ImmunizationEditor
                        key={dataKey}
                        data={data}
                        destinationId={destinationId}
                        defaultPerformerId={defaultPerformerId}
                        editable={editable}
                    />
                )}
            </PageDialogContent>
        </PageDialog>
    );
}

function ImmunizationEditor({
    data,
    destinationId,
    defaultPerformerId,
    editable,
}: {
    data: ShowData;
    destinationId: string;
    defaultPerformerId: string | null;
    editable: boolean;
}): ReactNode {
    const t = useT();
    const queryClient = useQueryClient();
    const portalContainer = useRef<HTMLDivElement>(null);

    const [activeTab, setActiveTab] = useState<'pemberian' | 'kms'>(
        'pemberian',
    );
    const [ageFilter, setAgeFilter] = useState<'semua' | 'anak' | 'dewasa'>(
        () => (data.age.is_child ? 'anak' : 'dewasa'),
    );
    const [catalogSize, setCatalogSize] = useState<
        'full' | 'medium' | 'compact'
    >('full');
    const [items, setItems] = useState<DraftImmunizationRow[]>(() =>
        buildInitialItems(data),
    );
    const [kmsProfile, setKmsProfile] = useState<DraftKmsProfile>(() =>
        buildInitialKmsProfile(data),
    );
    const [visitKms, setVisitKms] = useState<DraftVisitKms>(() =>
        buildInitialVisitKms(data),
    );
    const [snapshot, setSnapshot] = useState<string>(() =>
        JSON.stringify({
            items: buildInitialItems(data),
            kmsProfile: buildInitialKmsProfile(data),
            visitKms: buildInitialVisitKms(data),
        }),
    );
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);

    const dirty = useMemo(() => {
        return JSON.stringify({ items, kmsProfile, visitKms }) !== snapshot;
    }, [items, kmsProfile, visitKms, snapshot]);

    usePageDialogRecord({
        recordTitle: `${data.patient.name} · ${t('{months} bln {days} hr', {
            months: data.age.months,
            days: data.age.days,
        })}`,
        editing: editable,
        dirty,
        mainNavigation: (
            <>
                <Button
                    type="button"
                    variant="ghost"
                    size="command"
                    aria-current={
                        activeTab === 'pemberian' ? 'page' : undefined
                    }
                    className={
                        activeTab === 'pemberian'
                            ? 'rounded-none border-b-2 border-primary text-primary'
                            : 'rounded-none text-muted-foreground'
                    }
                    onClick={() => setActiveTab('pemberian')}
                >
                    {t('Pemberian Imunisasi ({count})', {
                        count: items.length,
                    })}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="command"
                    aria-current={activeTab === 'kms' ? 'page' : undefined}
                    className={
                        activeTab === 'kms'
                            ? 'rounded-none border-b-2 border-primary text-primary'
                            : 'rounded-none text-muted-foreground'
                    }
                    onClick={() => setActiveTab('kms')}
                >
                    {t('Grafik & KMS Anak')}
                </Button>
            </>
        ),
    });

    const historyByVaccineId = useMemo(() => {
        const grouped = new Map<string, PatientHistoryItem[]>();
        for (const h of data.patient_history) {
            if (!h.vaccine_id) continue;
            const list = grouped.get(h.vaccine_id) ?? [];
            list.push(h);
            grouped.set(h.vaccine_id, list);
        }
        return grouped;
    }, [data.patient_history]);

    const groupedCatalog = useMemo(() => {
        const groups = new Map<
            string,
            { categoryName: string; items: VaccineOption[] }
        >();
        for (const vaccine of data.vaccines) {
            if (
                ageFilter !== 'semua' &&
                vaccine.age_group !== 'semua' &&
                vaccine.age_group !== ageFilter
            ) {
                continue;
            }
            const group = groups.get(vaccine.category_id) ?? {
                categoryName: vaccine.category_name,
                items: [],
            };
            group.items.push(vaccine);
            groups.set(vaccine.category_id, group);
        }
        return [...groups.values()];
    }, [data, ageFilter]);

    const addFromVaccine = (vaccine: VaccineOption | null) => {
        if (!editable) return;
        const firstBatch = vaccine?.batches[0] ?? null;
        const prior = vaccine ? (historyByVaccineId.get(vaccine.id) ?? []) : [];
        const maxDose = prior.reduce(
            (acc, row) => Math.max(acc, row.dose_number ?? 0),
            0,
        );
        const suggestedDose =
            maxDose > 0 ? maxDose + 1 : (vaccine?.default_dose_number ?? 1);
        const nextRow: DraftImmunizationRow = {
            key: `new-${crypto.randomUUID()}`,
            id: null,
            mode: 'primary',
            vaccine_id: vaccine?.id ?? null,
            vaccine_name: vaccine?.name ?? '',
            drug_id: vaccine?.drug_id ?? null,
            batch_id: firstBatch?.id ?? null,
            lot_number: firstBatch?.batch_number ?? '',
            expiration_date: firstBatch?.expiry_date?.slice(0, 10) ?? '',
            report_origin: null,
            status_reason: '',
            occurrence_at: nowLocalDateTime(),
            dose_number: String(suggestedDose),
            dose_quantity: String(vaccine?.default_dose_quantity ?? 0.5),
            dose_unit: normalizeVaccineDoseUnit(vaccine?.dose_unit) ?? 'mL',
            route_code: vaccine?.route_code ?? 'IM',
            site: '',
            program_reason: vaccine?.program_reason ?? 'IM-Dasar',
            kfa_code: vaccine?.kfa_code ?? '',
            cvx_group_code: vaccine?.cvx_group_code ?? '',
            cvx_code: vaccine?.cvx_code ?? '',
            performer_id: defaultPerformerId,
            has_aefi: false,
            aefi_symptoms: '',
            aefi_at: '',
            notes: '',
        };
        setItems((current) => [...current, nextRow]);
    };

    const updateRow = (key: string, patch: Partial<DraftImmunizationRow>) => {
        setItems((current) =>
            current.map((row) =>
                row.key === key ? { ...row, ...patch } : row,
            ),
        );
    };

    const removeRow = (key: string) => {
        setItems((current) => current.filter((row) => row.key !== key));
    };

    const save = async () => {
        if (!editable || !kmsProfile || !visitKms) return;
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.healthcareImmunizationSave({
                params: { id: destinationId },
                body: {
                    kms_profile: {
                        birth_weight_kg: parseNumberOrNull(
                            kmsProfile.birth_weight_kg,
                        ),
                        birth_length_cm: parseNumberOrNull(
                            kmsProfile.birth_length_cm,
                        ),
                        child_order: parseIntOrNull(kmsProfile.child_order),
                        delivery_type: kmsProfile.delivery_type.trim() || null,
                        birth_attendant:
                            kmsProfile.birth_attendant.trim() || null,
                        birth_place_type:
                            kmsProfile.birth_place_type.trim() || null,
                        note_0_5_hours:
                            kmsProfile.note_0_5_hours.trim() || null,
                        note_6_48_hours:
                            kmsProfile.note_6_48_hours.trim() || null,
                        note_3_7_days: kmsProfile.note_3_7_days.trim() || null,
                        note_8_28_days:
                            kmsProfile.note_8_28_days.trim() || null,
                        exclusive_breastfeeding:
                            kmsProfile.exclusive_breastfeeding.trim() || null,
                        vit_a_6_months: kmsProfile.vit_a_6_months,
                        version: kmsProfile.version,
                    },
                    visit_kms: {
                        milestone: visitKms.milestone.trim() || null,
                        child_food: visitKms.child_food.trim() || null,
                        current_breastfeeding: visitKms.current_breastfeeding,
                        advice: visitKms.advice.trim() || null,
                        notes: visitKms.notes.trim() || null,
                        version: visitKms.version,
                    },
                    items: items.map((row) => ({
                        id: row.id,
                        vaccine_id: row.vaccine_id,
                        vaccine_name: row.vaccine_name.trim() || null,
                        drug_id: row.mode === 'primary' ? row.drug_id : null,
                        batch_id: row.mode === 'primary' ? row.batch_id : null,
                        status:
                            row.mode === 'not-done' ? 'not-done' : 'completed',
                        status_reason:
                            row.mode === 'not-done'
                                ? row.status_reason.trim() || null
                                : null,
                        primary_source: row.mode !== 'historical',
                        report_origin:
                            row.mode === 'historical'
                                ? (row.report_origin ?? 'recall')
                                : null,
                        occurrence_at:
                            localDateTimeToIso(row.occurrence_at) ??
                            new Date().toISOString(),
                        dose_number:
                            row.mode === 'not-done'
                                ? null
                                : parseIntOrNull(row.dose_number),
                        dose_quantity:
                            row.mode === 'primary'
                                ? parseNumberOrNull(row.dose_quantity)
                                : null,
                        dose_unit:
                            row.mode === 'primary'
                                ? (normalizeVaccineDoseUnit(row.dose_unit) ??
                                  'mL')
                                : null,
                        route_code:
                            row.mode === 'primary'
                                ? row.route_code.trim() || 'IM'
                                : null,
                        site:
                            row.mode === 'primary'
                                ? row.site.trim() || null
                                : null,
                        lot_number:
                            row.mode === 'primary' && !row.batch_id
                                ? row.lot_number.trim() || null
                                : row.lot_number.trim() || null,
                        expiration_date:
                            row.mode === 'primary' && !row.batch_id
                                ? row.expiration_date.trim() || null
                                : row.expiration_date.trim() || null,
                        program_reason: row.program_reason.trim() || null,
                        kfa_code:
                            row.mode === 'primary'
                                ? row.kfa_code.trim() || null
                                : null,
                        cvx_group_code: row.cvx_group_code.trim() || null,
                        cvx_code: row.cvx_code.trim() || null,
                        performer_id: row.performer_id,
                        has_aefi: row.mode === 'primary' ? row.has_aefi : false,
                        aefi_symptoms:
                            row.mode === 'primary' && row.has_aefi
                                ? row.aefi_symptoms.trim() || null
                                : null,
                        aefi_at:
                            row.mode === 'primary' && row.has_aefi
                                ? localDateTimeToIso(row.aefi_at)
                                : null,
                        notes: row.notes.trim() || null,
                    })),
                },
            });
            await queryClient.invalidateQueries({
                queryKey: orpc.healthcareImmunizationShow.queryKey({
                    input: { params: { id: destinationId } },
                }),
            });
            const savedItems = buildInitialItems(body.data);
            const savedProfile = buildInitialKmsProfile(body.data);
            const savedVisit = buildInitialVisitKms(body.data);
            setItems(savedItems);
            setKmsProfile(savedProfile);
            setVisitKms(savedVisit);
            setSnapshot(
                JSON.stringify({
                    items: savedItems,
                    kmsProfile: savedProfile,
                    visitKms: savedVisit,
                }),
            );
            toast.success(t('Data imunisasi dan KMS disimpan.'));
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(caught, t('Data imunisasi belum tersimpan.')),
                );
        } finally {
            setBusy(false);
        }
    };

    const patientSex = toSexCode(data.patient.gender);
    const currentGrowth = data.growth.current ?? null;

    const historyColumns: DataTableColumn<PatientHistoryItem>[] = [
        {
            id: 'date',
            header: t('Tanggal'),
            width: 150,
            cell: (row) => (
                <DataTableText>
                    {isoToLocalDateTime(row.occurrence_at).replace('T', ' ')}
                </DataTableText>
            ),
        },
        {
            id: 'vaccine',
            header: t('Vaksin'),
            width: 220,
            cell: (row) => <DataTableText>{row.vaccine_name}</DataTableText>,
        },
        {
            id: 'dose',
            header: t('Dosis'),
            width: 80,
            cell: (row) => (
                <DataTableText>
                    {row.dose_number !== null ? `#${row.dose_number}` : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'lot',
            header: t('No. Batch'),
            width: 120,
            cell: (row) => (
                <DataTableText>{row.lot_number ?? '-'}</DataTableText>
            ),
        },
        {
            id: 'origin',
            header: t('Sumber'),
            width: 150,
            cell: (row) => (
                <DataTableText>
                    {originText(row.report_origin, row.primary_source, t)}
                </DataTableText>
            ),
        },
        {
            id: 'aefi',
            header: t('KIPI / Catatan'),
            width: 220,
            cell: (row) => (
                <DataTableText>
                    {row.has_aefi
                        ? `${t('KIPI')}: ${row.aefi_symptoms ?? '-'}`
                        : (row.notes ?? '-')}
                </DataTableText>
            ),
        },
    ];

    const growthColumns: DataTableColumn<GrowthPoint>[] = [
        {
            id: 'date',
            header: t('Tanggal'),
            width: 105,
            cell: (row) => <DataTableText>{row.date}</DataTableText>,
        },
        {
            id: 'source',
            header: t('Sumber'),
            width: 110,
            cell: (row) => (
                <DataTableText>
                    {row.source === 'birth'
                        ? t('Lahir')
                        : row.source === 'examination'
                          ? t('Pemeriksaan')
                          : t('Registrasi')}
                </DataTableText>
            ),
        },
        {
            id: 'age',
            header: t('Umur'),
            width: 105,
            cell: (row) => (
                <DataTableText>
                    {t('{months}b {days}h', {
                        months: row.month,
                        days: row.remaining_days,
                    })}
                </DataTableText>
            ),
        },
        {
            id: 'weight',
            header: t('BB (kg)'),
            width: 85,
            cell: (row) => (
                <DataTableText>
                    {row.weight_kg !== null ? String(row.weight_kg) : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'height',
            header: t('PB/TB (cm)'),
            width: 95,
            cell: (row) => (
                <DataTableText>
                    {row.height_cm !== null ? String(row.height_cm) : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'bmi',
            header: t('IMT'),
            width: 75,
            cell: (row) => (
                <DataTableText>
                    {row.bmi !== null ? String(row.bmi) : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'kbm',
            header: t('KBM / Selisih'),
            width: 125,
            cell: (row) => (
                <DataTableText>
                    {row.kbm_grams !== null
                        ? `${row.weight_gain_grams !== null ? `${row.weight_gain_grams} g` : '-'} / min ${row.kbm_grams} g`
                        : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'kms',
            header: 'N/T/B/O',
            width: 80,
            cell: (row) =>
                row.kms_status ? (
                    <Badge
                        variant={
                            row.kms_status === 'N'
                                ? 'default'
                                : row.kms_status === 'T'
                                  ? 'destructive'
                                  : 'secondary'
                        }
                    >
                        {row.kms_status}
                    </Badge>
                ) : (
                    <DataTableText>-</DataTableText>
                ),
        },
        {
            id: 'bb_u',
            header: t('BB/U (WHO)'),
            width: 165,
            cell: (row) => (
                <DataTableText>
                    {row.bb_u.z_score !== null
                        ? `${row.bb_u.z_score > 0 ? '+' : ''}${row.bb_u.z_score} SD (${row.bb_u.status ?? '-'})`
                        : '-'}
                </DataTableText>
            ),
        },
        {
            id: 'pb_tb_u',
            header: t('PB-TB/U (WHO)'),
            width: 155,
            cell: (row) => (
                <DataTableText>
                    {row.pb_tb_u.z_score !== null
                        ? `${row.pb_tb_u.z_score > 0 ? '+' : ''}${row.pb_tb_u.z_score} SD (${row.pb_tb_u.status ?? '-'})`
                        : '-'}
                </DataTableText>
            ),
        },
    ];

    return (
        <div ref={portalContainer} className="flex min-h-0 flex-1 flex-col">
            <form
                noValidate
                className="flex min-h-0 flex-1 flex-col"
                onSubmit={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void save();
                }}
            >
                <PageDialogToolbar>
                    {editable && (
                        <>
                            <ActionButton
                                action="save"
                                type="submit"
                                disabled={busy}
                                pending={busy}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => addFromVaccine(null)}
                            >
                                <Plus aria-hidden="true" />
                                {t('Tambah vaksin')}
                            </Button>
                        </>
                    )}
                </PageDialogToolbar>
                <FormErrorHeader
                    errors={errors}
                    message={message}
                    operation={t('Data imunisasi belum tersimpan')}
                />
                <PageDialogBody className="space-y-4 py-3">
                    {!editable && (
                        <Alert>
                            <AlertDescription>
                                {t(
                                    'Kunjungan belum dalam status Diperiksa. Klik Mulai periksa pada bar atas untuk menambah atau mengubah data imunisasi dan KMS.',
                                )}
                            </AlertDescription>
                        </Alert>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold">
                                {data.patient.name}
                            </span>
                            <Badge variant="outline">
                                {patientSex === 'M'
                                    ? t('Laki-laki')
                                    : patientSex === 'F'
                                      ? t('Perempuan')
                                      : t('Jenis kelamin belum diisi')}
                            </Badge>
                            <Badge variant="secondary">
                                {t('{months} bln {days} hr', {
                                    months: data.age.months,
                                    days: data.age.days,
                                })}
                            </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                            {data.patient.mother_name && (
                                <span>
                                    {t('Ibu: {name}', {
                                        name: data.patient.mother_name,
                                    })}
                                </span>
                            )}
                            {data.patient.father_name && (
                                <span>
                                    {t('Ayah: {name}', {
                                        name: data.patient.father_name,
                                    })}
                                </span>
                            )}
                        </div>
                    </div>

                    {activeTab === 'pemberian' && (
                        <CollapsibleSectionGroup
                            defaultValue={[
                                'quick-pick',
                                'given-list',
                                'prior-history',
                            ]}
                        >
                            {editable && (
                                <CollapsibleSection
                                    value="quick-pick"
                                    title={t('Pilih cepat dari daftar vaksin')}
                                >
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-1">
                                                {(
                                                    [
                                                        ['semua', t('Semua')],
                                                        ['anak', t('Anak')],
                                                        ['dewasa', t('Dewasa')],
                                                    ] as const
                                                ).map(([key, label]) => (
                                                    <Button
                                                        key={key}
                                                        type="button"
                                                        size="xs"
                                                        variant={
                                                            ageFilter === key
                                                                ? 'default'
                                                                : 'outline'
                                                        }
                                                        onClick={() =>
                                                            setAgeFilter(key)
                                                        }
                                                    >
                                                        {label}
                                                    </Button>
                                                ))}
                                            </div>
                                            <div
                                                className="flex flex-wrap items-center gap-1"
                                                role="group"
                                                aria-label={t(
                                                    'Ukuran kotak daftar',
                                                )}
                                            >
                                                {(
                                                    [
                                                        ['full', t('Penuh')],
                                                        ['medium', t('Sedang')],
                                                        [
                                                            'compact',
                                                            t('Ringkas'),
                                                        ],
                                                    ] as const
                                                ).map(
                                                    ([sizeKey, sizeLabel]) => (
                                                        <Button
                                                            key={sizeKey}
                                                            type="button"
                                                            size="xs"
                                                            variant={
                                                                catalogSize ===
                                                                sizeKey
                                                                    ? 'secondary'
                                                                    : 'ghost'
                                                            }
                                                            onClick={() =>
                                                                setCatalogSize(
                                                                    sizeKey,
                                                                )
                                                            }
                                                        >
                                                            {sizeLabel}
                                                        </Button>
                                                    ),
                                                )}
                                            </div>
                                        </div>
                                        <div
                                            className={
                                                catalogSize === 'full'
                                                    ? 'grid grid-cols-1 gap-x-4 gap-y-2 md:grid-cols-2 xl:grid-cols-3'
                                                    : catalogSize === 'medium'
                                                      ? 'grid max-h-64 min-h-32 resize-y grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto rounded-md border p-2 md:grid-cols-2 xl:grid-cols-3'
                                                      : 'grid max-h-36 min-h-24 resize-y grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto rounded-md border p-2 md:grid-cols-2 xl:grid-cols-3'
                                            }
                                        >
                                            {groupedCatalog.map((group) => (
                                                <div
                                                    key={group.categoryName}
                                                    className="space-y-1"
                                                >
                                                    <p className="border-b pb-0.5 text-xs font-medium text-muted-foreground">
                                                        {group.categoryName}
                                                    </p>
                                                    <div className="flex flex-wrap gap-1">
                                                        {group.items.map(
                                                            (v) => {
                                                                const prior =
                                                                    historyByVaccineId.get(
                                                                        v.id,
                                                                    ) ?? [];
                                                                const priorCount =
                                                                    prior.length;
                                                                const lastDate =
                                                                    prior[0]
                                                                        ? formatShortDate(
                                                                              prior[0]
                                                                                  .occurrence_at,
                                                                          )
                                                                        : null;
                                                                return (
                                                                    <Button
                                                                        key={
                                                                            v.id
                                                                        }
                                                                        type="button"
                                                                        size="xs"
                                                                        title={
                                                                            priorCount >
                                                                                0 &&
                                                                            lastDate
                                                                                ? t(
                                                                                      'Sudah diberikan {count}x, terakhir {date}',
                                                                                      {
                                                                                          count: priorCount,
                                                                                          date: lastDate,
                                                                                      },
                                                                                  )
                                                                                : undefined
                                                                        }
                                                                        variant={
                                                                            priorCount >
                                                                            0
                                                                                ? 'secondary'
                                                                                : 'outline'
                                                                        }
                                                                        onClick={() =>
                                                                            addFromVaccine(
                                                                                v,
                                                                            )
                                                                        }
                                                                    >
                                                                        {priorCount >
                                                                            0 && (
                                                                            <Check
                                                                                className="size-3 text-emerald-600 dark:text-emerald-400"
                                                                                aria-hidden="true"
                                                                            />
                                                                        )}
                                                                        <span>
                                                                            {
                                                                                v.name
                                                                            }
                                                                        </span>
                                                                        {v.kfa_code && (
                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                {`KFA ${v.kfa_code}`}
                                                                            </span>
                                                                        )}
                                                                        {priorCount >
                                                                            0 && (
                                                                            <Badge
                                                                                variant="outline"
                                                                                className="px-1 py-0 text-[10px]"
                                                                            >
                                                                                {lastDate
                                                                                    ? `${priorCount}x · ${lastDate}`
                                                                                    : `${priorCount}x`}
                                                                            </Badge>
                                                                        )}
                                                                    </Button>
                                                                );
                                                            },
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </CollapsibleSection>
                            )}

                            <CollapsibleSection
                                value="given-list"
                                title={t('Imunisasi Kunjungan Ini ({count})', {
                                    count: items.length,
                                })}
                            >
                                {items.length === 0 ? (
                                    <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                                        {editable
                                            ? t(
                                                  'Belum ada imunisasi pada kunjungan ini. Klik salah satu vaksin di atas atau Tambah vaksin.',
                                              )
                                            : t(
                                                  'Belum ada imunisasi pada kunjungan ini.',
                                              )}
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        {items.map((row, index) => (
                                            <ImmunizationRowCard
                                                key={row.key}
                                                row={row}
                                                index={index}
                                                editable={editable}
                                                vaccines={data.vaccines}
                                                drugs={data.drugs}
                                                practitioners={
                                                    data.practitioners
                                                }
                                                priorHistory={
                                                    row.vaccine_id
                                                        ? (historyByVaccineId.get(
                                                              row.vaccine_id,
                                                          ) ?? [])
                                                        : []
                                                }
                                                portalContainer={
                                                    portalContainer
                                                }
                                                onUpdate={(patch) =>
                                                    updateRow(row.key, patch)
                                                }
                                                onRemove={() =>
                                                    removeRow(row.key)
                                                }
                                                t={t}
                                            />
                                        ))}
                                    </div>
                                )}
                            </CollapsibleSection>

                            <CollapsibleSection
                                value="prior-history"
                                title={t('Riwayat Imunisasi Pasien ({count})', {
                                    count: data.patient_history.length,
                                })}
                            >
                                <DataTable
                                    data={data.patient_history}
                                    columns={historyColumns}
                                    getRowKey={(row) => row.id}
                                    getRowLabel={(row) => row.vaccine_name}
                                    emptyMessage={t(
                                        'Belum ada riwayat imunisasi sebelumnya.',
                                    )}
                                />
                            </CollapsibleSection>
                        </CollapsibleSectionGroup>
                    )}

                    {activeTab === 'kms' && (
                        <CollapsibleSectionGroup
                            defaultValue={[
                                'growth-chart',
                                'growth-history',
                                'visit-kms',
                            ]}
                        >
                            <CollapsibleSection
                                value="growth-chart"
                                title={t('Grafik Pertumbuhan WHO & KMS')}
                            >
                                <div className="space-y-4">
                                    <GrowthSummaryStrip
                                        current={currentGrowth}
                                        t={t}
                                    />

                                    <ImmunizationChart
                                        growth={data.growth}
                                        ageMonths={data.age.months}
                                        patientSex={patientSex}
                                    />
                                </div>
                            </CollapsibleSection>

                            <CollapsibleSection
                                value="growth-history"
                                title={t(
                                    'Riwayat Pengukuran & Penimbangan ({count})',
                                    {
                                        count: data.growth.points.length,
                                    },
                                )}
                            >
                                <DataTable
                                    data={data.growth.points}
                                    columns={growthColumns}
                                    getRowKey={(row) =>
                                        `${row.source}-${row.visit_id ?? 'birth'}-${row.date}-${row.total_decimal_months}`
                                    }
                                    getRowLabel={(row) => row.date}
                                    emptyMessage={t(
                                        'Belum ada data penimbangan atau pengukuran.',
                                    )}
                                />
                            </CollapsibleSection>

                            <CollapsibleSection
                                value="visit-kms"
                                title={t(
                                    'Perkembangan & Konseling KMS (Kunjungan Ini)',
                                )}
                            >
                                <FormGrid>
                                    <FormControl>
                                        <Input
                                            label={t(
                                                'Kepandaian / Tahap perkembangan',
                                            )}
                                            maxLength={500}
                                            readOnly={!editable}
                                            value={visitKms.milestone}
                                            onChange={(e) =>
                                                setVisitKms({
                                                    ...visitKms,
                                                    milestone: e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <InlineOptionLookup
                                            label={t('Status ASI saat ini')}
                                            editable={editable}
                                            portalContainer={portalContainer}
                                            items={[
                                                {
                                                    value: EMPTY_VALUE,
                                                    label: t('Belum diisi'),
                                                },
                                                {
                                                    value: 'asi_eksklusif',
                                                    label: t('ASI Eksklusif'),
                                                },
                                                {
                                                    value: 'asi_mpasi',
                                                    label: t('ASI + MPASI'),
                                                },
                                                {
                                                    value: 'non_asi',
                                                    label: t(
                                                        'Non ASI / Susu Formula',
                                                    ),
                                                },
                                            ]}
                                            value={
                                                visitKms.current_breastfeeding ??
                                                EMPTY_VALUE
                                            }
                                            onChange={(value) =>
                                                setVisitKms({
                                                    ...visitKms,
                                                    current_breastfeeding:
                                                        BREASTFEEDING_OPTIONS.find(
                                                            (opt) =>
                                                                opt === value,
                                                        ) ?? null,
                                                })
                                            }
                                            emptyMessage={t('Tidak ditemukan.')}
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Makanan anak / MPASI')}
                                            maxLength={500}
                                            readOnly={!editable}
                                            value={visitKms.child_food}
                                            onChange={(e) =>
                                                setVisitKms({
                                                    ...visitKms,
                                                    child_food: e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t(
                                                'Nasihat / Konseling gizi',
                                            )}
                                            maxLength={500}
                                            readOnly={!editable}
                                            value={visitKms.advice}
                                            onChange={(e) =>
                                                setVisitKms({
                                                    ...visitKms,
                                                    advice: e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                </FormGrid>
                            </CollapsibleSection>

                            <CollapsibleSection
                                value="birth-profile"
                                title={t(
                                    'Profil Kelahiran & Catatan Neonatal (KMS)',
                                )}
                            >
                                <FormGrid>
                                    <FormControl
                                        error={
                                            errors[
                                                'kms_profile.birth_weight_kg'
                                            ]?.[0]
                                        }
                                    >
                                        <Input
                                            label={t('Berat lahir (kg)')}
                                            inputMode="decimal"
                                            readOnly={!editable}
                                            value={kmsProfile.birth_weight_kg}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    birth_weight_kg:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl
                                        error={
                                            errors[
                                                'kms_profile.birth_length_cm'
                                            ]?.[0]
                                        }
                                    >
                                        <Input
                                            label={t('Panjang lahir (cm)')}
                                            inputMode="decimal"
                                            readOnly={!editable}
                                            value={kmsProfile.birth_length_cm}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    birth_length_cm:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Anak ke-')}
                                            inputMode="numeric"
                                            readOnly={!editable}
                                            value={kmsProfile.child_order}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    child_order: e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Jenis persalinan')}
                                            maxLength={50}
                                            readOnly={!editable}
                                            value={kmsProfile.delivery_type}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    delivery_type:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Penolong persalinan')}
                                            maxLength={50}
                                            readOnly={!editable}
                                            value={kmsProfile.birth_attendant}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    birth_attendant:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Tempat bersalin')}
                                            maxLength={50}
                                            readOnly={!editable}
                                            value={kmsProfile.birth_place_type}
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    birth_place_type:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <FormControl>
                                        <Input
                                            label={t('Riwayat ASI eksklusif')}
                                            maxLength={20}
                                            readOnly={!editable}
                                            value={
                                                kmsProfile.exclusive_breastfeeding
                                            }
                                            onChange={(e) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    exclusive_breastfeeding:
                                                        e.target.value,
                                                })
                                            }
                                        />
                                    </FormControl>
                                    <Field
                                        orientation="horizontal"
                                        className="w-auto"
                                    >
                                        <Switch
                                            id="kms-vit-a"
                                            checked={kmsProfile.vit_a_6_months}
                                            disabled={!editable}
                                            onCheckedChange={(checked) =>
                                                setKmsProfile({
                                                    ...kmsProfile,
                                                    vit_a_6_months: checked,
                                                })
                                            }
                                        />
                                        <FieldLabel htmlFor="kms-vit-a">
                                            {t(
                                                'Vitamin A 6 bulan sudah diberikan',
                                            )}
                                        </FieldLabel>
                                    </Field>
                                </FormGrid>
                            </CollapsibleSection>
                        </CollapsibleSectionGroup>
                    )}
                </PageDialogBody>
            </form>
        </div>
    );
}

function GrowthSummaryStrip({
    current,
    t,
}: {
    current: GrowthPoint | null;
    t: TranslateFn;
}): ReactNode {
    if (!current) {
        return (
            <div className="rounded-lg border border-dashed bg-muted/20 p-3 text-xs text-muted-foreground">
                {t(
                    'Isi berat badan atau tinggi badan pada Antropometri pemeriksaan agar KBM dan Z-score WHO terhitung otomatis.',
                )}
            </div>
        );
    }

    if (current.adult_bmi) {
        return (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-lg border bg-card p-3">
                    <div className="text-xs text-muted-foreground">
                        {t('IMT Dewasa')}
                    </div>
                    <div className="mt-1 text-lg font-semibold">
                        {`${current.adult_bmi.bmi} kg/m2`}
                    </div>
                    <div className="text-xs font-medium text-primary">
                        {current.adult_bmi.status}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <div className="rounded-lg border bg-card p-2.5">
                <div className="text-[11px] text-muted-foreground">
                    {t('KBM & Status KMS')}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                    <span className="text-sm font-semibold">
                        {current.kbm_grams !== null
                            ? t('Min {g} g', { g: current.kbm_grams })
                            : '-'}
                    </span>
                    {current.kms_status && (
                        <Badge
                            variant={
                                current.kms_status === 'N'
                                    ? 'default'
                                    : current.kms_status === 'T'
                                      ? 'destructive'
                                      : 'secondary'
                            }
                        >
                            {current.kms_status}
                        </Badge>
                    )}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {current.weight_gain_grams !== null
                        ? t('Selisih {g} g', { g: current.weight_gain_grams })
                        : '-'}
                </div>
            </div>
            {(
                [
                    [t('BB / Umur'), current.bb_u],
                    [t('PB-TB / Umur'), current.pb_tb_u],
                    [t('BB / PB-TB'), current.bb_pb_tb],
                    [t('IMT / Umur'), current.imt_u],
                ] as const
            ).map(([title, res]) => (
                <div key={title} className="rounded-lg border bg-card p-2.5">
                    <div className="text-[11px] text-muted-foreground">
                        {title}
                    </div>
                    <div className="mt-1 text-sm font-semibold">
                        {res.z_score !== null
                            ? `${res.z_score > 0 ? '+' : ''}${res.z_score} SD`
                            : '-'}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {res.status ?? '-'}
                    </div>
                </div>
            ))}
        </div>
    );
}

function ImmunizationRowCard({
    row,
    index,
    editable,
    vaccines,
    drugs,
    practitioners,
    priorHistory,
    portalContainer,
    onUpdate,
    onRemove,
    t,
}: {
    row: DraftImmunizationRow;
    index: number;
    editable: boolean;
    vaccines: VaccineOption[];
    drugs: DrugOption[];
    practitioners: PractitionerOption[];
    priorHistory: PatientHistoryItem[];
    portalContainer: React.RefObject<HTMLDivElement | null>;
    onUpdate: (patch: Partial<DraftImmunizationRow>) => void;
    onRemove: () => void;
    t: TranslateFn;
}): ReactNode {
    const selectedVaccine =
        vaccines.find((v) => v.id === row.vaccine_id) ?? null;
    const selectedDrug = drugs.find((d) => d.id === row.drug_id) ?? null;
    const selectedPerformer =
        practitioners.find((p) => p.id === row.performer_id) ?? null;
    const availableBatches = selectedDrug?.batches ?? [];

    const onSelectVaccine = (vaccine: VaccineOption) => {
        const firstBatch = vaccine.batches[0] ?? null;
        onUpdate({
            vaccine_id: vaccine.id,
            vaccine_name: vaccine.name,
            drug_id: vaccine.drug_id ?? null,
            batch_id: firstBatch?.id ?? null,
            lot_number: firstBatch?.batch_number ?? '',
            expiration_date: firstBatch?.expiry_date?.slice(0, 10) ?? '',
            dose_number: String(vaccine.default_dose_number ?? 1),
            dose_quantity: String(vaccine.default_dose_quantity ?? 0.5),
            dose_unit: normalizeVaccineDoseUnit(vaccine.dose_unit) ?? 'mL',
            route_code: vaccine.route_code ?? 'IM',
            program_reason: vaccine.program_reason ?? row.program_reason,
            kfa_code: vaccine.kfa_code ?? '',
            cvx_group_code: vaccine.cvx_group_code ?? '',
            cvx_code: vaccine.cvx_code ?? '',
        });
    };

    const onSelectDrug = (drug: DrugOption) => {
        const firstBatch = drug.batches[0] ?? null;
        onUpdate({
            drug_id: drug.id,
            batch_id: firstBatch?.id ?? null,
            lot_number: firstBatch?.batch_number ?? '',
            expiration_date: firstBatch?.expiry_date?.slice(0, 10) ?? '',
            kfa_code: drug.kfa_code ?? row.kfa_code,
        });
    };

    const modeBadge =
        row.mode === 'not-done'
            ? { variant: 'destructive' as const, label: t('Ditunda / Ditolak') }
            : row.mode === 'historical'
              ? { variant: 'secondary' as const, label: t('Riwayat Luar') }
              : { variant: 'default' as const, label: t('Diberikan') };

    return (
        <div className="space-y-3 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                        {`#${index + 1}`}
                    </span>
                    <span className="text-sm font-semibold">
                        {row.vaccine_name || t('Vaksin belum dipilih')}
                    </span>
                    <Badge variant={modeBadge.variant}>{modeBadge.label}</Badge>
                    {row.kfa_code && (
                        <Badge variant="outline">{`KFA ${row.kfa_code}`}</Badge>
                    )}
                    {row.lot_number && (
                        <Badge variant="outline">{`Lot ${row.lot_number}`}</Badge>
                    )}
                </div>
                {editable && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        aria-label={t('Hapus baris')}
                        onClick={onRemove}
                    >
                        <Trash2 aria-hidden="true" />
                    </Button>
                )}
            </div>

            {priorHistory.length > 0 && row.mode === 'primary' && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>
                        {t(
                            'Pasien sudah pernah menerima vaksin ini {count}x sebelumnya (terakhir {date}). Pastikan ini dosis lanjutan / booster.',
                            {
                                count: priorHistory.length,
                                date: formatShortDate(
                                    priorHistory[0]?.occurrence_at,
                                ),
                            },
                        )}
                    </span>
                </div>
            )}

            <FormGrid>
                <FormControl>
                    <InlineOptionLookup
                        label={t('Jenis pencatatan')}
                        editable={editable}
                        portalContainer={portalContainer}
                        items={[
                            {
                                value: 'primary',
                                label: t('Diberikan pada kunjungan ini'),
                            },
                            {
                                value: 'not-done',
                                label: t('Ditunda / Ditolak'),
                            },
                            {
                                value: 'historical',
                                label: t('Riwayat imunisasi luar'),
                            },
                        ]}
                        value={row.mode}
                        onChange={(value) => {
                            if (
                                value === 'primary' ||
                                value === 'not-done' ||
                                value === 'historical'
                            ) {
                                onUpdate({
                                    mode: value,
                                    ...(value === 'historical'
                                        ? { report_origin: 'recall' }
                                        : { report_origin: null }),
                                });
                            }
                        }}
                        emptyMessage={t('Tidak ditemukan.')}
                    />
                </FormControl>

                <FormControl>
                    <InlineLookup
                        label={t('Vaksin (Master)')}
                        disabled={!editable}
                        items={vaccines}
                        value={selectedVaccine}
                        displayValue={selectedVaccine?.name ?? row.vaccine_name}
                        onValueChange={onSelectVaccine}
                        getItemValue={(v) => v.id}
                        getItemLabel={(v) => v.name}
                        getSearchText={(v) =>
                            `${v.code} ${v.name} ${v.category_name} ${v.kfa_code ?? ''}`
                        }
                        placeholder={t('Cari vaksin…')}
                        emptyMessage={t('Vaksin tidak ditemukan.')}
                        showDetails={false}
                        showFullList={false}
                        portalContainer={portalContainer}
                        columns={[
                            {
                                id: 'code',
                                header: t('Kode'),
                                width: 90,
                                cell: (v) => v.code,
                            },
                            {
                                id: 'name',
                                header: t('Nama'),
                                width: 220,
                                cell: (v) => v.name,
                            },
                            {
                                id: 'kfa',
                                header: t('KFA'),
                                width: 100,
                                cell: (v) => v.kfa_code ?? '-',
                            },
                        ]}
                    />
                </FormControl>

                {!row.vaccine_id && (
                    <FormControl>
                        <Input
                            label={t('Nama vaksin manual')}
                            required
                            maxLength={150}
                            readOnly={!editable}
                            value={row.vaccine_name}
                            onChange={(e) =>
                                onUpdate({ vaccine_name: e.target.value })
                            }
                        />
                    </FormControl>
                )}

                <FormControl>
                    <DateTimePicker
                        label={
                            row.mode === 'historical'
                                ? t('Tanggal perkiraan pemberian')
                                : t('Waktu layanan')
                        }
                        required
                        readOnly={!editable}
                        portalContainer={portalContainer}
                        value={row.occurrence_at}
                        onValueChange={(value) =>
                            onUpdate({ occurrence_at: value })
                        }
                    />
                </FormControl>

                {row.mode === 'primary' && (
                    <>
                        <FormControl>
                            <div className="flex items-end gap-2">
                                <div className="min-w-0 flex-1">
                                    <InlineLookup
                                        label={t('Barang obat & KFA')}
                                        disabled={!editable}
                                        items={drugs}
                                        value={selectedDrug}
                                        displayValue={selectedDrug?.name ?? ''}
                                        onValueChange={onSelectDrug}
                                        getItemValue={(d) => d.id}
                                        getItemLabel={(d) => d.name}
                                        getSearchText={(d) =>
                                            `${d.code} ${d.name} ${d.kfa_code ?? ''}`
                                        }
                                        placeholder={t('Pilih obat vaksin…')}
                                        emptyMessage={t(
                                            'Obat vaksin tidak ditemukan.',
                                        )}
                                        showDetails={false}
                                        showFullList={false}
                                        portalContainer={portalContainer}
                                        columns={[
                                            {
                                                id: 'code',
                                                header: t('Kode'),
                                                width: 90,
                                                cell: (d) => d.code,
                                            },
                                            {
                                                id: 'name',
                                                header: t('Nama'),
                                                width: 210,
                                                cell: (d) => d.name,
                                            },
                                            {
                                                id: 'kfa',
                                                header: t('KFA'),
                                                width: 100,
                                                cell: (d) => d.kfa_code ?? '-',
                                            },
                                        ]}
                                    />
                                </div>
                                {editable && row.drug_id && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                            onUpdate({
                                                drug_id: null,
                                                batch_id: null,
                                            })
                                        }
                                    >
                                        {t('Lepas')}
                                    </Button>
                                )}
                            </div>
                        </FormControl>

                        {row.drug_id && availableBatches.length > 0 && (
                            <FormControl>
                                <InlineOptionLookup
                                    label={t('Batch stok persediaan')}
                                    editable={editable}
                                    portalContainer={portalContainer}
                                    popupClassName="w-96 max-w-[90vw]"
                                    items={[
                                        {
                                            value: EMPTY_VALUE,
                                            label: t(
                                                'Isi no. batch manual / program',
                                            ),
                                        },
                                        ...availableBatches.map((b) => ({
                                            value: b.id,
                                            code: b.batch_number,
                                            label: `${b.batch_number}${b.expiry_date ? ` (${b.expiry_date.slice(0, 10)})` : ''}${b.stock_quantity !== null ? ` · Stok ${b.stock_quantity}` : ''}`,
                                            detail: `${b.expiry_date ? b.expiry_date.slice(0, 10) : '-'}${b.stock_quantity !== null ? ` · Stok ${b.stock_quantity}` : ''}`,
                                        })),
                                    ]}
                                    value={row.batch_id ?? EMPTY_VALUE}
                                    onChange={(value) => {
                                        if (!value || value === EMPTY_VALUE) {
                                            onUpdate({ batch_id: null });
                                            return;
                                        }
                                        const picked = availableBatches.find(
                                            (b) => b.id === value,
                                        );
                                        onUpdate({
                                            batch_id: value,
                                            lot_number:
                                                picked?.batch_number ??
                                                row.lot_number,
                                            expiration_date:
                                                picked?.expiry_date?.slice(
                                                    0,
                                                    10,
                                                ) ?? row.expiration_date,
                                        });
                                    }}
                                    codeHeader={t('No. Batch')}
                                    labelHeader={t('Kedaluwarsa & Stok')}
                                    emptyMessage={t('Batch tidak ditemukan.')}
                                />
                            </FormControl>
                        )}

                        <FormControl>
                            <Input
                                label={t('No. Batch / Lot')}
                                maxLength={100}
                                readOnly={!editable || Boolean(row.batch_id)}
                                value={row.lot_number}
                                onChange={(e) =>
                                    onUpdate({ lot_number: e.target.value })
                                }
                            />
                        </FormControl>

                        <FormControl>
                            <DatePicker
                                label={t('Tanggal kedaluwarsa')}
                                readOnly={!editable || Boolean(row.batch_id)}
                                portalContainer={portalContainer}
                                value={row.expiration_date}
                                onValueChange={(value) =>
                                    onUpdate({ expiration_date: value })
                                }
                            />
                        </FormControl>

                        <FormControl>
                            <Input
                                label={t('Kode KFA')}
                                maxLength={20}
                                inputMode="numeric"
                                readOnly={!editable}
                                value={row.kfa_code}
                                onChange={(e) =>
                                    onUpdate({ kfa_code: e.target.value })
                                }
                            />
                        </FormControl>

                        <FormControl>
                            <Input
                                label={t('Dosis ke-')}
                                inputMode="numeric"
                                readOnly={!editable}
                                value={row.dose_number}
                                onChange={(e) =>
                                    onUpdate({ dose_number: e.target.value })
                                }
                            />
                        </FormControl>

                        <FormControl>
                            <div className="grid grid-cols-2 gap-2">
                                <Input
                                    label={t('Jumlah dosis')}
                                    inputMode="decimal"
                                    readOnly={!editable}
                                    value={row.dose_quantity}
                                    onChange={(e) =>
                                        onUpdate({
                                            dose_quantity: e.target.value,
                                        })
                                    }
                                />
                                <VaccineDoseUnitSelect
                                    label={t('Satuan (UCUM)')}
                                    value={row.dose_unit}
                                    editable={editable}
                                    portalContainer={portalContainer}
                                    onChange={(dose_unit) =>
                                        onUpdate({ dose_unit })
                                    }
                                />
                            </div>
                        </FormControl>

                        <FormControl>
                            <InlineOptionLookup
                                label={t('Rute')}
                                editable={editable}
                                portalContainer={portalContainer}
                                items={[
                                    {
                                        value: 'IM',
                                        code: 'IM',
                                        label: t('IM (Intramuskular)'),
                                    },
                                    {
                                        value: 'PO',
                                        code: 'PO',
                                        label: t('PO (Oral / Tetes)'),
                                    },
                                    {
                                        value: 'SC',
                                        code: 'SC',
                                        label: t('SC (Subkutan)'),
                                    },
                                    {
                                        value: 'ID',
                                        code: 'ID',
                                        label: t('ID (Intradermal)'),
                                    },
                                ]}
                                value={row.route_code || 'IM'}
                                onChange={(value) => {
                                    if (value) onUpdate({ route_code: value });
                                }}
                                emptyMessage={t('Tidak ditemukan.')}
                            />
                        </FormControl>

                        <FormControl>
                            <Input
                                label={t('Lokasi suntik')}
                                maxLength={80}
                                readOnly={!editable}
                                value={row.site}
                                onChange={(e) =>
                                    onUpdate({ site: e.target.value })
                                }
                            />
                        </FormControl>
                    </>
                )}

                {row.mode === 'not-done' && (
                    <FormControl>
                        <InlineOptionLookup
                            label={t('Alasan penundaan / penolakan')}
                            required
                            editable={editable}
                            portalContainer={portalContainer}
                            popupClassName="w-96 max-w-[90vw]"
                            items={[
                                {
                                    value: 'PATOBJ',
                                    code: 'PATOBJ',
                                    label: t('PATOBJ (Pasien / wali menolak)'),
                                },
                                {
                                    value: 'MEDPREC',
                                    code: 'MEDPREC',
                                    label: t('MEDPREC (Kontraindikasi medis)'),
                                },
                                {
                                    value: 'OSTOCK',
                                    code: 'OSTOCK',
                                    label: t('OSTOCK (Stok vaksin kosong)'),
                                },
                                {
                                    value: 'IMMUNE',
                                    code: 'IMMUNE',
                                    label: t('IMMUNE (Sudah kebal)'),
                                },
                                {
                                    value: 'IS000001',
                                    code: 'IS000001',
                                    label: t('IS000001 (Vaksinasi ditunda)'),
                                },
                                {
                                    value: 'IS000002',
                                    code: 'IS000002',
                                    label: t('IS000002 (Tidak diberikan)'),
                                },
                            ]}
                            value={row.status_reason || 'MEDPREC'}
                            onChange={(value) => {
                                if (value) onUpdate({ status_reason: value });
                            }}
                            emptyMessage={t('Alasan tidak ditemukan.')}
                        />
                    </FormControl>
                )}

                {row.mode === 'historical' && (
                    <>
                        <FormControl>
                            <InlineOptionLookup
                                label={t('Sumber bukti riwayat')}
                                editable={editable}
                                portalContainer={portalContainer}
                                items={[
                                    {
                                        value: 'recall',
                                        label: t('Ingatan pasien / orang tua'),
                                    },
                                    {
                                        value: 'record',
                                        label: t('Buku KIA / Catatan tertulis'),
                                    },
                                    {
                                        value: 'provider',
                                        label: t('Laporan kader / Faskes lain'),
                                    },
                                ]}
                                value={row.report_origin ?? 'recall'}
                                onChange={(value) => {
                                    if (
                                        value === 'recall' ||
                                        value === 'record' ||
                                        value === 'provider'
                                    )
                                        onUpdate({ report_origin: value });
                                }}
                                emptyMessage={t('Tidak ditemukan.')}
                            />
                        </FormControl>
                        <FormControl>
                            <Input
                                label={t('Dosis ke-')}
                                inputMode="numeric"
                                readOnly={!editable}
                                value={row.dose_number}
                                onChange={(e) =>
                                    onUpdate({ dose_number: e.target.value })
                                }
                            />
                        </FormControl>
                    </>
                )}

                {row.mode !== 'historical' && (
                    <FormControl>
                        <InlineLookup
                            label={t('Pelaksana / Pencatat (Nakes)')}
                            required
                            disabled={!editable}
                            items={practitioners}
                            value={selectedPerformer}
                            displayValue={selectedPerformer?.name ?? ''}
                            onValueChange={(p) =>
                                onUpdate({ performer_id: p.id })
                            }
                            getItemValue={(p) => p.id}
                            getItemLabel={(p) => p.name}
                            getSearchText={(p) =>
                                `${p.name} ${p.profession_name}`
                            }
                            placeholder={t('Pilih nakes…')}
                            emptyMessage={t('Nakes tidak ditemukan.')}
                            showDetails={false}
                            showFullList={false}
                            portalContainer={portalContainer}
                            columns={[
                                {
                                    id: 'name',
                                    header: t('Nama'),
                                    width: 220,
                                    cell: (p) => p.name,
                                },
                                {
                                    id: 'profession',
                                    header: t('Profesi'),
                                    width: 140,
                                    cell: (p) => p.profession_name,
                                },
                            ]}
                        />
                    </FormControl>
                )}

                <FormControl>
                    <InlineOptionLookup
                        label={t('Program imunisasi (SATUSEHAT)')}
                        editable={editable}
                        portalContainer={portalContainer}
                        items={[
                            { value: EMPTY_VALUE, label: t('Tidak diisi') },
                            { value: 'IM-Dasar', label: t('IM-Dasar (Dasar)') },
                            { value: 'IM-Baduta', label: t('IM-Baduta') },
                            { value: 'IM-SD', label: t('IM-SD (BIAS)') },
                            { value: 'IM-WUS', label: t('IM-WUS') },
                            { value: 'IM-Tambahan', label: t('IM-Tambahan') },
                            { value: 'IM-Khusus', label: t('IM-Khusus') },
                            { value: 'IM-Pilihan', label: t('IM-Pilihan') },
                        ]}
                        value={row.program_reason || EMPTY_VALUE}
                        onChange={(value) =>
                            onUpdate({
                                program_reason:
                                    !value || value === EMPTY_VALUE
                                        ? ''
                                        : value,
                            })
                        }
                        emptyMessage={t('Tidak ditemukan.')}
                    />
                </FormControl>

                <FormControl>
                    <Textarea
                        label={t('Catatan imunisasi')}
                        maxLength={2000}
                        readOnly={!editable}
                        value={row.notes}
                        onChange={(e) => onUpdate({ notes: e.target.value })}
                    />
                </FormControl>
            </FormGrid>

            {row.mode === 'primary' && (
                <div className="space-y-2 rounded-md border bg-muted/20 p-2.5">
                    <Field orientation="horizontal" className="w-auto">
                        <Switch
                            id={`aefi-${row.key}`}
                            checked={row.has_aefi}
                            disabled={!editable}
                            onCheckedChange={(checked) =>
                                onUpdate({
                                    has_aefi: checked,
                                    aefi_at:
                                        checked && !row.aefi_at
                                            ? nowLocalDateTime()
                                            : row.aefi_at,
                                })
                            }
                        />
                        <FieldLabel htmlFor={`aefi-${row.key}`}>
                            {t('Ada Kejadian Ikutan Pasca Imunisasi (KIPI)')}
                        </FieldLabel>
                    </Field>
                    {row.has_aefi && (
                        <FormGrid>
                            <FormControl>
                                <DateTimePicker
                                    label={t('Waktu timbul KIPI')}
                                    readOnly={!editable}
                                    portalContainer={portalContainer}
                                    value={row.aefi_at}
                                    onValueChange={(value) =>
                                        onUpdate({ aefi_at: value })
                                    }
                                />
                            </FormControl>
                            <FormControl>
                                <Input
                                    label={t('Gejala KIPI')}
                                    required
                                    maxLength={2000}
                                    readOnly={!editable}
                                    value={row.aefi_symptoms}
                                    onChange={(e) =>
                                        onUpdate({
                                            aefi_symptoms: e.target.value,
                                        })
                                    }
                                />
                            </FormControl>
                        </FormGrid>
                    )}
                </div>
            )}
        </div>
    );
}
