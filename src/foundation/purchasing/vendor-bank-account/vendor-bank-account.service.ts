import { z } from 'zod';
import type { Workspace } from '../../../platform/access/index.ts';
import { nowSql, type Database } from '../../../platform/database/index.ts';
import {
    abort,
    coded,
    expectedVersion,
    incrementalList,
    lookupId,
    staleMessage,
    validation,
} from '../../../platform/http/index.ts';
import {
    activeLegalEntity,
    inUse,
    parseInput,
    violates,
} from '../../inventory/index.ts';
import {
    vendorBankAccountInputSchema,
    vendorBankAccountRowSchema,
} from './vendor-bank-account.schema.ts';

type Scope = { tenantId: string; legalEntityId: string };

const rowSql = `select * from (
                    select r.id, r.vendor_id, r.kode as code, r.nama_bank as bank_name,
                           r.nomor_rekening as account_number, r.atas_nama as holder_name,
                           v.rekening_utama_id is not distinct from r.id as is_preferred, r.version
                    from rekening_bank_vendor r
                    join vendors v on v.tenant_id = r.tenant_id and v.id = r.vendor_id
                    where r.tenant_id = $1 and r.legal_entity_id = $2 and r.deleted_at is null) accounts
                where true`;

const messages = {
    vendor_id: 'Pilih vendor dari daftar.',
    code: 'Isi kode rekening.',
    bank_name: 'Isi nama bank.',
    account_number: 'Isi nomor rekening.',
    holder_name: 'Isi nama pemilik rekening.',
};

export const vendorBankAccountJson = (alias: string) =>
    `case when ${alias}.id is null then null else json_build_object(
         'id', ${alias}.id, 'code', ${alias}.kode, 'bank_name', ${alias}.nama_bank,
         'account_number', ${alias}.nomor_rekening, 'holder_name', ${alias}.atas_nama) end`;

// Rekening tujuan harus rekening vendor itu sendiri yang belum dihapus, seperti Recipient Bank Account di Payment
// Journal BC yang memfilter Vendor Bank Account menurut Account No. baris.
export async function vendorBankAccountRefusal(
    db: Database,
    scope: Scope,
    vendorId: string,
    id: string,
): Promise<string | null> {
    const account = lookupId(id)
        ? await db.one(
              z.object({ vendor_id: z.string() }),
              `select vendor_id from rekening_bank_vendor
               where tenant_id = $1 and legal_entity_id = $2 and id = $3 and deleted_at is null`,
              [scope.tenantId, scope.legalEntityId, id],
          )
        : undefined;
    if (!account) return 'Pilih rekening tujuan dari daftar.';
    if (account.vendor_id !== vendorId)
        return 'Rekening ini milik vendor lain. Pilih rekening vendor pembayaran ini.';
    return null;
}

// Rekening utama vendor, untuk mengisi rekening tujuan pembayaran baru.
export async function preferredVendorBankAccount(
    db: Database,
    scope: Scope,
    vendorId: string,
): Promise<string | null> {
    if (!lookupId(vendorId)) return null;
    return (
        (
            await db.one(
                z.object({ id: z.string().nullable() }),
                `select v.rekening_utama_id as id from vendors v
                 join rekening_bank_vendor r on r.tenant_id = v.tenant_id and r.id = v.rekening_utama_id
                      and r.deleted_at is null
                 where v.tenant_id = $1 and v.legal_entity_id = $2 and v.id = $3`,
                [scope.tenantId, scope.legalEntityId, vendorId],
            )
        )?.id ?? null
    );
}

// Rekening bank vendor (Vendor Bank Account BC, table 288). Kodenya pendek, diketik pengguna, dan unik per vendor.
// Izinnya ikut kartu vendor, seperti di BC yang membukanya dari Vendor Card › Bank Accounts.
export class VendorBankAccounts {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    private get scope(): Scope {
        return {
            tenantId: this.workspace.tenantId,
            legalEntityId: activeLegalEntity(this.workspace),
        };
    }

    private async vendorExists(id: string) {
        return (
            lookupId(id) &&
            (await this.db.one(
                z.object({ id: z.string() }),
                'select id from vendors where tenant_id = $1 and legal_entity_id = $2 and id = $3',
                [this.scope.tenantId, this.scope.legalEntityId, id],
            )) !== undefined
        );
    }

    async list(parameters: URLSearchParams) {
        this.workspace.guard('vendor', 'read');
        const vendorId = parameters.get('vendor_id') ?? '';
        if (!(await this.vendorExists(vendorId)))
            validation({ vendor_id: messages.vendor_id });
        const batch = await incrementalList(this.db, {
            query: `${rowSql} and vendor_id = $3`,
            bindings: [this.scope.tenantId, this.scope.legalEntityId, vendorId],
            parameters,
            columns: {
                code: 'code',
                bank_name: 'bank_name',
                account_number: 'account_number',
            },
            searchColumns: [
                'code',
                'bank_name',
                'account_number',
                'holder_name',
            ],
            numericColumns: [],
            defaultSort: 'code',
            defaultDirection: 'asc',
        });
        return {
            data: batch.data.map((row) =>
                vendorBankAccountRowSchema.parse(row),
            ),
            next_cursor: batch.next_cursor,
            can_manage: this.workspace.permissions.has('core.vendor.update'),
        };
    }

