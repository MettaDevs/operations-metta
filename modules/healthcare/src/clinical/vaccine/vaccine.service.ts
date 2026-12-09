import { z } from 'zod';
import { activeLegalEntity } from '@core/foundation/inventory/index.ts';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    nowSql,
    sqlErrorCode,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    coded,
    expectedVersion,
    incrementalList,
    lookupId,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import { normalizeVaccineDoseUnit } from './vaccine-dose-unit.ts';
import {
    vaccineAgeGroups,
    vaccineCategoryRowSchema,
    vaccineInputSchema,
    vaccineProgramReasons,
    vaccineRoutesList,
    vaccineRowSchema,
    type VaccineRow,
} from './vaccine.schema.ts';

const rowSql = `select * from (
                    select v.id, v.kategori_id as category_id, k.kode as category_code, k.nama as category_name,
                           v.kode as code, v.nama as name, v.kelompok_usia as age_group,
                           v.kode_cvx_group as cvx_group_code, v.kode_cvx as cvx_code,
                           v.alasan_program as program_reason, v.nomor_dosis_bawaan as default_dose_number,
                           v.rute_kode as route_code, v.dosis_bawaan::float8 as default_dose_quantity,
                           v.satuan_dosis as dose_unit, v.urutan as sort_order, v.aktif as is_active,
                           vo.barang_id as drug_id, b.kode as drug_code, b.nama as drug_name,
                           b.kode_kfa as kfa_code, v.version
                    from sim_m_vaksin v
                    join sim_m_kategori_vaksin k on k.tenant_id = v.tenant_id and k.id = v.kategori_id
                    left join sim_m_vaksin_obat vo on vo.tenant_id = v.tenant_id and vo.legal_entity_id = $2::uuid
                         and vo.vaksin_id = v.id and vo.deleted_at is null
                    left join gd_m_barang b on b.tenant_id = vo.tenant_id and b.legal_entity_id = vo.legal_entity_id
                         and b.id = vo.barang_id and b.deleted_at is null
                    where v.tenant_id = $1 and v.deleted_at is null) vaccines
                where true`;

function codeTaken(error: unknown): void {
    if (
        sqlErrorCode(error) === '23505' &&
        error instanceof Error &&
        error.message.includes('sim_m_vaksin_kode_unique')
    )
        validation({ code: 'Kode vaksin ini sudah dipakai.' });
}

function isOneOf<T extends string>(
    list: readonly T[],
    value: string,
): value is T {
    return list.some((item) => item === value);
}

function normalizeVaccineRow(row: VaccineRow): VaccineRow {
    return {
        ...row,
        dose_unit: normalizeVaccineDoseUnit(row.dose_unit) ?? 'mL',
    };
}

export class Vaccines {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    async categories(parameters: URLSearchParams) {
        this.workspace.guard('vaccine', 'read');
        const bindings: Bind[] = [this.workspace.tenantId];
        const status = parameters.get('status');
        const filter =
            status === 'active' || status === 'inactive'
                ? ` and aktif = $${bindings.push(status === 'active')}`
                : '';
        const data = await this.db.rows(
            vaccineCategoryRowSchema,
            `select id, kode as code, nama as name, urutan as sort_order, aktif as is_active, version
             from sim_m_kategori_vaksin
             where tenant_id = $1 and deleted_at is null${filter}
             order by urutan, kode`,
            bindings,
        );
        return { data };
    }

    async metadata() {
        this.workspace.guard('vaccine', 'read');
        const [categories, drugs] = await Promise.all([
            this.db.rows(
                vaccineCategoryRowSchema,
                `select id, kode as code, nama as name, urutan as sort_order, aktif as is_active, version
                 from sim_m_kategori_vaksin
                 where tenant_id = $1 and deleted_at is null and aktif = true
                 order by urutan, kode`,
                [this.workspace.tenantId],
            ),
            this.db.rows(
                z.object({
                    id: z.string(),
                    code: z.string(),
                    name: z.string(),
                    kfa_code: z.string().nullable(),
                }),
                `select id, kode as code, nama as name, kode_kfa as kfa_code
                 from gd_m_barang
                 where tenant_id = $1 and legal_entity_id = $2 and deleted_at is null and blocked = false
                 order by nama, kode`,
                [this.workspace.tenantId, this.workspace.legalEntityId],
            ),
        ]);
        return {
            permissions: {
                create: this.workspace.permissions.has(
                    'healthcare.vaccine.create',
                ),
                update: this.workspace.permissions.has(
                    'healthcare.vaccine.update',
                ),
                delete: this.workspace.permissions.has(
                    'healthcare.vaccine.delete',
                ),
            },
            categories,
            drugs,
        };
    }

