import { z } from 'zod';
import { nowSql, type Database } from '../../../platform/database/index.ts';
import { validation } from '../../../platform/http/index.ts';
import { Currency, localCurrencyCode } from '../../currency/index.ts';
import {
    lockInventoryPeriods,
    refuseClosedPeriod,
} from '../inventory-period/inventory-period.service.ts';
import {
    amountOf,
    amountScale,
    display,
    fromNumeric,
    quantityScale,
    toNumeric,
} from '../quantity.ts';
import {
    allocate,
    candidates,
    noFunding,
    type Candidates,
    type Funding,
    type OpenEntry,
    type Slice,
} from './allocation.ts';
import {
    pickingMethods,
    resolveStockPolicy,
    transferModes,
    type Movement,
    type PolicySettings,
    type StockPolicy,
} from './stock-policy.ts';

// Jenis gerak di kartu gudang. Ini perilaku mesin, bukan data acuan: alasan bisnisnya (saldo awal, pemusnahan, dan
// seterusnya) ada di dokumen sumbernya.
export const entryKinds = [
    'penerimaan',
    'penyerahan',
    'penyesuaian_tambah',
    'penyesuaian_kurang',
    'transfer',
    'pemakaian',
] as const;
export type EntryKind = (typeof entryKinds)[number];

type LineBase = {
    // Kunci baris sumber, misalnya `penyesuaian:<id baris>`. Setiap baris kartu gudang yang ditulisnya mendapat akhiran
    // urutan, sehingga posting yang diulang menabrak indeks unik dan tidak pernah menulis dua kali.
    key: string;
    // Awalan nama field pada pesan penolakan, misalnya `lines.0`.
    field: string;
    sourceLineId: string | null;
    itemId: string;
    quantity: bigint;
};
export type InboundLine = LineBase & {
    kind: 'inbound';
    entryKind: EntryKind;
    locationId: string;
    unitCost: bigint;
    batchNumber: string | null;
    expiry: string | null;
    // Kosong berarti stok tanpa sumber dana, program, dan tahun anggaran.
    funding?: Funding;
};
export type OutboundLine = LineBase & {
    kind: 'outbound';
    entryKind: EntryKind;
    locationId: string;
    batchId: string | null;
    // Mengurangi tepat satu posisi stok: batch ini saja, atau stok tanpa batch bila batchId kosong. Setelan pengambilan
    // dan penolakan batch kedaluwarsa tidak berlaku, karena opname mengoreksi barang yang memang sudah tidak ada.
    exactBatch?: boolean;
    // Baris masuk yang boleh diambil, seperti Appl.-to Item Entry di BC. Diisi retur ke vendor supaya yang keluar tepat
    // barang dari penerimaannya, dengan harga dan sumber dananya. Setelan pengambilan, batch pilihan, dan penolakan
    // batch kedaluwarsa tidak berlaku, dan kekurangan selalu ditolak walau lokasi mengizinkan stok minus.
    appliesTo?: string[];
};
export type TransferLine = LineBase & {
    kind: 'transfer';
    fromLocationId: string;
    toLocationId: string;
    batchId: string | null;
    // Baris masuk di lokasi asal yang boleh diambil, seperti Applies-to Entry di BC. Diisi penerimaan mutasi supaya
    // hanya barang kiriman amprahnya yang keluar dari lokasi transit. Setelan pengambilan dan batch pilihan tidak
    // berlaku: baris yang diambil sudah ditentukan, diurutkan dari yang paling dulu masuk.
    appliesTo?: string[];
};
export type ItemLine = InboundLine | OutboundLine | TransferLine;

export type Source = { type: string; id: string; number: string | null };

export type PostingContext = {
    tenantId: string;
    legalEntityId: string;
    userId: string | null;
    postingDate: string;
    source: Source;
};

const itemSchema = z.object({
    id: z.string(),
    code: z.string(),
    unit: z.string(),
    type: z.string(),
    blocked: z.boolean(),
    refuse_negative: z.boolean().nullable(),
    batch_required: z.boolean().nullable(),
    expiry_required: z.boolean().nullable(),
    strict_expiry: z.boolean().nullable(),
});
type Item = z.infer<typeof itemSchema>;

const locationSchema = z.object({
    id: z.string(),
    operating_unit_id: z.string(),
    picking: z.enum(pickingMethods).nullable(),
    transfer_mode: z.enum(transferModes).nullable(),
    unit_picking: z.enum(pickingMethods).nullable(),
});
type Location = z.infer<typeof locationSchema>;

const legalEntitySchema = z.object({
    picking: z.enum(pickingMethods),
    refuse_negative: z.boolean(),
    transfer_mode: z.enum(transferModes),
});
type LegalEntitySettings = z.infer<typeof legalEntitySchema>;

const batchSchema = z.object({
    id: z.string(),
    item_id: z.string(),
    number: z.string(),
    expiry: z.string().nullable(),
});
type Batch = z.infer<typeof batchSchema>;

const fundingColumns = {
    funding_source_id: z.string().nullable(),
    program_id: z.string().nullable(),
    budget_year: z.number().nullable(),
};
const fundingSql =
    'sumber_dana_id as funding_source_id, program_pengadaan_id as program_id, tahun_anggaran as budget_year';
