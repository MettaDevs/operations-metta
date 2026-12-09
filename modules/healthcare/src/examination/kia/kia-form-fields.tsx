import { Button } from '@operations-metta/ui/button';
import { Checkbox } from '@operations-metta/ui/checkbox';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import {
    DataTableText,
    type DataTableColumn,
} from '@operations-metta/ui/data-table';
import { DatePicker } from '@operations-metta/ui/date-picker';
import { DateTimePicker } from '@operations-metta/ui/date-time-picker';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { InlineLookup } from '@operations-metta/ui/inline-lookup';
import { Input } from '@operations-metta/ui/input';
import { Switch } from '@operations-metta/ui/switch';
import { Textarea } from '@operations-metta/ui/textarea';
import type { ReactNode, RefObject } from 'react';
import {
    InlineOptionLookup,
    type InlineOption,
} from '../../clinical/vaccine/inline-option-lookup.tsx';
import { opt, withCurrentOption } from './kia-helpers.ts';
import type { KiaPractitionerChoice } from './kia.schema.ts';

type Rec = Record<string, unknown>;
type StrKey<D> = {
    [K in keyof D]-?: string extends D[K]
        ? D[K] extends string
            ? K
            : never
        : never;
}[keyof D] &
    string;
type NullStrKey<D> = {
    [K in keyof D]-?: string | null extends D[K]
        ? D[K] extends string | null
            ? K
            : never
        : never;
}[keyof D] &
    string;
type BoolKey<D> = {
    [K in keyof D]-?: boolean extends D[K]
        ? D[K] extends boolean
            ? K
            : never
        : never;
}[keyof D] &
    string;

export type KiaFieldSpec<D extends Rec> =
    | {
          kind: 'text' | 'textarea';
          name: StrKey<D>;
          label: string;
          rows?: number;
          hint?: string;
      }
    | {
          kind: 'number' | 'date' | 'datetime';
          name: StrKey<D>;
          label: string;
          min?: number;
          max?: number;
          step?: string;
          hint?: string;
          valueOverride?: string;
          onValueChange?: (p: D, n: string) => D;
      }
    | {
          kind: 'option';
          name: StrKey<D>;
          label: string;
          items: readonly InlineOption[];
          includeCurrent?: boolean;
          required?: boolean;
          hint?: string;
      }
    | {
          kind: 'practitioner';
          name: NullStrKey<D>;
          label: string;
          hint?: string;
      }
    | {
          kind: 'readonly';
          name: string;
          label: string;
          value: string;
          hint?: string;
      }
    | {
          kind: 'custom';
          name: string;
          render: () => ReactNode;
          hint?: string;
      };

export type KiaSwitchSpec<D extends Rec> = {
    id: string;
    name: BoolKey<D>;
    label: string;
};

export type KiaGridCtx<D extends Rec> = {
    draft: D;
    setDraft: (updater: (prev: D) => D) => void;
    editable: boolean;
    errors: Record<string, string[]>;
    portalContainer: RefObject<HTMLDivElement | null>;
    practitioners?: readonly KiaPractitionerChoice[];
};

export function kiaF<D extends Rec>() {
    return {
        text: (name: StrKey<D>, label: string): KiaFieldSpec<D> => ({
            kind: 'text',
            name,
            label,
        }),
        area: (name: StrKey<D>, label: string): KiaFieldSpec<D> => ({
            kind: 'textarea',
            name,
            label,
        }),
        nakes: (name: NullStrKey<D>, label: string): KiaFieldSpec<D> => ({
            kind: 'practitioner',
            name,
            label,
        }),
        ro: (name: string, label: string, value: string): KiaFieldSpec<D> => ({
            kind: 'readonly',
            name,
            label,
            value,
        }),
        custom: (name: string, render: () => ReactNode): KiaFieldSpec<D> => ({
            kind: 'custom',
            name,
            render,
        }),
        num: (
            name: StrKey<D>,
            label: string,
            extra?: {
                step?: string;
                min?: number;
                max?: number;
                onValueChange?: (p: D, n: string) => D;
            },
        ): KiaFieldSpec<D> => ({ kind: 'number', name, label, ...extra }),
        date: (
            name: StrKey<D>,
            label: string,
            extra?: {
                hint?: string;
                valueOverride?: string;
                onValueChange?: (p: D, n: string) => D;
            },
        ): KiaFieldSpec<D> => ({ kind: 'date', name, label, ...extra }),
        dt: (
            name: StrKey<D>,
            label: string,
            onValueChange?: (p: D, n: string) => D,
        ): KiaFieldSpec<D> => ({
            kind: 'datetime',
            name,
            label,
            onValueChange,
        }),
        opt: (
            name: StrKey<D>,
            label: string,
            items: readonly InlineOption[],
            includeCurrent?: boolean,
        ): KiaFieldSpec<D> => ({
            kind: 'option',
            name,
            label,
            items,
            includeCurrent,
        }),
    };
}