    async list(parameters: URLSearchParams) {
        this.workspace.guard('vaccine', 'read');
        const bindings: Bind[] = [
            this.workspace.tenantId,
            this.workspace.legalEntityId,
        ];
        const filters: string[] = [];
        const category = parameters.get('category_id');
        if (category !== null) {
            const categoryId = lookupId(category);
            if (categoryId)
                filters.push(`category_id = $${bindings.push(categoryId)}`);
            else filters.push('false');
        }
        const ageGroup = parameters.get('age_group');
        if (ageGroup !== null) {
            if (isOneOf(vaccineAgeGroups, ageGroup))
                filters.push(`age_group = $${bindings.push(ageGroup)}`);
            else filters.push('false');
        }
        const status = parameters.get('status');
        if (status === 'active' || status === 'inactive')
            filters.push(`is_active = $${bindings.push(status === 'active')}`);
        const batch = await incrementalList(this.db, {
            query: `${rowSql}${filters.map((filter) => ` and ${filter}`).join('')}`,
            bindings,
            parameters,
            columns: {
                sort_order: 'sort_order',
                code: 'code',
                name: 'name',
                category_name: 'category_name',
            },
            searchColumns: ['code', 'name', 'category_name', 'cvx_code'],
            numericColumns: ['sort_order'],
            defaultSort: 'sort_order',
            defaultDirection: 'asc',
        });
        return {
            data: batch.data.map((row) =>
                normalizeVaccineRow(vaccineRowSchema.parse(row)),
            ),
            next_cursor: batch.next_cursor,
        };
    }