const fundingOf = (row: {
    funding_source_id: string | null;
    program_id: string | null;
    budget_year: number | null;
}): Funding => ({
    sourceId: row.funding_source_id,
    programId: row.program_id,
    budgetYear: row.budget_year,
});

const openSchema = z.object({
    id: z.string(),
    batch_id: z.string().nullable(),
    expiry: z.string().nullable(),
    open: z.string(),
    unit_cost: z.string().nullable(),
    ...fundingColumns,
});

const entrySchema = z.object({
    id: z.string(),
    operating_unit_id: z.string(),
    location_id: z.string(),
    item_id: z.string(),
    batch_id: z.string().nullable(),
    expiry: z.string().nullable(),
    kind: z.enum(entryKinds),
    posting_date: z.string(),
    quantity: z.string(),
    open: z.string(),
    unit_cost: z.string().nullable(),
    amount: z.string(),
    source_type: z.string(),
    source_id: z.string(),
    source_line_id: z.string().nullable(),
    source_number: z.string().nullable(),
    ...fundingColumns,
});

type Prepared =
    | {
          kind: 'inbound';
          line: InboundLine;
          item: Item;
          location: Location;
          expiry: string | null;
      }
    | {
          kind: 'outbound';
          line: OutboundLine;
          item: Item;
          location: Location;
          policy: StockPolicy;
          batch: Batch | null;
      }
    | {
          kind: 'transfer';
          line: TransferLine;
          item: Item;
          from: Location;
          to: Location;
          policy: StockPolicy;
          batch: Batch | null;
      };

const quantityText = (value: bigint) => toNumeric(value, quantityScale);
const quantityOf = (text: string) => fromNumeric(text, quantityScale);
const placeholders = (values: unknown[], start: number) =>
    values.map((_, index) => `$${index + start}`).join(',');

function openEntry(row: z.infer<typeof openSchema>): OpenEntry {
    return {
        id: row.id,
        batchId: row.batch_id,
        expiry: row.expiry,
        open: quantityOf(row.open),
        unitCost: row.unit_cost === null ? 0n : quantityOf(row.unit_cost),
        funding: fundingOf(row),
    };
}

// Satu penulis per barang dan lokasi. Kunci diambil berurutan menurut teksnya, jadi dua dokumen berbaris banyak yang
// menyentuh barang yang sama tidak pernah saling menunggu dalam urutan terbalik. Dokumen yang membaca stok sebelum
// memposting, seperti opname, mengambil kunci yang sama lebih dulu; kunci advisory transaksi boleh diambil ulang.
// Kunci bersama periode persediaan selalu diambil lebih dulu, supaya penutupan periode menunggu penulis ini selesai.
export async function lockItemLocations(
    db: Database,
    scope: { tenantId: string; legalEntityId: string },
    pairs: { itemId: string; locationId: string }[],
) {
    await lockInventoryPeriods(db, scope);
    const keys = pairs.map(
        (pair) =>
            `gd_tr_kartu_gudang:${scope.tenantId}:${pair.itemId}:${pair.locationId}`,
    );
    for (const key of [...new Set(keys)].sort())
        await db.execute(
            'select pg_advisory_xact_lock(hashtextextended($1, 0))',
            [key],
        );
}

async function localAmountDecimals(
    db: Database,
    tenantId: string,
): Promise<number> {
    return (await new Currency(db, tenantId).precision(localCurrencyCode))
        .amount_decimals;
}

function settings(
    legalEntity: LegalEntitySettings,
    location: Location,
    item: Item,
): PolicySettings {
    return {
        legalEntity: {
            picking: legalEntity.picking,
            refuseNegative: legalEntity.refuse_negative,
            transferMode: legalEntity.transfer_mode,
        },
        operatingUnit: { picking: location.unit_picking },
        location: {
            picking: location.picking,
            transferMode: location.transfer_mode,
        },
        item: {
            refuseNegative: item.refuse_negative,
            tracking:
                item.batch_required === null
                    ? null
                    : {
                          batchRequired: item.batch_required,
                          expiryRequired: item.expiry_required ?? false,
                          strictExpiry: item.strict_expiry ?? false,
                      },
        },
    };
}

// Penulis kartu gudang. Baris baru ditulis dengan sisa = jumlah, dan sisa hanya bergerak lewat apply(), yang selalu
// mencatat baris aplikasinya. Karena itu SUM(jumlah) = SUM(sisa) per barang dan lokasi, dan jumlah aplikasi satu baris
// selalu sama dengan bagian yang sudah ditutupnya.
class Ledger {
    private readonly written = new Map<string, number>();

    constructor(
        readonly db: Database,
        readonly tenantId: string,
        readonly legalEntityId: string,
        private readonly userId: string | null,
        // Presisi jumlah mata uang lokal tenant, untuk membulatkan nilai baris.
        readonly amountDecimals: number,
    ) {}

    nextKey(lineKey: string) {
        const next = (this.written.get(lineKey) ?? 0) + 1;
        this.written.set(lineKey, next);
        return `${lineKey}:${next}`;
    }