export const dtCol = <T,>(
    id: string,
    header: string,
    width: number,
    cell: (r: T) => ReactNode,
): DataTableColumn<T> => ({ id, header, width, cell });

export const txtCol = <T,>(
    id: string,
    header: string,
    width: number,
    pick: (r: T) => string | number | null | undefined,
): DataTableColumn<T> => ({
    id,
    header,
    width,
    cell: (r) => {
        const v = pick(r);
        return (
            <DataTableText>
                {v !== null && v !== undefined && v !== '' ? String(v) : '—'}
            </DataTableText>
        );
    },
});

export function KiaSections({
    defaultOpen,
    items,
}: {
    defaultOpen: string[];
    items: readonly {
        id: string;
        title: string;
        summary?: string;
        body: ReactNode;
    }[];
}): ReactNode {
    return (
        <CollapsibleSectionGroup defaultValue={defaultOpen}>
            {items.map((s) => (
                <CollapsibleSection
                    key={s.id}
                    value={s.id}
                    title={s.title}
                    summary={s.summary}
                >
                    {s.body}
                </CollapsibleSection>
            ))}
        </CollapsibleSectionGroup>
    );
}

export function PractitionerLookup({
    label,
    practitioners,
    value,
    onChange,
    editable,
    portalContainer,
}: {
    label: string;
    practitioners: readonly KiaPractitionerChoice[];
    value: string | null;
    onChange: (next: string | null) => void;
    editable: boolean;
    portalContainer: RefObject<HTMLDivElement | null>;
}): ReactNode {
    const t = useT();
    const selected = practitioners.find((p) => p.id === value) ?? null;
    return (
        <InlineLookup
            label={label}
            disabled={!editable}
            items={[...practitioners]}
            value={selected}
            displayValue={selected ? selected.name : ''}
            onValueChange={(item) => onChange(item.id)}
            getItemValue={(item) => item.id}
            getItemLabel={(item) => item.name}
            getSearchText={(item) => `${item.name} ${item.profession_name}`}
            placeholder={t('Pilih nakes…')}
            emptyMessage={t('Nakes tidak ditemukan.')}
            showDetails={false}
            showFullList={false}
            portalContainer={portalContainer}
            popupClassName="w-80 max-w-[90vw]"
            columns={[
                txtCol<KiaPractitionerChoice>(
                    'name',
                    t('Nama Nakes'),
                    180,
                    (i) => i.name,
                ),
                txtCol<KiaPractitionerChoice>(
                    'profession',
                    t('Profesi'),
                    120,
                    (i) => i.profession_name,
                ),
            ]}
        />
    );
}

export function ChipToggleGroup({
    label,
    options,
    selected,
    editable,
    onToggle,
}: {
    label: string;
    options: readonly InlineOption[];
    selected: readonly string[];
    editable: boolean;
    onToggle: (value: string) => void;
}): ReactNode {
    const merged = [
        ...options,
        ...selected
            .filter((i) => !options.some((o) => o.value === i))
            .map((i) => opt(i, i)),
    ];
    return (
        <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <div className="flex flex-wrap gap-1.5">
                {merged.map((o) => (
                    <Button
                        key={o.value}
                        type="button"
                        size="xs"
                        variant={
                            selected.includes(o.value) ? 'default' : 'outline'
                        }
                        aria-pressed={selected.includes(o.value)}
                        disabled={!editable}
                        onClick={() => onToggle(o.value)}
                    >
                        {o.label}
                    </Button>
                ))}
            </div>
        </div>
    );
}

export function FactorChecklist<F extends { id: string; label: string }>({
    prefix,
    factors,
    selected,
    editable,
    onToggle,
    renderRight,
}: {
    prefix: string;
    factors: readonly F[];
    selected: readonly string[];
    editable: boolean;
    onToggle: (id: string) => void;
    renderRight?: (factor: F) => ReactNode;
}): ReactNode {
    return factors.map((factor) => {
        const checkId = `${prefix}-${factor.id}`;
        return (
            <label
                key={factor.id}
                htmlFor={checkId}
                className="flex cursor-pointer items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-xs hover:bg-muted/40"
            >
                <span className="flex items-start gap-2">
                    <Checkbox
                        id={checkId}
                        checked={selected.includes(factor.id)}
                        disabled={!editable}
                        onCheckedChange={() => onToggle(factor.id)}
                    />
                    <span>{factor.label}</span>
                </span>
                {renderRight?.(factor)}
            </label>
        );
    });
}

