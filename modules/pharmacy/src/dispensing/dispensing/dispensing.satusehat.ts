import { z } from 'zod';
import {
    fromNumeric,
    issuedSlices,
    quantityScale,
} from '@core/foundation/inventory/index.ts';
import type { Scope } from '@core/foundation/satusehat/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import { moduleId } from '../../module.ts';

const dispenseLineSchema = z.object({
    id: z.uuid(),
    lineId: z.uuid(),
    item: z.object({
        id: z.uuid(),
        number: z.string(),
        kfa: z.string().nullable(),
    }),
    unit: z.object({
        name: z.string(),
        system: z.string().nullable(),
        code: z.string().nullable(),
    }),
    quantity: z.string(),
    baseQuantity: z.string(),
    substituted: z.boolean(),
});

export async function readSatusehatDispenses(
    db: Database,
    scope: Scope,
    visitId: string,
) {
    const installation = await db.one(
        z.object({ installed: z.boolean() }),
        `select true as installed from core_module_installations
         where tenant_id = $1 and module_id = $2 and status = 'installed'`,
        [scope.tenantId, moduleId],
    );
    if (!installation) return [];

    const dispenses = await db.rows(
        z.object({
            id: z.uuid(),
            receivedByPatient: z.boolean().nullable(),
            recipientName: z.string().nullable(),
            preparedAt: z.string().nullable(),
            handedOverAt: z.string().nullable(),
            lines: z.array(dispenseLineSchema),
        }),
        `select h.id,
                h.diterima_pasien as "receivedByPatient", h.nama_penerima as "recipientName",
                to_char(h.disiapkan_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "preparedAt",
                to_char(h.diserahkan_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "handedOverAt",
                coalesce((
                  select json_agg(json_build_object(
                    'id', d.id, 'lineId', rd.baris_sumber_id,
                    'item', json_build_object('id', b.id, 'number', b.kode, 'kfa', b.kode_kfa),
                    'unit', json_build_object('name', u.nama, 'system', u.sistem_kode_satusehat, 'code', u.kode_satusehat),
                    'quantity', trim_scale(d.jumlah)::text,
                    'baseQuantity', trim_scale(d.jumlah * d.konversi)::text,
                    'substituted', d.barang_resep_id is not null
                  ) order by d.urutan, d.id)
                  from bill_farmasi_detail d
                  join far_tr_resep_detail rd on rd.tenant_id = d.tenant_id
                    and rd.legal_entity_id = d.legal_entity_id and rd.id = d.resep_detail_id
                  join gd_m_barang b on b.tenant_id = d.tenant_id
                    and b.legal_entity_id = d.legal_entity_id and b.id = d.barang_id
                  join gd_m_satuan u on u.tenant_id = d.tenant_id
                    and u.legal_entity_id = d.legal_entity_id and u.id = d.satuan_id
                  where d.tenant_id = h.tenant_id and d.legal_entity_id = h.legal_entity_id
                    and d.bill_farmasi_id = h.id and d.deleted_at is null and d.jumlah > 0
                ), '[]'::json) as lines
         from far_tr_resep r
         join bill_farmasi h on h.tenant_id = r.tenant_id
           and h.legal_entity_id = r.legal_entity_id and h.resep_id = r.id
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.kunjungan_id = $3
           and r.deleted_at is null and h.deleted_at is null and h.status = 'diserahkan'
         order by h.diserahkan_pada, h.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );

    const output = [];
    for (const { id, lines, ...dispense } of dispenses) {
        if (!lines.length) continue;
        const slices = await issuedSlices(db, scope, {
            type: 'bill_farmasi',
            id,
        });
        output.push({
            id,
            ...dispense,
            lines: lines.map(({ id: lineId, baseQuantity, ...line }) => {
                const issued = slices.filter(
                    (slice) => slice.sourceLineId === lineId,
                );
                const stockQuantity = issued.reduce(
                    (sum, slice) => sum + slice.quantity,
                    0n,
                );
                const batches = new Map(
                    issued.map(({ batch }) => [
                        batch
                            ? JSON.stringify([batch.number, batch.expiry])
                            : '',
                        batch,
                    ]),
                );
                const [batch] = batches.values();
                return {
                    ...line,
                    stockRecorded:
                        stockQuantity ===
                        fromNumeric(baseQuantity, quantityScale),
                    batchCount: batches.size,
                    batch:
                        batches.size === 1 && batch
                            ? { number: batch.number, expiry: batch.expiry }
                            : null,
                };
            }),
        });
    }
    return output;
}