    async insert(entry: {
        key: string;
        location: { id: string; operating_unit_id: string };
        itemId: string;
        batchId: string | null;
        expiry: string | null;
        kind: EntryKind;
        postingDate: string;
        quantity: bigint;
        unitCost: bigint | null;
        amount: bigint;
        source: Source;
        sourceLineId: string | null;
        reversedFrom: string | null;
        funding: Funding;
    }): Promise<string> {
        const id = Bun.randomUUIDv7();
        await this.db.insert('gd_tr_kartu_gudang', {
            id,
            tenant_id: this.tenantId,
            legal_entity_id: this.legalEntityId,
            operating_unit_id: entry.location.operating_unit_id,
            lokasi_id: entry.location.id,
            barang_id: entry.itemId,
            batch_id: entry.batchId,
            kedaluwarsa: entry.expiry,
            jenis: entry.kind,
            tanggal_posting: entry.postingDate,
            jumlah: quantityText(entry.quantity),
            sisa: quantityText(entry.quantity),
            harga_satuan:
                entry.unitCost === null ? null : quantityText(entry.unitCost),
            nilai: toNumeric(entry.amount, amountScale),
            sumber_jenis: entry.source.type,
            sumber_id: entry.source.id,
            sumber_baris_id: entry.sourceLineId,
            sumber_nomor: entry.source.number,
            kunci_idempoten: entry.key,
            dibalik_dari: entry.reversedFrom,
            sumber_dana_id: entry.funding.sourceId,
            program_pengadaan_id: entry.funding.programId,
            tahun_anggaran: entry.funding.budgetYear,
            created_by_user_id: this.userId,
            created_at: nowSql(),
        });
        return id;
    }

    // Baris masuk `inboundId` memberi `quantity` kepada baris keluar `outboundId`: sisa keduanya bergerak ke nol.
    async apply(inboundId: string, outboundId: string, quantity: bigint) {
        const amount = quantityText(quantity);
        await this.db.execute(
            'update gd_tr_kartu_gudang set sisa = sisa - $1 where tenant_id = $2 and id = $3',
            [amount, this.tenantId, inboundId],
        );
        await this.db.execute(
            'update gd_tr_kartu_gudang set sisa = sisa + $1 where tenant_id = $2 and id = $3',
            [amount, this.tenantId, outboundId],
        );
        await this.db.insert('gd_tr_kartu_gudang_aplikasi', {
            id: Bun.randomUUIDv7(),
            tenant_id: this.tenantId,
            legal_entity_id: this.legalEntityId,
            entri_masuk_id: inboundId,
            entri_keluar_id: outboundId,
            jumlah: amount,
            created_at: nowSql(),
        });
    }
}

// Mesin posting stok (Item Jnl.-Post Line di BC): satu pintu untuk setiap dokumen yang menggerakkan stok. Berjalan di
// dalam transaksi pemanggil, yang menjaga dokumennya sendiri dari posting ganda; indeks unik kunci idempoten menjadi
// penjaga terakhir. Penolakan dilempar sebagai 422 dengan nama field `<field baris>.<isian>`; tanggal posting di periode
// persediaan yang sudah ditutup ditolak untuk seluruh dokumen (`_form`).
export async function postItemLines(
    db: Database,
    context: PostingContext,
    lines: ItemLine[],
): Promise<void> {
    if (!db.inTransaction)
        throw new Error(
            'postItemLines must run inside the document transaction.',
        );
    if (!lines.length) return;
    const prepared = await prepare(db, context, lines);
    await lockItemLocations(
        db,
        context,
        lines.flatMap((line) =>
            line.kind === 'transfer'
                ? [
                      { itemId: line.itemId, locationId: line.fromLocationId },
                      { itemId: line.itemId, locationId: line.toLocationId },
                  ]
                : [{ itemId: line.itemId, locationId: line.locationId }],
        ),
    );
    await refuseClosedPeriod(db, context, context.postingDate, 'post');
    // Batch baru dicatat lebih dulu dalam urutan tetap. Dua dokumen di lokasi berbeda tidak berbagi kunci barang dan
    // lokasi, jadi tanpa urutan ini keduanya bisa saling menunggu batch baru yang sama.
    const newBatches = prepared
        .flatMap((entry) =>
            entry.kind === 'inbound' && entry.line.batchNumber !== null
                ? [
                      {
                          entry,
                          number: entry.line.batchNumber,
                          order: `${entry.item.id}:${entry.line.batchNumber}`,
                      },
                  ]
                : [],
        )
        .sort((left, right) =>
            left.order < right.order ? -1 : left.order > right.order ? 1 : 0,
        );
    const batches = new Map<
        InboundLine,
        { id: string; expiry: string | null }
    >();
    for (const { entry, number } of newBatches)
        batches.set(
            entry.line,
            await ensureBatch(db, context, entry.line, number, entry.expiry),
        );
    const ledger = new Ledger(
        db,
        context.tenantId,
        context.legalEntityId,
        context.userId,
        await localAmountDecimals(db, context.tenantId),
    );
    for (const entry of prepared) {
        switch (entry.kind) {
            case 'inbound': {
                const { line } = entry;
                const batch = batches.get(line) ?? null;
                await receive(ledger, context, {
                    key: line.key,
                    sourceLineId: line.sourceLineId,
                    itemId: entry.item.id,
                    location: entry.location,
                    quantity: line.quantity,
                    unitCost: line.unitCost,
                    batchId: batch?.id ?? null,
                    expiry: batch?.expiry ?? null,
                    kind: line.entryKind,
                    funding: line.funding ?? noFunding,
                });
                break;
            }
            case 'outbound':
                await issue(ledger, context, {
                    line: entry.line,
                    item: entry.item,
                    location: entry.location,
                    policy: entry.policy,
                    batch: entry.batch,
                    kind: entry.line.entryKind,
                });
                break;
            case 'transfer': {
                const { line } = entry;
                const slices = await issue(ledger, context, {
                    line,
                    item: entry.item,
                    location: entry.from,
                    policy: entry.policy,
                    batch: entry.batch,
                    kind: 'transfer',
                });
                for (const slice of slices)
                    await receive(ledger, context, {
                        key: line.key,
                        sourceLineId: line.sourceLineId,
                        itemId: entry.item.id,
                        location: entry.to,
                        quantity: slice.quantity,
                        unitCost: slice.entry.unitCost,
                        batchId: slice.entry.batchId,
                        expiry: slice.entry.expiry,
                        kind: 'transfer',
                        funding: slice.entry.funding,
                    });
                break;
            }
            default: {
                const unknown: never = entry;
                throw new Error(
                    `Unknown prepared line: ${JSON.stringify(unknown)}`,
                );
            }
        }
    }
}