export function KiaSwitchRow<D extends Rec>({
    switches,
    ctx,
}: {
    switches: readonly KiaSwitchSpec<D>[];
    ctx: KiaGridCtx<D>;
}): ReactNode {
    return (
        <div className="flex flex-wrap items-center gap-6">
            {switches.map((item) => (
                <Field
                    key={item.id}
                    orientation="horizontal"
                    className="w-auto"
                >
                    <Switch
                        id={item.id}
                        checked={ctx.draft[item.name] === true}
                        disabled={!ctx.editable}
                        onCheckedChange={(next) =>
                            ctx.setDraft((prev) =>
                                Object.assign(
                                    { ...prev },
                                    { [item.name]: next },
                                ),
                            )
                        }
                    />
                    <FieldLabel htmlFor={item.id}>{item.label}</FieldLabel>
                </Field>
            ))}
        </div>
    );
}

export function KiaFieldGrid<D extends Rec>({
    fields,
    ctx,
    columns,
}: {
    fields: readonly KiaFieldSpec<D>[];
    ctx: KiaGridCtx<D>;
    columns?: 1 | 2;
}): ReactNode {
    const {
        draft,
        setDraft,
        editable,
        errors,
        portalContainer,
        practitioners,
    } = ctx;
    const patch = (k: keyof D & string, v: string | null) =>
        setDraft((prev) => Object.assign({ ...prev }, { [k]: v }));
    const strVal = (name: StrKey<D>): string =>
        typeof draft[name] === 'string' ? draft[name] : '';
    const update = (
        name: StrKey<D>,
        next: string,
        custom?: (p: D, n: string) => D,
    ) => (custom ? setDraft((p) => custom(p, next)) : patch(name, next));

    const renderCtrl = (f: KiaFieldSpec<D>): ReactNode => {
        if (f.kind === 'custom') return f.render();
        if (f.kind === 'practitioner') {
            const raw = draft[f.name];
            return (
                <PractitionerLookup
                    label={f.label}
                    practitioners={practitioners ?? []}
                    value={typeof raw === 'string' ? raw : null}
                    onChange={(n) => patch(f.name, n)}
                    editable={editable}
                    portalContainer={portalContainer}
                />
            );
        }
        if (f.kind === 'option') {
            const cur = strVal(f.name);
            return (
                <InlineOptionLookup
                    label={f.label}
                    required={f.required}
                    editable={editable}
                    items={
                        f.includeCurrent
                            ? withCurrentOption(f.items, cur)
                            : f.items
                    }
                    value={cur}
                    onChange={(n) => patch(f.name, n)}
                    portalContainer={portalContainer}
                />
            );
        }
        if (f.kind === 'date' || f.kind === 'datetime') {
            const Picker = f.kind === 'date' ? DatePicker : DateTimePicker;
            return (
                <Picker
                    label={f.label}
                    readOnly={!editable}
                    value={f.valueOverride ?? strVal(f.name)}
                    onValueChange={(n) => update(f.name, n, f.onValueChange)}
                    portalContainer={portalContainer}
                />
            );
        }
        if (f.kind === 'textarea') {
            return (
                <Textarea
                    label={f.label}
                    rows={f.rows ?? 2}
                    readOnly={!editable}
                    value={strVal(f.name)}
                    onChange={(e) => patch(f.name, e.target.value)}
                />
            );
        }
        const isNum = f.kind === 'number';
        const isRo = f.kind === 'readonly';
        return (
            <Input
                label={f.label}
                type={isNum ? 'number' : undefined}
                min={isNum ? f.min : undefined}
                max={isNum ? f.max : undefined}
                step={isNum ? f.step : undefined}
                readOnly={!editable || isRo}
                value={isRo ? f.value : strVal(f.name)}
                onChange={
                    isRo
                        ? undefined
                        : (e) =>
                              update(
                                  f.name,
                                  e.target.value,
                                  isNum ? f.onValueChange : undefined,
                              )
                }
            />
        );
    };

    return (
        <FormGrid columns={columns}>
            {fields.map((f) => (
                <FormControl
                    key={f.name}
                    error={
                        f.kind === 'readonly' || f.kind === 'custom'
                            ? undefined
                            : errors[f.name]?.join(' ')
                    }
                    hint={f.hint}
                >
                    {renderCtrl(f)}
                </FormControl>
            ))}
        </FormGrid>
    );
}
