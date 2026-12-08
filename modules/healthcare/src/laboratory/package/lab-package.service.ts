import { z } from 'zod';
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
import {
    labPackageInputSchema,
    labPackageRowSchema,
} from './lab-package.schema.ts';

const rowSql = `select * from (
                    select p.id, p.kode as code, p.nama as name, p.urutan as sort_order, p.aktif as is_active,
                           coalesce((select json_agg(json_build_object(
                                                'procedure_id', t.id,
                                                'procedure_code', t.kode,
                                                'procedure_name', t.nama,
                                                'category_name', c.nama
                                            ) order by d.urutan, t.nama)
                                     from sim_m_paket_lab_detail d
                                     join sim_m_tindakan t on t.tenant_id = d.tenant_id and t.id = d.tindakan_id
                                     left join sim_m_tindakan_kategori c on c.tenant_id = t.tenant_id and c.id = t.kategori_id
                                     where d.tenant_id = p.tenant_id and d.paket_lab_id = p.id and d.deleted_at is null),
                                    '[]'::json) as items,
                           p.version
                    from sim_m_paket_lab p
                    where p.tenant_id = $1 and p.deleted_at is null) packages
                where true`;

function codeTaken(error: unknown): void {
    if (
        sqlErrorCode(error) === '23505' &&
        error instanceof Error &&
        error.message.includes('sim_m_paket_lab_kode_unique')
    )
        validation({ code: 'Kode paket laboratorium ini sudah dipakai.' });
}

export class LabPackages {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    async metadata() {
        this.workspace.guard('procedure', 'read');
        const has = (action: string) =>
            this.workspace.permissions.has(`healthcare.procedure.${action}`);
        const procedures = await this.db.rows(
            z.object({
                id: z.string(),
                code: z.string(),
                name: z.string(),
                category_name: z.string().nullable(),
                active: z.boolean(),
            }),
            `select t.id, t.kode as code, t.nama as name, c.nama as category_name, t.aktif as active
             from sim_m_tindakan t
             left join sim_m_tindakan_kategori c on c.tenant_id = t.tenant_id and c.id = t.kategori_id
             where t.tenant_id = $1 and t.deleted_at is null
               and exists (select 1 from sim_m_tindakan_lab_parameter lp
                           where lp.tenant_id = t.tenant_id and lp.tindakan_id = t.id
                             and lp.aktif and lp.deleted_at is null)
             order by c.nama nulls last, t.nama`,
            [this.workspace.tenantId],
        );
        return {
            permissions: {
                create: has('update'),
                update: has('update'),
                delete: has('delete'),
            },
            procedures,
        };
    }

    async list(parameters: URLSearchParams) {
        this.workspace.guard('procedure', 'read');
        const bindings: Bind[] = [this.workspace.tenantId];
        const filters: string[] = [];
        const status = parameters.get('status');
        if (status === 'active' || status === 'inactive')
            filters.push(`is_active = $${bindings.push(status === 'active')}`);
        const batch = await incrementalList(this.db, {
            query: `${rowSql}${filters.map((filter) => ` and ${filter}`).join('')}`,
            bindings,
            parameters,
            columns: {
                code: 'code',
                name: 'name',
                sort_order: 'sort_order',
            },
            searchColumns: ['code', 'name'],
            numericColumns: ['sort_order'],
            defaultSort: 'sort_order',
            defaultDirection: 'asc',
        });
        return {
            data: batch.data.map((row) => labPackageRowSchema.parse(row)),
            next_cursor: batch.next_cursor,
        };
    }

    private async row(id: string) {
        const row = lookupId(id)
            ? await this.db.one(
                  labPackageRowSchema,
                  `${rowSql} and packages.id = $2`,
                  [this.workspace.tenantId, id],
              )
            : undefined;
        if (!row) abort(404, 'Not Found');
        return row;
    }