async function prepare(
    db: Database,
    context: PostingContext,
    lines: ItemLine[],
): Promise<Prepared[]> {
    const { tenantId, legalEntityId, postingDate } = context;
    const items = new Map(
        (
            await db.rows(
                itemSchema,
                `select b.id, b.kode as code, s.kode as unit, b.jenis as type, b.diblokir as blocked,
                        b.tolak_stok_minus as refuse_negative, p.wajib_batch as batch_required,
                        p.wajib_kedaluwarsa as expiry_required, p.tolak_kedaluwarsa as strict_expiry
                 from gd_m_barang b
                 join gd_m_satuan s on s.tenant_id = b.tenant_id and s.id = b.satuan_dasar_id
                 left join gd_m_profil_pelacakan p on p.tenant_id = b.tenant_id and p.id = b.profil_pelacakan_id
                 where b.tenant_id = $1 and b.legal_entity_id = $2 and b.deleted_at is null
                   and b.id in (${placeholders(lines, 3)})
                 for share of b`,
                [tenantId, legalEntityId, ...lines.map((line) => line.itemId)],
            )
        ).map((item) => [item.id, item]),
    );
    const locationIds = lines.flatMap((line) =>
        line.kind === 'transfer'
            ? [line.fromLocationId, line.toLocationId]
            : [line.locationId],
    );
    const locations = new Map(
        (
            await db.rows(
                locationSchema,
                `select l.id, l.operating_unit_id, l.metode_pengambilan as picking, l.cara_mutasi as transfer_mode,
                        u.metode_pengambilan as unit_picking
                 from gd_m_lokasi l
                 left join gd_m_parameter_unit u on u.tenant_id = l.tenant_id
                      and u.legal_entity_id = l.legal_entity_id and u.operating_unit_id = l.operating_unit_id
                 where l.tenant_id = $1 and l.legal_entity_id = $2 and l.deleted_at is null
                   and l.id in (${placeholders(locationIds, 3)})`,
                [tenantId, legalEntityId, ...locationIds],
            )
        ).map((location) => [location.id, location]),
    );
    const legalEntity = await db.one(
        legalEntitySchema,
        `select metode_pengambilan as picking, tolak_stok_minus as refuse_negative, cara_mutasi as transfer_mode
         from gd_m_parameter where tenant_id = $1 and legal_entity_id = $2`,
        [tenantId, legalEntityId],
    );
    if (!legalEntity)
        throw new Error(`Inventory setup is missing for ${legalEntityId}.`);
    const chosenIds = lines.flatMap((line) =>
        line.kind !== 'inbound' && line.batchId !== null ? [line.batchId] : [],
    );
    const chosen = new Map(
        (chosenIds.length
            ? await db.rows(
                  batchSchema,
                  `select id, barang_id as item_id, no_batch as number, kedaluwarsa::text as expiry
                   from gd_m_batch
                   where tenant_id = $1 and legal_entity_id = $2 and id in (${placeholders(chosenIds, 3)})`,
                  [tenantId, legalEntityId, ...chosenIds],
              )
            : []
        ).map((batch) => [batch.id, batch]),
    );
    const policyOf = (item: Item, location: Location, movement: Movement) =>
        resolveStockPolicy(settings(legalEntity, location, item), movement);

    const errors: Record<string, string> = {};
    const prepared: Prepared[] = [];
    for (const line of lines) {
        const item = items.get(line.itemId);
        if (!item) {
            errors[`${line.field}.item_id`] = 'Pilih barang dari daftar.';
            continue;
        }
        // Item Type BC: hanya barang persediaan yang punya kartu gudang. Dokumen yang menerima barang non persediaan
        // dan jasa (penerimaan pembelian) melewatkannya sebelum memanggil mesin ini.
        if (item.type !== 'persediaan')
            errors[`${line.field}.item_id`] =
                `Barang ${item.code} berjenis ${item.type === 'jasa' ? 'jasa' : 'non persediaan'} dan tidak punya stok, jadi tidak bisa dipakai di dokumen stok.`;
        else if (item.blocked)
            errors[`${line.field}.item_id`] =
                `Barang ${item.code} diblokir, jadi stoknya tidak bisa diposting.`;
        if (line.quantity <= 0n)
            errors[`${line.field}.quantity`] = 'Isi jumlah lebih dari 0.';
        switch (line.kind) {
            case 'inbound': {
                const location = locations.get(line.locationId);
                if (!location) {
                    errors[`${line.field}.location_id`] =
                        'Pilih lokasi dari daftar.';
                    break;
                }
                const { tracking } = policyOf(item, location, 'inbound');
                const existing = line.batchNumber
                    ? await db.one(
                          batchSchema,
                          `select id, barang_id as item_id, no_batch as number, kedaluwarsa::text as expiry
                           from gd_m_batch where tenant_id = $1 and barang_id = $2 and no_batch = $3`,
                          [tenantId, item.id, line.batchNumber],
                      )
                    : undefined;
                const expiry = line.expiry ?? existing?.expiry ?? null;
                if (line.expiry !== null && line.batchNumber === null)
                    errors[`${line.field}.batch_number`] =
                        'Isi nomor batch. Tanggal kedaluwarsa dicatat per batch.';
                else if (tracking.batchRequired && line.batchNumber === null)
                    errors[`${line.field}.batch_number`] =
                        'Isi nomor batch. Barang ini wajib dicatat per batch.';
                if (tracking.expiryRequired && expiry === null)
                    errors[`${line.field}.expiry_date`] =
                        'Isi tanggal kedaluwarsa. Barang ini wajib dicatat tanggal kedaluwarsanya.';
                else if (existing && line.expiry !== null)
                    mismatch(errors, line.field, existing, line.expiry);
                if (line.unitCost < 0n)
                    errors[`${line.field}.unit_cost`] =
                        'Isi harga satuan 0 atau lebih.';
                prepared.push({
                    kind: 'inbound',
                    line,
                    item,
                    location,
                    expiry,
                });
                break;
            }
            case 'outbound': {
                const location = locations.get(line.locationId);
                if (!location) {
                    errors[`${line.field}.location_id`] =
                        'Pilih lokasi dari daftar.';
                    break;
                }
                const policy = policyOf(item, location, 'outbound');
                const batch = line.appliesTo
                    ? null
                    : checkChosen(
                          errors,
                          line,
                          item,
                          policy,
                          chosen,
                          postingDate,
                      );
                prepared.push({
                    kind: 'outbound',
                    line,
                    item,
                    location,
                    policy,
                    batch,
                });
                break;
            }
            case 'transfer': {
                const from = locations.get(line.fromLocationId);
                const to = locations.get(line.toLocationId);
                if (!from)
                    errors[`${line.field}.location_id`] =
                        'Pilih lokasi asal dari daftar.';
                if (!to)
                    errors[`${line.field}.to_location_id`] =
                        'Pilih lokasi tujuan dari daftar.';
                else if (line.toLocationId === line.fromLocationId)
                    errors[`${line.field}.to_location_id`] =
                        'Lokasi tujuan harus berbeda dengan lokasi asal.';
                if (!from || !to) break;
                const policy = policyOf(item, from, 'transfer');
                const batch = line.appliesTo
                    ? null
                    : checkChosen(
                          errors,
                          line,
                          item,
                          policy,
                          chosen,
                          postingDate,
                      );
                prepared.push({
                    kind: 'transfer',
                    line,
                    item,
                    from,
                    to,
                    policy,
                    batch,
                });
                break;
            }
            default: {
                const unknown: never = line;
                throw new Error(
                    `Unknown item line: ${JSON.stringify(unknown)}`,
                );
            }
        }
    }
    if (Object.keys(errors).length) validation(errors);
    return prepared;
}

