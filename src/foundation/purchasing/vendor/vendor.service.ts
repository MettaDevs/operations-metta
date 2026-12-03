import { z } from 'zod';
import type { Workspace } from '../../../platform/access/index.ts';
import {
    Parties,
    registerPartyRole,
} from '../../../platform/address-book/index.ts';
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
import { activeLegalEntity, parseInput } from '../../inventory/index.ts';
import { NumberIssuer } from '../../number-sequence/index.ts';
import {
    paymentTermsJson,
    paymentTermsOf,
} from '../payment-terms/payment-terms.service.ts';
import {
    vendorBankAccountJson,
    vendorBankAccountRefusal,
} from '../vendor-bank-account/vendor-bank-account.service.ts';
import {
    vendorInputSchema,
    vendorRowSchema,
    vendorStatuses,
} from './vendor.schema.ts';

const numberReference = 'core.vendor-number';

const rowSql = `select * from (
                    select v.id, v.number, p.name, v.tax_number, v.status, v.version, v.party_id,
                           ${paymentTermsJson('t')} as payment_terms,
                           ${vendorBankAccountJson('r')} as preferred_bank_account
                    from vendors v
                    join parties p on p.tenant_id = v.tenant_id and p.id = v.party_id
                    left join termin_pembayaran t on t.tenant_id = v.tenant_id and t.id = v.termin_pembayaran_id
                    left join rekening_bank_vendor r on r.tenant_id = v.tenant_id and r.id = v.rekening_utama_id
                         and r.deleted_at is null
                    where v.tenant_id = $1 and v.legal_entity_id = $2) vendors
                where true`;

const messages = {
    name: 'Isi nama vendor.',
    tax_number: 'Isi NPWP paling banyak 32 karakter.',
    status: 'Pilih status aktif atau nonaktif.',
    payment_terms_id: 'Pilih termin pembayaran dari daftar.',
    preferred_bank_account_id: 'Pilih rekening utama dari rekening vendor ini.',
};

// Vendor (Vendor di BC) per legal entity. Identitasnya party organisasi di buku alamat, dengan peran vendor; nomornya
// terbit dari number sequence legal entity. Vendor tidak dihapus: vendor yang tidak dipakai lagi dibuat nonaktif,
// seperti Blocked di BC, dan tidak bisa dipilih di dokumen baru.
export class Vendors {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    private get scope() {
        return {
            tenantId: this.workspace.tenantId,
            legalEntityId: activeLegalEntity(this.workspace),
        };
    }

    async list(parameters: URLSearchParams) {
        this.workspace.guard('vendor', 'read');
        const bindings: string[] = [
            this.scope.tenantId,
            this.scope.legalEntityId,
        ];
        const status = z
            .enum(vendorStatuses)
            .safeParse(parameters.get('status'));
        const filter = status.success
            ? ` and status = $${bindings.push(status.data)}`
            : '';
        const batch = await incrementalList(this.db, {
            query: `${rowSql}${filter}`,
            bindings,
            parameters,
            columns: { number: 'number', name: 'name', status: 'status' },
            searchColumns: ['number', 'name', 'tax_number'],
            numericColumns: [],
            defaultSort: 'name',
            defaultDirection: 'asc',
        });
        return {
            data: batch.data.map((row) => vendorRowSchema.parse(row)),
            next_cursor: batch.next_cursor,
            can_manage: this.workspace.permissions.has('core.vendor.update'),
        };
    }