    private async row(id: string) {
        const found = lookupId(id)
            ? await this.db.one(
                  vaccineRowSchema,
                  `${rowSql} and vaccines.id = $3`,
                  [this.workspace.tenantId, this.workspace.legalEntityId, id],
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return normalizeVaccineRow(found);
    }

    async show(id: string) {
        this.workspace.guard('vaccine', 'read');
        return { data: await this.row(id) };
    }

    private async checked(
        body: unknown,
        saved: { category_id: string; drug_id: string | null } | null,
    ) {
        const parsed = vaccineInputSchema.safeParse(body);
        const errors: Record<string, string> = {};
        const data = parsed.success ? parsed.data : null;
        const categoryId = data?.category_id.trim() ?? '';
        const code = data?.code.trim().toUpperCase() ?? '';
        const name = data?.name.trim() ?? '';
        const ageGroup = data?.age_group ?? 'semua';
        const cvxGroupCode = data?.cvx_group_code?.trim() || null;
        const cvxCode = data?.cvx_code?.trim() || null;
        const programReason = data?.program_reason ?? null;
        const defaultDoseNumber = data?.default_dose_number ?? 1;
        const routeCode = data?.route_code ?? 'IM';
        const defaultDoseQuantity = data?.default_dose_quantity ?? 0.5;
        const rawDoseUnit = data?.dose_unit?.trim() || 'mL';
        const doseUnit = normalizeVaccineDoseUnit(rawDoseUnit);
        const sortOrder = data?.sort_order ?? 0;

        if (!categoryId) errors.category_id = 'Pilih kategori vaksin.';
        else {
            const validCategory = lookupId(categoryId)
                ? await this.db.one(
                      z.object({ id: z.string() }),
                      `select id from sim_m_kategori_vaksin
                       where tenant_id = $1 and id = $2 and deleted_at is null and (aktif or id = $3)`,
                      [
                          this.workspace.tenantId,
                          categoryId,
                          saved?.category_id ?? null,
                      ],
                  )
                : undefined;
            if (!validCategory) errors.category_id = 'Pilih dari daftar.';
        }

        if (!code) errors.code = 'Isi kode vaksin.';
        else if (code.length > 60) errors.code = 'Paling panjang 60 karakter.';

        if (!name) errors.name = 'Isi nama vaksin.';
        else if (name.length > 150)
            errors.name = 'Paling panjang 150 karakter.';

        if (!isOneOf(vaccineAgeGroups, ageGroup))
            errors.age_group = 'Pilih kelompok usia dari daftar.';

        if (cvxGroupCode !== null && cvxGroupCode.length > 20)
            errors.cvx_group_code = 'Paling panjang 20 karakter.';

        if (cvxCode !== null && cvxCode.length > 20)
            errors.cvx_code = 'Paling panjang 20 karakter.';

        if (
            programReason !== null &&
            !isOneOf(vaccineProgramReasons, programReason)
        )
            errors.program_reason = 'Pilih alasan program dari daftar.';

        if (
            !Number.isInteger(defaultDoseNumber) ||
            defaultDoseNumber < 1 ||
            defaultDoseNumber > 32767
        )
            errors.default_dose_number = 'Isi bilangan bulat minimal 1.';

        if (!isOneOf(vaccineRoutesList, routeCode))
            errors.route_code = 'Pilih rute pemberian dari daftar.';

        if (
            !Number.isFinite(defaultDoseQuantity) ||
            defaultDoseQuantity <= 0 ||
            defaultDoseQuantity >= 10_000_000
        )
            errors.default_dose_quantity = 'Isi dosis lebih dari 0.';

        if (!doseUnit) errors.dose_unit = 'Pilih satuan UCUM dari daftar.';

        if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 32767)
            errors.sort_order = 'Isi angka 0 sampai 32767.';

        let drugId: string | null | undefined;
        let legalEntityId: string | null = null;
        if (data && data.drug_id !== undefined) {
            legalEntityId = activeLegalEntity(this.workspace);
            const rawDrug = data.drug_id?.trim() || null;
            if (rawDrug === null) {
                drugId = null;
            } else {
                const validDrug = lookupId(rawDrug)
                    ? await this.db.one(
                          z.object({ id: z.string() }),
                          `select id from gd_m_barang
                           where tenant_id = $1 and legal_entity_id = $2 and id = $3 and deleted_at is null
                             and (not diblokir or id = $4)`,
                          [
                              this.workspace.tenantId,
                              legalEntityId,
                              rawDrug,
                              saved?.drug_id ?? null,
                          ],
                      )
                    : undefined;
                if (!validDrug) errors.drug_id = 'Pilih barang dari daftar.';
                else drugId = validDrug.id;
            }
        }

        if (Object.keys(errors).length || !data) validation(errors);

        return {
            values: {
                kategori_id: categoryId,
                kode: code,
                nama: name,
                kelompok_usia: ageGroup,
                kode_cvx_group: cvxGroupCode,
                kode_cvx: cvxCode,
                alasan_program: programReason,
                nomor_dosis_bawaan: defaultDoseNumber,
                rute_kode: routeCode,
                dosis_bawaan: Math.round(defaultDoseQuantity * 1000) / 1000,
                satuan_dosis: doseUnit,
                urutan: sortOrder,
                aktif: data.is_active ?? true,
            },
            drugBinding:
                drugId !== undefined && legalEntityId !== null
                    ? { legalEntityId, drugId }
                    : null,
        };
    }