function mismatch(
    errors: Record<string, string>,
    field: string,
    batch: Batch,
    expiry: string,
) {
    if (batch.expiry === expiry) return;
    errors[`${field}.expiry_date`] =
        batch.expiry === null
            ? `Batch ${batch.number} sudah tercatat tanpa tanggal kedaluwarsa. Batch yang sama harus memakai tanggal kedaluwarsa yang sama.`
            : `Batch ${batch.number} sudah tercatat dengan kedaluwarsa ${batch.expiry}. Batch yang sama harus memakai tanggal kedaluwarsa yang sama.`;
}

function checkChosen(
    errors: Record<string, string>,
    line: OutboundLine | TransferLine,
    item: Item,
    policy: StockPolicy,
    chosen: Map<string, Batch>,
    postingDate: string,
): Batch | null {
    const field = `${line.field}.batch_id`;
    const exact = line.kind === 'outbound' && line.exactBatch === true;
    if (line.batchId === null) {
        if (
            !exact &&
            policy.picking === 'manual' &&
            policy.tracking.batchRequired
        )
            errors[field] =
                'Pilih batch yang diambil. Lokasi ini mengambil stok dari batch yang dipilih.';
        return null;
    }
    const batch = chosen.get(line.batchId);
    if (batch?.item_id !== item.id) {
        errors[field] = 'Pilih batch dari daftar.';
        return null;
    }
    if (
        !exact &&
        policy.tracking.strictExpiry &&
        batch.expiry !== null &&
        batch.expiry < postingDate
    )
        errors[field] =
            `Batch ${batch.number} sudah kedaluwarsa sejak ${batch.expiry}, jadi tidak bisa dikeluarkan.`;
    return batch;
}

