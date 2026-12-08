import type { Database } from '@core/platform/database/index.ts';
import { lookupId } from '@core/platform/http/index.ts';
import {
    procedureLabParameterInputSchema,
    procedureLabParameterRowSchema,
    type LabResultType,
    type ProcedureLabParameterRow,
} from './procedure-lab.schema.ts';

export type CheckedLabParameter = {
    id: string;
    parentId: string | null;
    code: string;
    name: string;
    sortOrder: number;
    level: number;
    unit: string | null;
    ucumCode: string | null;
    referenceValue: string | null;
    referenceLow: string | null;
    referenceHigh: string | null;
    resultType: LabResultType;
    loincCode: string | null;
    isActive: boolean;
};

function parseNullableNumber(
    raw: string | number | null | undefined,
): string | null | undefined {
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim().replace(',', '.');
    if (text === '') return null;
    if (!/^-?\d+(\.\d{1,4})?$/.test(text)) return undefined;
    return text;
}

export class ProcedureLabParameters {
    constructor(
        private readonly db: Database,
        private readonly tenantId: string,
    ) {}

    async list(procedureId: string): Promise<ProcedureLabParameterRow[]> {
        return await this.db.rows(
            procedureLabParameterRowSchema,
            `select id, parent_id, kode as code, nama as name, urutan as sort_order, level,
                    satuan as unit, kode_ucum as ucum_code, nilai_rujukan as reference_value,
                    case when rujukan_bawah is null then null else trim_scale(rujukan_bawah)::text end as reference_low,
                    case when rujukan_atas is null then null else trim_scale(rujukan_atas)::text end as reference_high,
                    tipe_hasil as result_type, kode_loinc as loinc_code, aktif as is_active
             from sim_m_tindakan_lab_parameter
             where tenant_id = $1 and tindakan_id = $2 and deleted_at is null
             order by urutan, kode, id`,
            [this.tenantId, procedureId],
        );
    }

    checked(
        raw: unknown[],
        saved: ProcedureLabParameterRow[],
        errors: Record<string, string>,
    ): CheckedLabParameter[] {
        const savedIds = new Set(saved.map((row) => row.id));
        const parsedRows: Array<{
            index: number;
            key: string;
            parentKey: string | null;
            id: string;
            code: string;
            name: string;
            sortOrder: number;
            unit: string | null;
            ucumCode: string | null;
            referenceValue: string | null;
            referenceLow: string | null;
            referenceHigh: string | null;
            resultType: LabResultType;
            loincCode: string | null;
            isActive: boolean;
        }> = [];
        const seenCodes = new Set<string>();
        const keyToId = new Map<string, string>();

        for (let index = 0; index < raw.length; index++) {
            const parsed = procedureLabParameterInputSchema.safeParse(
                raw[index],
            );
            if (!parsed.success) {
                errors[`lab_parameters.${index}`] =
                    'Format parameter lab tidak valid.';
                continue;
            }
            const item = parsed.data;
            const code = item.code.trim();
            const name = item.name.trim();
            if (!code)
                errors[`lab_parameters.${index}.code`] = 'Isi kode parameter.';
            else if (code.length > 30)
                errors[`lab_parameters.${index}.code`] =
                    'Paling panjang 30 karakter.';
            else if (seenCodes.has(code.toLowerCase()))
                errors[`lab_parameters.${index}.code`] =
                    'Kode parameter tidak boleh ganda dalam satu jasa.';
            else seenCodes.add(code.toLowerCase());

            if (!name)
                errors[`lab_parameters.${index}.name`] = 'Isi nama parameter.';
            else if (name.length > 200)
                errors[`lab_parameters.${index}.name`] =
                    'Paling panjang 200 karakter.';

            const referenceLow = parseNullableNumber(item.reference_low);
            if (referenceLow === undefined)
                errors[`lab_parameters.${index}.reference_low`] =
                    'Isi angka valid untuk batas bawah.';
            const referenceHigh = parseNullableNumber(item.reference_high);
            if (referenceHigh === undefined)
                errors[`lab_parameters.${index}.reference_high`] =
                    'Isi angka valid untuk batas atas.';

            const existingId =
                item.id && lookupId(item.id) && savedIds.has(item.id)
                    ? item.id
                    : null;
            const id = existingId ?? Bun.randomUUIDv7();
            const key =
                item.client_id?.trim() || item.id?.trim() || `row-${index}`;
            const parentKey =
                item.parent_client_id?.trim() || item.parent_id?.trim() || null;
            keyToId.set(key, id);
            if (existingId) keyToId.set(existingId, existingId);

            parsedRows.push({
                index,
                key,
                parentKey,
                id,
                code,
                name,
                sortOrder: item.sort_order ?? index + 1,
                unit: item.unit?.trim() || null,
                ucumCode: item.ucum_code?.trim() || null,
                referenceValue: item.reference_value?.trim() || null,
                referenceLow: referenceLow ?? null,
                referenceHigh: referenceHigh ?? null,
                resultType: item.result_type ?? 'teks',
                loincCode: item.loinc_code?.trim() || null,
                isActive: item.is_active ?? true,
            });
        }

        const byId = new Map(parsedRows.map((row) => [row.id, row]));
        const resolvedParents = new Map<string, string | null>();
        for (const row of parsedRows) {
            if (!row.parentKey) {
                resolvedParents.set(row.id, null);
                continue;
            }
            const parentId = keyToId.get(row.parentKey);
            if (!parentId || parentId === row.id) {
                errors[`lab_parameters.${row.index}.parent_id`] =
                    'Induk parameter tidak valid.';
                resolvedParents.set(row.id, null);
            } else {
                resolvedParents.set(row.id, parentId);
            }
        }

        const levelOf = (id: string, stack = new Set<string>()): number => {
            if (stack.has(id)) return 99;
            const parentId = resolvedParents.get(id) ?? null;
            if (!parentId || !byId.has(parentId)) return 1;
            stack.add(id);
            return 1 + levelOf(parentId, stack);
        };

        const result: CheckedLabParameter[] = [];
        for (const row of parsedRows) {
            const level = levelOf(row.id);
            if (level > 3) {
                errors[`lab_parameters.${row.index}.parent_id`] =
                    'Hirarki parameter lab maksimal 3 level.';
                continue;
            }
            result.push({
                id: row.id,
                parentId: resolvedParents.get(row.id) ?? null,
                code: row.code,
                name: row.name,
                sortOrder: row.sortOrder,
                level,
                unit: row.unit,
                ucumCode: row.ucumCode,
                referenceValue: row.referenceValue,
                referenceLow: row.referenceLow,
                referenceHigh: row.referenceHigh,
                resultType: row.resultType,
                loincCode: row.loincCode,
                isActive: row.isActive,
            });
        }
        return result;
    }