    private async stored(id: string) {
        const found = lookupId(id)
            ? await this.db.one(
                  vendorBankAccountRowSchema,
                  `${rowSql} and accounts.id = $3`,
                  [this.scope.tenantId, this.scope.legalEntityId, id],
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async checked(body: unknown, vendorId: string | null) {
        const data = parseInput(vendorBankAccountInputSchema, body, messages);
        const errors: Record<string, string> = {};
        if (vendorId !== null && data.vendor_id !== vendorId)
            errors.vendor_id =
                'Vendor rekening ini tidak bisa diganti. Hapus rekening ini, lalu buat di vendor yang benar.';
        else if (!(await this.vendorExists(data.vendor_id)))
            errors.vendor_id = messages.vendor_id;
        const text = (
            field: 'code' | 'bank_name' | 'account_number' | 'holder_name',
            max: number,
        ) => {
            const value = data[field].trim();
            if (!value) errors[field] = messages[field];
            else if (value.length > max)
                errors[field] = `Paling panjang ${max} karakter.`;
            return value;
        };
        const values = {
            kode: text('code', 20),
            nama_bank: text('bank_name', 100),
            nomor_rekening: text('account_number', 30),
            atas_nama: text('holder_name', 150),
        };
        if (Object.keys(errors).length) validation(errors);
        return { vendorId: data.vendor_id, values };
    }

    private codeTaken(error: unknown): void {
        if (violates(error, 'rekening_bank_vendor_kode_unique'))
            validation({
                code: 'Kode ini sudah dipakai rekening lain vendor ini.',
            });
    }

    async create(body: unknown) {
        this.workspace.guard('vendor', 'update');
        const data = await this.checked(body, null);
        const id = Bun.randomUUIDv7();
        const stamp = nowSql();
        try {
            await this.db.insert('rekening_bank_vendor', {
                id,
                tenant_id: this.scope.tenantId,
                legal_entity_id: this.scope.legalEntityId,
                vendor_id: data.vendorId,
                ...data.values,
                created_at: stamp,
                updated_at: stamp,
            });
        } catch (error) {
            this.codeTaken(error);
            throw error;
        }
        return {
            status: 201,
            headers: {},
            body: { data: await this.stored(id) },
        };
    }

    async update(request: Request, id: string, body: unknown) {
        this.workspace.guard('vendor', 'update');
        const current = await this.stored(id);
        const data = await this.checked(body, current.vendor_id);
        let updated = 0;
        try {
            updated = await this.db.execute(
                `update rekening_bank_vendor set kode = $1, nama_bank = $2, nomor_rekening = $3, atas_nama = $4,
                        updated_at = $5
                 where tenant_id = $6 and id = $7 and version = $8 and deleted_at is null`,
                [
                    data.values.kode,
                    data.values.nama_bank,
                    data.values.nomor_rekening,
                    data.values.atas_nama,
                    nowSql(),
                    this.scope.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
        } catch (error) {
            this.codeTaken(error);
            throw error;
        }
        if (!updated) coded(409, 'stale_version', staleMessage);
        return {
            status: 200,
            headers: {},
            body: { data: await this.stored(id) },
        };
    }

    // Penghapusannya lunak, jadi pembayaran yang sudah diposting tetap merujuk rekening ini. Vendor yang rekening
    // utamanya dihapus dibaca tanpa rekening utama; kolomnya tidak diubah, supaya versi kartu vendor yang sedang terbuka
    // tidak ikut berubah.
    async destroy(request: Request, id: string, body: unknown) {
        this.workspace.guard('vendor', 'update');
        const current = await this.stored(id);
        await inUse(
            this.db,
            [
                {
                    sql: `select 1 as found from ap_tr_pembayaran
                          where tenant_id = $1 and rekening_vendor_id = $2 and status = 'draf' and deleted_at is null
                          limit 1`,
                    message:
                        'Rekening ini dipakai pembayaran draf. Ganti rekening tujuan pembayaran itu dulu.',
                },
            ],
            [this.scope.tenantId, current.id],
        );
        const deleted = await this.db.execute(
            `update rekening_bank_vendor set deleted_at = $1, updated_at = $1
             where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
            [
                nowSql(),
                this.scope.tenantId,
                current.id,
                expectedVersion(request, body),
            ],
        );
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return { status: 204, headers: {}, body: undefined };
    }
}