    private async stored(id: string) {
        const found = lookupId(id)
            ? await this.db.one(
                  vendorRowSchema.extend({ party_id: z.string() }),
                  `${rowSql} and vendors.id = $3`,
                  [this.scope.tenantId, this.scope.legalEntityId, id],
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async row(id: string) {
        return vendorRowSchema.parse(await this.stored(id));
    }

    // vendorId kosong berarti vendor baru, yang belum punya rekening.
    private async checked(body: unknown, vendorId: string | null) {
        const data = parseInput(vendorInputSchema, body, messages);
        const errors: Record<string, string> = {};
        const preferredId = data.preferred_bank_account_id;
        if (
            preferredId &&
            (vendorId === null ||
                (await vendorBankAccountRefusal(
                    this.db,
                    this.scope,
                    vendorId,
                    preferredId,
                )))
        )
            errors.preferred_bank_account_id =
                messages.preferred_bank_account_id;
        const name = data.name.trim();
        if (!name) errors.name = messages.name;
        else if (name.length > 200)
            errors.name = 'Nama vendor paling banyak 200 karakter.';
        const taxNumber = data.tax_number?.trim() || null;
        if (taxNumber && taxNumber.length > 32)
            errors.tax_number = messages.tax_number;
        const terms = await paymentTermsOf(
            this.db,
            this.scope,
            data.payment_terms_id,
        );
        if (terms === null) errors.payment_terms_id = messages.payment_terms_id;
        if (Object.keys(errors).length) validation(errors);
        return {
            name,
            taxNumber,
            status: data.status ?? 'active',
            // Tidak dikirim berarti termin yang sudah ada tetap dipakai.
            paymentTermsId:
                data.payment_terms_id === undefined
                    ? undefined
                    : (terms?.id ?? null),
            preferredBankAccountId:
                preferredId === undefined ? undefined : preferredId || null,
        };
    }

    async create(body: unknown) {
        this.workspace.guard('vendor', 'update');
        const data = await this.checked(body, null);
        const id = Bun.randomUUIDv7();
        await this.db.transaction(async () => {
            const partyId = await new Parties(
                this.db,
                this.workspace,
            ).createForRole(
                { type: 'organization', status: 'active', name: data.name },
                `vendor:${id}`,
            );
            await registerPartyRole(this.db, {
                tenantId: this.scope.tenantId,
                partyId,
                roleCode: 'vendor',
                legalEntityId: this.scope.legalEntityId,
                owningAppId: 'core',
            });
            const number = await new NumberIssuer(this.db, {
                tenantId: this.scope.tenantId,
                moduleId: 'core',
            }).issue({
                reference: numberReference,
                key: `vendor:${id}`,
                documentDate: nowSql().slice(0, 10),
                legalEntityId: this.scope.legalEntityId,
            });
            const stamp = nowSql();
            await this.db.insert('vendors', {
                id,
                tenant_id: this.scope.tenantId,
                legal_entity_id: this.scope.legalEntityId,
                party_id: partyId,
                number,
                tax_number: data.taxNumber,
                status: data.status,
                termin_pembayaran_id: data.paymentTermsId ?? null,
                created_at: stamp,
                updated_at: stamp,
            });
        });
        return { status: 201, headers: {}, body: { data: await this.row(id) } };
    }

    // Nama diubah di party-nya, di transaksi yang sama dengan baris vendor, seperti Name di kartu vendor BC.
    async update(request: Request, id: string, body: unknown) {
        this.workspace.guard('vendor', 'update');
        const current = await this.stored(id);
        const data = await this.checked(body, current.id);
        const version = expectedVersion(request, body);
        let updated = 0;
        await this.db.transaction(async () => {
            updated = await this.db.execute(
                `update vendors set tax_number = $1, status = $2, updated_at = $3,
                        termin_pembayaran_id = case when $8 then $9::uuid else termin_pembayaran_id end,
                        rekening_utama_id = case when $10 then $11::uuid else rekening_utama_id end
                 where tenant_id = $4 and legal_entity_id = $5 and id = $6 and version = $7`,
                [
                    data.taxNumber,
                    data.status,
                    nowSql(),
                    this.scope.tenantId,
                    this.scope.legalEntityId,
                    current.id,
                    version,
                    data.paymentTermsId !== undefined,
                    data.paymentTermsId ?? null,
                    data.preferredBankAccountId !== undefined,
                    data.preferredBankAccountId ?? null,
                ],
            );
            if (!updated) return;
            if (data.name !== current.name)
                await new Parties(this.db, this.workspace).updateForRole(
                    current.party_id,
                    { name: data.name },
                );
        });
        if (!updated) coded(409, 'stale_version', staleMessage);
        return { status: 200, headers: {}, body: { data: await this.row(id) } };
    }
}