    async write(
        procedureId: string,
        rows: CheckedLabParameter[],
        saved: ProcedureLabParameterRow[],
        stamp: string,
    ): Promise<void> {
        const keepIds = rows.map((row) => row.id);
        const savedIds = new Set(saved.map((row) => row.id));

        if (keepIds.length === 0) {
            await this.removeAll(procedureId, stamp);
            return;
        }

        await this.db.execute(
            `update sim_m_tindakan_lab_parameter
             set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and tindakan_id = $3 and deleted_at is null
               and not (id = any($4::uuid[]))`,
            [stamp, this.tenantId, procedureId, `{${keepIds.join(',')}}`],
        );

        const ordered = [...rows].sort(
            (a, b) => a.level - b.level || a.sortOrder - b.sortOrder,
        );
        for (const row of ordered) {
            if (savedIds.has(row.id)) {
                await this.db.execute(
                    `update sim_m_tindakan_lab_parameter
                     set parent_id = $1, kode = $2, nama = $3, urutan = $4, level = $5,
                         satuan = $6, kode_ucum = $7, nilai_rujukan = $8, rujukan_bawah = $9,
                         rujukan_atas = $10, tipe_hasil = $11, kode_loinc = $12, aktif = $13,
                         updated_at = $14
                     where tenant_id = $15 and id = $16 and deleted_at is null`,
                    [
                        row.parentId,
                        row.code,
                        row.name,
                        row.sortOrder,
                        row.level,
                        row.unit,
                        row.ucumCode,
                        row.referenceValue,
                        row.referenceLow,
                        row.referenceHigh,
                        row.resultType,
                        row.loincCode,
                        row.isActive,
                        stamp,
                        this.tenantId,
                        row.id,
                    ],
                );
            } else {
                await this.db.insert('sim_m_tindakan_lab_parameter', {
                    id: row.id,
                    tenant_id: this.tenantId,
                    tindakan_id: procedureId,
                    parent_id: row.parentId,
                    kode: row.code,
                    nama: row.name,
                    urutan: row.sortOrder,
                    level: row.level,
                    satuan: row.unit,
                    kode_ucum: row.ucumCode,
                    nilai_rujukan: row.referenceValue,
                    rujukan_bawah: row.referenceLow,
                    rujukan_atas: row.referenceHigh,
                    tipe_hasil: row.resultType,
                    kode_loinc: row.loincCode,
                    aktif: row.isActive,
                    created_at: stamp,
                    updated_at: stamp,
                });
            }
        }
    }

    async removeAll(procedureId: string, stamp: string): Promise<void> {
        await this.db.execute(
            `update sim_m_tindakan_lab_parameter
             set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and tindakan_id = $3 and deleted_at is null`,
            [stamp, this.tenantId, procedureId],
        );
    }
}
