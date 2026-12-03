import type { Workspace } from '@core/platform/access/index.ts';
import {
    nowSql,
    sqlErrorCode,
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
    procurementCategoryInputSchema,
    procurementCategoryRowSchema,
} from './procurement-category.schema.ts';

const rowSql = `select * from (
                    select k.id, k.kode as code, k.nama as name, k.keterangan as description,
                           k.aktif as is_active, k.version
                    from pgd_m_kategori_pengadaan k
                    where k.tenant_id = $1 and k.deleted_at is null) categories
                where true`;

function checked(body: unknown) {
    const parsed = procurementCategoryInputSchema.safeParse(body);
    const errors: Record<string, string> = {};
    const data = parsed.success ? parsed.data : null;
    const code = data?.code.trim() ?? '';
    const name = data?.name.trim() ?? '';
    const description = data?.description?.trim() ?? '';
    if (!code) errors.code = 'Isi kode kategori.';
    else if (code.length > 20) errors.code = 'Paling panjang 20 karakter.';
    if (!name) errors.name = 'Isi nama kategori.';
    else if (name.length > 150) errors.name = 'Paling panjang 150 karakter.';
    if (description.length > 500)
        errors.description = 'Paling panjang 500 karakter.';
    if (Object.keys(errors).length || !data) validation(errors);
    return {
        code,
        name,
        description: description || null,
        isActive: data.is_active ?? true,
    };
}

function codeTaken(error: unknown): void {
    if (
        sqlErrorCode(error) === '23505' &&
        error instanceof Error &&
        error.message.includes('pgd_m_kategori_pengadaan_kode_unique')
    )
        validation({ code: 'Kode ini sudah dipakai kategori lain.' });
}

// Kategori pengadaan milik tenant, diisi admin pengadaan di Setup. Tidak ada isi bawaan: setiap klinik menamai
// kategorinya sendiri.
export class ProcurementCategories {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    metadata() {
        this.workspace.guard('procurement-category', 'read');
        return {
            permissions: {
                create: this.workspace.permissions.has(
                    'procurement.procurement-category.create',
                ),
                update: this.workspace.permissions.has(
                    'procurement.procurement-category.update',
                ),
                delete: this.workspace.permissions.has(
                    'procurement.procurement-category.delete',
                ),
            },
        };
    }

    async list(parameters: URLSearchParams) {
        this.workspace.guard('procurement-category', 'read');
        const bindings: (string | boolean)[] = [this.workspace.tenantId];
        const status = parameters.get('status');
        const filter =
            status === 'active' || status === 'inactive'
                ? ` and is_active = $${bindings.push(status === 'active')}`
                : '';
        const batch = await incrementalList(this.db, {
            query: `${rowSql}${filter}`,
            bindings,
            parameters,
            columns: { code: 'code', name: 'name' },
            searchColumns: ['code', 'name'],
            numericColumns: [],
            defaultSort: 'code',
            defaultDirection: 'asc',
        });
        return {
            data: batch.data.map((row) =>
                procurementCategoryRowSchema.parse(row),
            ),
            next_cursor: batch.next_cursor,
        };
    }

    private async row(id: string) {
        const found = lookupId(id)
            ? await this.db.one(
                  procurementCategoryRowSchema,
                  `${rowSql} and categories.id = $2`,
                  [this.workspace.tenantId, id],
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return found;
    }

    async create(body: unknown) {
        this.workspace.guard('procurement-category', 'create');
        const data = checked(body);
        const id = Bun.randomUUIDv7();
        const stamp = nowSql();
        try {
            await this.db.insert('pgd_m_kategori_pengadaan', {
                id,
                tenant_id: this.workspace.tenantId,
                kode: data.code,
                nama: data.name,
                keterangan: data.description,
                aktif: data.isActive,
                created_at: stamp,
                updated_at: stamp,
            });
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        return { status: 201, headers: {}, body: { data: await this.row(id) } };
    }

    async update(request: Request, id: string, body: unknown) {
        this.workspace.guard('procurement-category', 'update');
        const current = await this.row(id);
        const data = checked(body);
        let updated = 0;
        try {
            updated = await this.db.execute(
                `update pgd_m_kategori_pengadaan set kode = $1, nama = $2, keterangan = $3, aktif = $4, updated_at = $5
                 where tenant_id = $6 and id = $7 and version = $8 and deleted_at is null`,
                [
                    data.code,
                    data.name,
                    data.description,
                    data.isActive,
                    nowSql(),
                    this.workspace.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
        } catch (error) {
            codeTaken(error);
            throw error;
        }
        if (!updated) coded(409, 'stale_version', staleMessage);
        return { status: 200, headers: {}, body: { data: await this.row(id) } };
    }

    // Belum ada data lain yang merujuk kategori, jadi hapus selalu boleh. Pemeriksaan pemakaian ditambah bersama fitur
    // pertama yang merujuknya.
    async destroy(request: Request, id: string, body: unknown) {
        this.workspace.guard('procurement-category', 'delete');
        const current = await this.row(id);
        const deleted = await this.db.execute(
            'update pgd_m_kategori_pengadaan set deleted_at = $1, updated_at = $1 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null',
            [
                nowSql(),
                this.workspace.tenantId,
                current.id,
                expectedVersion(request, body),
            ],
        );
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return { status: 204, headers: {}, body: undefined };
    }
}