    private async syncDrugBinding(
        vaccineId: string,
        legalEntityId: string,
        drugId: string | null,
        stamp: string,
    ): Promise<void> {
        if (drugId === null) {
            await this.db.execute(
                `update sim_m_vaksin_obat set deleted_at = $1, updated_at = $1
                 where tenant_id = $2 and legal_entity_id = $3 and vaksin_id = $4 and deleted_at is null`,
                [stamp, this.workspace.tenantId, legalEntityId, vaccineId],
            );
            return;
        }
        const existing = await this.db.one(
            z.object({ id: z.string(), barang_id: z.string() }),
            `select id, barang_id from sim_m_vaksin_obat
             where tenant_id = $1 and legal_entity_id = $2 and vaksin_id = $3 and deleted_at is null
             for update`,
            [this.workspace.tenantId, legalEntityId, vaccineId],
        );
        if (existing) {
            if (existing.barang_id !== drugId) {
                await this.db.execute(
                    `update sim_m_vaksin_obat set barang_id = $1, updated_at = $2
                     where tenant_id = $3 and id = $4`,
                    [drugId, stamp, this.workspace.tenantId, existing.id],
                );
            }
            return;
        }
        await this.db.insert('sim_m_vaksin_obat', {
            id: Bun.randomUUIDv7(),
            tenant_id: this.workspace.tenantId,
            legal_entity_id: legalEntityId,
            vaksin_id: vaccineId,
            barang_id: drugId,
            created_at: stamp,
            updated_at: stamp,
        });
    }

    async create(body: unknown) {
        this.workspace.guard('vaccine', 'create');
        const data = await this.checked(body, null);
        const id = Bun.randomUUIDv7();
        const stamp = nowSql();
        try {
            await this.db.transaction(async () => {
                await this.db.insert('sim_m_vaksin', {
                    id,
                    tenant_id: this.workspace.tenantId,
                    ...data.values,
                    created_at: stamp,
                    updated_at: stamp,
                });
                if (data.drugBinding)
                    await this.syncDrugBinding(
                        id,
                        data.drugBinding.legalEntityId,
                        data.drugBinding.drugId,
                        stamp,
                    );
            });
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        return { status: 201, headers: {}, body: { data: await this.row(id) } };
    }

    async update(request: Request, id: string, body: unknown) {
        this.workspace.guard('vaccine', 'update');
        const current = await this.row(id);
        const version = expectedVersion(request, body);
        const data = await this.checked(body, current);
        const stamp = nowSql();
        let updated = 0;
        try {
            await this.db.transaction(async () => {
                const columns = Object.entries(data.values);
                updated = await this.db.execute(
                    `update sim_m_vaksin
                     set ${columns.map(([column], index) => `${column} = $${index + 1}`).join(', ')},
                         updated_at = $${columns.length + 1}
                     where tenant_id = $${columns.length + 2} and id = $${columns.length + 3}
                       and version = $${columns.length + 4} and deleted_at is null`,
                    [
                        ...columns.map(([, value]) => value),
                        stamp,
                        this.workspace.tenantId,
                        current.id,
                        version,
                    ],
                );
                if (updated && data.drugBinding)
                    await this.syncDrugBinding(
                        current.id,
                        data.drugBinding.legalEntityId,
                        data.drugBinding.drugId,
                        stamp,
                    );
            });
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        if (!updated) coded(409, 'stale_version', staleMessage);
        return { status: 200, headers: {}, body: { data: await this.row(id) } };
    }

    async destroy(request: Request, id: string, body: unknown) {
        this.workspace.guard('vaccine', 'delete');
        const current = await this.row(id);
        const version = expectedVersion(request, body);
        const used = await this.db.one(
            z.object({ id: z.string() }),
            `select id from sim_tr_imunisasi
             where tenant_id = $1 and vaksin_id = $2 and deleted_at is null
             limit 1`,
            [this.workspace.tenantId, current.id],
        );
        if (used)
            validation({
                id: 'Vaksin ini sudah dipakai pada pencatatan imunisasi. Nonaktifkan saja supaya tidak dipilih lagi.',
            });
        const stamp = nowSql();
        let deleted = 0;
        await this.db.transaction(async () => {
            deleted = await this.db.execute(
                `update sim_m_vaksin set deleted_at = $1, updated_at = $1
                 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
                [stamp, this.workspace.tenantId, current.id, version],
            );
            if (deleted) {
                await this.db.execute(
                    `update sim_m_vaksin_obat set deleted_at = $1, updated_at = $1
                     where tenant_id = $2 and vaksin_id = $3 and deleted_at is null`,
                    [stamp, this.workspace.tenantId, current.id],
                );
            }
        });
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return { status: 204, headers: {}, body: undefined };
    }
}