    private async checked(body: unknown) {
        const parsed = labPackageInputSchema.safeParse(body);
        const errors: Record<string, string> = {};
        const data = parsed.success ? parsed.data : null;
        const code = data?.code.trim() ?? '';
        const name = data?.name.trim() ?? '';
        const procedureIds = [...new Set(data?.procedure_ids ?? [])];
        if (!code) errors.code = 'Isi kode paket.';
        else if (code.length > 40) errors.code = 'Paling panjang 40 karakter.';
        if (!name) errors.name = 'Isi nama paket.';
        else if (name.length > 150)
            errors.name = 'Paling panjang 150 karakter.';
        if (procedureIds.length === 0)
            errors.procedure_ids = 'Pilih minimal satu jasa lab.';
        else {
            const valid = procedureIds.filter((id) => lookupId(id));
            const known = valid.length
                ? await this.db.rows(
                      z.object({ id: z.string() }),
                      `select t.id from sim_m_tindakan t
                       where t.tenant_id = $1 and t.deleted_at is null and t.id = any($2::uuid[])
                         and exists (select 1 from sim_m_tindakan_lab_parameter lp
                                     where lp.tenant_id = t.tenant_id and lp.tindakan_id = t.id
                                       and lp.aktif and lp.deleted_at is null)`,
                      [this.workspace.tenantId, `{${valid.join(',')}}`],
                  )
                : [];
            if (known.length !== procedureIds.length)
                errors.procedure_ids =
                    'Semua jasa di paket harus memiliki Detail Lab aktif.';
        }
        if (Object.keys(errors).length || !data) validation(errors);
        return {
            code,
            name,
            sortOrder: data.sort_order ?? 0,
            isActive: data.is_active ?? true,
            procedureIds,
        };
    }

    private async writeItems(
        packageId: string,
        procedureIds: string[],
        stamp: string,
    ): Promise<void> {
        const tenantId = this.workspace.tenantId;
        await this.db.execute(
            `update sim_m_paket_lab_detail set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and paket_lab_id = $3 and deleted_at is null
               and not (tindakan_id = any($4::uuid[]))`,
            [stamp, tenantId, packageId, `{${procedureIds.join(',')}}`],
        );
        for (let index = 0; index < procedureIds.length; index++) {
            const procedureId = procedureIds[index];
            if (!procedureId) continue;
            const updated = await this.db.execute(
                `update sim_m_paket_lab_detail set urutan = $1, updated_at = $2
                 where tenant_id = $3 and paket_lab_id = $4 and tindakan_id = $5 and deleted_at is null`,
                [index + 1, stamp, tenantId, packageId, procedureId],
            );
            if (!updated) {
                await this.db.insert('sim_m_paket_lab_detail', {
                    id: Bun.randomUUIDv7(),
                    tenant_id: tenantId,
                    paket_lab_id: packageId,
                    tindakan_id: procedureId,
                    urutan: index + 1,
                    created_at: stamp,
                    updated_at: stamp,
                });
            }
        }
    }

    async create(body: unknown) {
        this.workspace.guard('procedure', 'update');
        const data = await this.checked(body);
        const id = Bun.randomUUIDv7();
        const stamp = nowSql();
        try {
            await this.db.transaction(async () => {
                await this.db.insert('sim_m_paket_lab', {
                    id,
                    tenant_id: this.workspace.tenantId,
                    kode: data.code,
                    nama: data.name,
                    urutan: data.sortOrder,
                    aktif: data.isActive,
                    created_at: stamp,
                    updated_at: stamp,
                });
                await this.writeItems(id, data.procedureIds, stamp);
            });
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        return {
            status: 201,
            headers: {},
            body: { data: await this.row(id) },
        };
    }

    async update(request: Request, id: string, body: unknown) {
        this.workspace.guard('procedure', 'update');
        const current = await this.row(id);
        const data = await this.checked(body);
        const stamp = nowSql();
        let updated = 0;
        try {
            await this.db.transaction(async () => {
                updated = await this.db.execute(
                    `update sim_m_paket_lab
                     set kode = $1, nama = $2, urutan = $3, aktif = $4, updated_at = $5
                     where tenant_id = $6 and id = $7 and version = $8 and deleted_at is null`,
                    [
                        data.code,
                        data.name,
                        data.sortOrder,
                        data.isActive,
                        stamp,
                        this.workspace.tenantId,
                        current.id,
                        expectedVersion(request, body),
                    ],
                );
                if (updated)
                    await this.writeItems(current.id, data.procedureIds, stamp);
            });
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        if (!updated) coded(409, 'stale_version', staleMessage);
        return {
            status: 200,
            headers: {},
            body: { data: await this.row(id) },
        };
    }

    async destroy(request: Request, id: string, body: unknown) {
        this.workspace.guard('procedure', 'delete');
        const current = await this.row(id);
        const stamp = nowSql();
        let deleted = 0;
        await this.db.transaction(async () => {
            deleted = await this.db.execute(
                `update sim_m_paket_lab set deleted_at = $1, updated_at = $1
                 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
                [
                    stamp,
                    this.workspace.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
            if (deleted) {
                await this.db.execute(
                    `update sim_m_paket_lab_detail set deleted_at = $1, updated_at = $1
                     where tenant_id = $2 and paket_lab_id = $3 and deleted_at is null`,
                    [stamp, this.workspace.tenantId, current.id],
                );
            }
        });
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return { status: 204, headers: {}, body: undefined };
    }
}