// Batch baru dicatat saat pertama kali masuk. Dua penerimaan batch yang sama di lokasi berbeda bisa berjalan bersamaan,
// jadi yang kalah membaca batch pemenang dan tetap dibandingkan tanggal kedaluwarsanya.
async function ensureBatch(
    db: Database,
    context: PostingContext,
    line: InboundLine,
    number: string,
    expiry: string | null,
): Promise<{ id: string; expiry: string | null }> {
    await db.execute(
        `insert into gd_m_batch (id, tenant_id, legal_entity_id, barang_id, no_batch, kedaluwarsa, created_at,
                                 created_by_user_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (tenant_id, barang_id, no_batch) do nothing`,
        [
            Bun.randomUUIDv7(),
            context.tenantId,
            context.legalEntityId,
            line.itemId,
            number,
            expiry,
            nowSql(),
            context.userId,
        ],
    );
    const batch = await db.one(
        batchSchema,
        `select id, barang_id as item_id, no_batch as number, kedaluwarsa::text as expiry
         from gd_m_batch where tenant_id = $1 and barang_id = $2 and no_batch = $3`,
        [context.tenantId, line.itemId, number],
    );
    if (!batch) throw new Error(`Batch ${number} was not recorded.`);
    if (expiry !== null) {
        const errors: Record<string, string> = {};
        mismatch(errors, line.field, batch, expiry);
        if (Object.keys(errors).length) validation(errors);
    }
    return batch;
}

// Stok masuk. Bila sebelumnya stok minus diizinkan, kekurangan baris keluar yang masih terbuka di barang dan lokasi
// ini dilunasi lebih dulu, dari yang paling lama; kekurangan yang menunjuk batch lain menunggu batch itu.
async function receive(
    ledger: Ledger,
    context: PostingContext,
    entry: {
        key: string;
        sourceLineId: string | null;
        itemId: string;
        location: Location;
        quantity: bigint;
        unitCost: bigint;
        batchId: string | null;
        expiry: string | null;
        kind: EntryKind;
        funding: Funding;
    },
): Promise<void> {
    const negatives = (
        await ledger.db.rows(
            openSchema,
            `select id, batch_id, kedaluwarsa::text as expiry, (-sisa)::text as open,
                    harga_satuan::text as unit_cost, ${fundingSql}
             from gd_tr_kartu_gudang
             where tenant_id = $1 and legal_entity_id = $2 and barang_id = $3 and lokasi_id = $4 and sisa < 0
               and ${entry.batchId === null ? 'batch_id is null' : '(batch_id is null or batch_id = $5)'}
             order by tanggal_posting, id`,
            [
                context.tenantId,
                context.legalEntityId,
                entry.itemId,
                entry.location.id,
                ...(entry.batchId === null ? [] : [entry.batchId]),
            ],
        )
    ).map(openEntry);
    const id = await ledger.insert({
        key: ledger.nextKey(entry.key),
        location: entry.location,
        itemId: entry.itemId,
        batchId: entry.batchId,
        expiry: entry.expiry,
        kind: entry.kind,
        postingDate: context.postingDate,
        quantity: entry.quantity,
        unitCost: entry.unitCost,
        amount: amountOf(
            [{ quantity: entry.quantity, unitCost: entry.unitCost }],
            ledger.amountDecimals,
        ),
        source: context.source,
        sourceLineId: entry.sourceLineId,
        reversedFrom: null,
        funding: entry.funding,
    });
    for (const slice of allocate(negatives, entry.quantity).slices)
        await ledger.apply(id, slice.entry.id, slice.quantity);
}

// Satu baris kartu gudang per batch. Bila stok minus diizinkan, kekurangannya tetap terbuka pada batch yang dipilih,
// atau tanpa batch, sampai penerimaan berikutnya melunasinya.
async function issue(
    ledger: Ledger,
    context: PostingContext,
    args: {
        line: OutboundLine | TransferLine;
        item: Item;
        location: Location;
        policy: StockPolicy;
        batch: Batch | null;
        kind: EntryKind;
    },
): Promise<Slice[]> {
    const { line, item, location, policy } = args;
    const { appliesTo } = line;
    const plan: Candidates = appliesTo
        ? { batch: { kind: 'any' }, order: 'posting' }
        : line.kind === 'outbound' && line.exactBatch
          ? {
                batch: { kind: 'exactly', batchId: line.batchId },
                order: 'posting',
            }
          : candidates(policy.picking, line.batchId);
    const skipExpired =
        !appliesTo && policy.tracking.strictExpiry && plan.batch.kind === 'any';
    const open = (
        await ledger.db.rows(
            openSchema,
            ...openInbound(context, item.id, location.id, plan, {
                skipExpired,
                appliesTo,
            }),
        )
    ).map(openEntry);
    const { slices, shortfall } = allocate(open, line.quantity);
    if (
        shortfall > 0n &&
        (policy.refuseNegative || (line.kind === 'outbound' && appliesTo))
    )
        await refuseShortage(ledger.db, context, {
            line,
            item,
            locationId: location.id,
            available: open.reduce((sum, entry) => sum + entry.open, 0n),
            skipExpired,
        });
    // Satu baris keluar per batch dan sumber dana, jadi setiap baris keluar membawa sumber dana stok yang diambilnya.
    const groups = new Map<
        string,
        {
            batchId: string | null;
            expiry: string | null;
            funding: Funding;
            slices: Slice[];
            shortfall: bigint;
        }
    >();
    const groupOf = (
        batchId: string | null,
        expiry: string | null,
        funding: Funding,
    ) => {
        const key = JSON.stringify([
            batchId,
            funding.sourceId,
            funding.programId,
            funding.budgetYear,
        ]);
        const group = groups.get(key) ?? {
            batchId,
            expiry,
            funding,
            slices: [],
            shortfall: 0n,
        };
        groups.set(key, group);
        return group;
    };
    for (const slice of slices)
        groupOf(
            slice.entry.batchId,
            slice.entry.expiry,
            slice.entry.funding,
        ).slices.push(slice);
    if (shortfall > 0n) {
        const target =
            plan.batch.kind === 'exactly' ? plan.batch.batchId : null;
        groupOf(
            target,
            target === null ? null : (args.batch?.expiry ?? null),
            noFunding,
        ).shortfall = shortfall;
    }
    for (const group of groups.values()) {
        const taken = group.slices.reduce(
            (sum, slice) => sum + slice.quantity,
            0n,
        );
        const id = await ledger.insert({
            key: ledger.nextKey(line.key),
            location,
            itemId: item.id,
            batchId: group.batchId,
            expiry: group.expiry,
            kind: args.kind,
            postingDate: context.postingDate,
            quantity: -(taken + group.shortfall),
            unitCost: null,
            amount: -amountOf(
                group.slices.map((slice) => ({
                    quantity: slice.quantity,
                    unitCost: slice.entry.unitCost,
                })),
                ledger.amountDecimals,
            ),
            source: context.source,
            sourceLineId: line.sourceLineId,
            reversedFrom: null,
            funding: group.funding,
        });
        for (const slice of group.slices)
            await ledger.apply(slice.entry.id, id, slice.quantity);
    }
    return slices;
}

async function refuseShortage(
    db: Database,
    context: PostingContext,
    args: {
        line: OutboundLine | TransferLine;
        item: Item;
        locationId: string;
        available: bigint;
        skipExpired: boolean;
    },
): Promise<never> {
    const expired =
        args.skipExpired &&
        (await db.one(
            z.object({ id: z.string() }),
            `select id from gd_tr_kartu_gudang
             where tenant_id = $1 and legal_entity_id = $2 and barang_id = $3 and lokasi_id = $4 and sisa > 0
               and kedaluwarsa < $5::date
             limit 1`,
            [
                context.tenantId,
                context.legalEntityId,
                args.item.id,
                args.locationId,
                context.postingDate,
            ],
        )) !== undefined;
    const unit = args.item.unit;
    return validation({
        [`${args.line.field}.quantity`]:
            `Stok ${args.item.code} tidak cukup. Tersedia ${display(args.available, quantityScale)} ${unit}, diminta ${display(args.line.quantity, quantityScale)} ${unit}.` +
            (expired ? ' Stok yang sudah kedaluwarsa tidak dihitung.' : ''),
    });
}

function openInbound(
    context: PostingContext,
    itemId: string,
    locationId: string,
    plan: Candidates,
    only: { skipExpired: boolean; appliesTo: string[] | undefined },
): [string, (string | null)[]] {
    const bindings: (string | null)[] = [
        context.tenantId,
        context.legalEntityId,
        itemId,
        locationId,
    ];
    const bind = (value: string | null) => `$${bindings.push(value)}`;
    let filter = '';
    switch (plan.batch.kind) {
        case 'any':
            break;
        case 'exactly':
            filter =
                plan.batch.batchId === null
                    ? ' and batch_id is null'
                    : ` and batch_id = ${bind(plan.batch.batchId)}`;
            break;
        default: {
            const unknown: never = plan.batch;
            throw new Error(`Unknown batch filter: ${JSON.stringify(unknown)}`);
        }
    }
    if (only.skipExpired)
        filter += ` and (kedaluwarsa is null or kedaluwarsa >= ${bind(context.postingDate)}::date)`;
    if (only.appliesTo)
        filter += only.appliesTo.length
            ? ` and id in (${only.appliesTo.map(bind).join(',')})`
            : ' and false';
    let order: string;
    switch (plan.order) {
        case 'expiry':
            order = 'kedaluwarsa asc nulls last, tanggal_posting, id';
            break;
        case 'posting':
            order = 'tanggal_posting, id';
            break;
        default: {
            const unknown: never = plan.order;
            throw new Error(`Unknown order: ${String(unknown)}`);
        }
    }
    return [
        `select id, batch_id, kedaluwarsa::text as expiry, sisa::text as open, harga_satuan::text as unit_cost,
                ${fundingSql}
         from gd_tr_kartu_gudang
         where tenant_id = $1 and legal_entity_id = $2 and barang_id = $3 and lokasi_id = $4 and sisa > 0${filter}
         order by ${order}`,
        bindings,
    ];
}

// Membatalkan posting satu dokumen sumber tanpa mengubah baris lamanya (Undo di BC). Setiap baris sumber mendapat baris
// pembalik yang menunjuknya, bertanggal sama dengan aslinya. Baris masuk hanya boleh dibalik selama stoknya belum
// tersentuh (sisa = jumlah). Baris keluar dibalik dengan membuka lagi stok yang diambilnya: batch, kedaluwarsa, dan
// harga satuannya sama dengan baris masuk asalnya. Karena baris pembalik bertanggal sama dengan aslinya, posting di
// periode persediaan yang sudah ditutup tidak bisa dibatalkan, sama dengan Undo di BC.
export async function reverseItemEntries(
    db: Database,
    context: { tenantId: string; legalEntityId: string; userId: string | null },
    source: { type: string; id: string },
): Promise<void> {
    if (!db.inTransaction)
        throw new Error(
            'reverseItemEntries must run inside the document transaction.',
        );
    const { tenantId, legalEntityId } = context;
    const scope = `tenant_id = $1 and legal_entity_id = $2 and sumber_jenis = $3 and sumber_id = $4`;
    const parameters = [tenantId, legalEntityId, source.type, source.id];
    const touched = await db.rows(
        z.object({ item_id: z.string(), location_id: z.string() }),
        `select distinct barang_id as item_id, lokasi_id as location_id from gd_tr_kartu_gudang where ${scope}`,
        parameters,
    );
    await lockItemLocations(
        db,
        context,
        touched.map((pair) => ({
            itemId: pair.item_id,
            locationId: pair.location_id,
        })),
    );
    const entries = await db.rows(
        entrySchema,
        `select id, operating_unit_id, lokasi_id as location_id, barang_id as item_id, batch_id,
                kedaluwarsa::text as expiry, jenis as kind, tanggal_posting::text as posting_date,
                jumlah::text as quantity, sisa::text as open, harga_satuan::text as unit_cost, nilai::text as amount,
                sumber_jenis as source_type, sumber_id as source_id, sumber_baris_id as source_line_id,
                sumber_nomor as source_number, ${fundingSql}
         from gd_tr_kartu_gudang where ${scope} and dibalik_dari is null
         order by id`,
        parameters,
    );
    if (!entries.length) return;
    const reversed = await db.one(
        z.object({ id: z.string() }),
        `select id from gd_tr_kartu_gudang where ${scope} and dibalik_dari is not null limit 1`,
        parameters,
    );
    if (reversed)
        validation({ _form: 'Posting dokumen ini sudah dibatalkan.' });
    await refuseClosedPeriod(
        db,
        context,
        entries
            .map((entry) => entry.posting_date)
            .reduce((left, right) => (right < left ? right : left)),
        'reverse',
    );
    if (
        entries.some(
            (entry) =>
                quantityOf(entry.quantity) > 0n &&
                quantityOf(entry.open) !== quantityOf(entry.quantity),
        )
    )
        validation({
            _form: 'Stok yang masuk lewat dokumen ini sudah dipakai, jadi postingnya tidak bisa dibatalkan.',
        });
    const ledger = new Ledger(
        db,
        tenantId,
        legalEntityId,
        context.userId,
        await localAmountDecimals(db, tenantId),
    );
    for (const entry of entries) {
        const quantity = quantityOf(entry.quantity);
        const reversal = {
            location: {
                id: entry.location_id,
                operating_unit_id: entry.operating_unit_id,
            },
            itemId: entry.item_id,
            kind: entry.kind,
            postingDate: entry.posting_date,
            source: {
                type: entry.source_type,
                id: entry.source_id,
                number: entry.source_number,
            },
            sourceLineId: entry.source_line_id,
            reversedFrom: entry.id,
        };
        const key = `reverse:${entry.id}`;
        if (quantity > 0n) {
            const id = await ledger.insert({
                ...reversal,
                key: ledger.nextKey(key),
                batchId: entry.batch_id,
                expiry: entry.expiry,
                quantity: -quantity,
                unitCost: null,
                amount: -fromNumeric(entry.amount, amountScale),
                funding: fundingOf(entry),
            });
            await ledger.apply(entry.id, id, quantity);
            continue;
        }
        const taken = await db.rows(
            z.object({
                quantity: z.string(),
                batch_id: z.string().nullable(),
                expiry: z.string().nullable(),
                unit_cost: z.string(),
                ...fundingColumns,
            }),
            `select a.jumlah::text as quantity, i.batch_id, i.kedaluwarsa::text as expiry,
                    i.harga_satuan::text as unit_cost, i.sumber_dana_id as funding_source_id,
                    i.program_pengadaan_id as program_id, i.tahun_anggaran as budget_year
             from gd_tr_kartu_gudang_aplikasi a
             join gd_tr_kartu_gudang i on i.tenant_id = a.tenant_id and i.id = a.entri_masuk_id
             where a.tenant_id = $1 and a.entri_keluar_id = $2
             order by a.id`,
            [tenantId, entry.id],
        );
        for (const part of taken) {
            const partQuantity = quantityOf(part.quantity);
            const unitCost = quantityOf(part.unit_cost);
            await ledger.insert({
                ...reversal,
                key: ledger.nextKey(key),
                batchId: part.batch_id,
                expiry: part.expiry,
                quantity: partQuantity,
                unitCost,
                amount: amountOf(
                    [{ quantity: partQuantity, unitCost }],
                    ledger.amountDecimals,
                ),
                funding: fundingOf(part),
            });
        }
        const unapplied = -quantityOf(entry.open);
        if (unapplied > 0n) {
            const id = await ledger.insert({
                ...reversal,
                key: ledger.nextKey(key),
                batchId: entry.batch_id,
                expiry: entry.expiry,
                quantity: unapplied,
                unitCost: 0n,
                amount: 0n,
                funding: fundingOf(entry),
            });
            await ledger.apply(id, entry.id, unapplied);
        }
    }
}
