import { z } from 'zod';
import type {
    PaymentCheck,
    PaymentHolds,
} from '@core/foundation/billing/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import { publishEvent } from '@core/platform/events/index.ts';
import { chargesReplaced } from '../../examination/medical-record/charges.events.ts';
import { readLabPolicy } from '../parameter/lab-parameter.service.ts';

const headerSchema = z.object({
    order_id: z.string(),
    visit_id: z.string(),
    registration_number: z.string(),
    legal_entity_id: z.string(),
    operating_unit_id: z.string().nullable(),
});

const lineSchema = z.object({
    line_id: z.string(),
    procedure_id: z.string(),
    procedure_code: z.string(),
    procedure_name: z.string(),
    service_group_id: z.string().nullable(),
    service_group_name: z.string().nullable(),
    service_group_order: z.number().nullable(),
    category_name: z.string().nullable(),
    quantity: z.string(),
    tariff: z.string(),
    doctor_id: z.string().nullable(),
    doctor_name: z.string().nullable(),
    section_id: z.string(),
    section_name: z.string(),
    date: z.string(),
    components: z.array(
        z.object({ charge_component_id: z.string(), value: z.string() }),
    ),
});

export async function publishLabOrderCharges(
    db: Database,
    tenantId: string,
    orderId: string,
): Promise<void> {
    const header = await db.one(
        headerSchema,
        `select o.id as order_id, r.id as visit_id, r.no_reg as registration_number,
                o.legal_entity_id, o.operating_unit_id
         from sim_tr_lab_order o
         join sim_tr_registrasi r on r.tenant_id = o.tenant_id and r.id = o.registrasi_id
         where o.tenant_id = $1 and o.id = $2`,
        [tenantId, orderId],
    );
    if (!header) throw new Error(`Order lab ${orderId} tidak ada.`);

    const lines = await db.rows(
        lineSchema,
        `select i.id as line_id, m.id as procedure_id, m.kode as procedure_code, m.nama as procedure_name,
                g.id as service_group_id, g.nama as service_group_name, g.urutan as service_group_order,
                k.nama as category_name, '1'::text as quantity,
                trim_scale(i.tarif)::text as tariff, o.peminta_nakes_id as doctor_id, dp.name as doctor_name,
                s.id as section_id, s.nama as section_name, o.tanggal::text as date,
                coalesce((select json_agg(json_build_object('charge_component_id', c.komponen_biaya_id,
                                                            'value', trim_scale(c.harga)::text)
                                          order by c.komponen_biaya_id)
                          from sim_tr_lab_order_item_komponen c
                          where c.tenant_id = i.tenant_id and c.lab_order_item_id = i.id
                            and c.deleted_at is null), '[]'::json) as components
         from sim_tr_lab_order_item i
         join sim_tr_lab_order o on o.tenant_id = i.tenant_id and o.id = i.lab_order_id
         join sim_m_section s on s.tenant_id = o.tenant_id and s.id = o.section_id
         join sim_m_tindakan m on m.tenant_id = i.tenant_id and m.id = i.tindakan_id
         left join sim_m_tindakan_kelompok g on g.tenant_id = m.tenant_id and g.id = m.kelompok_id
         left join sim_m_tindakan_kategori k on k.tenant_id = m.tenant_id and k.id = m.kategori_id
         left join sim_m_nakes n on n.tenant_id = o.tenant_id and n.id = o.peminta_nakes_id
         left join parties dp on dp.id = n.party_id
         where i.tenant_id = $1 and i.lab_order_id = $2
           and i.deleted_at is null and i.status = 'aktif'
           and o.status <> 'batal' and o.deleted_at is null
         order by i.urutan, i.id`,
        [tenantId, orderId],
    );

    await publishEvent(db, {
        type: chargesReplaced,
        tenantId,
        legalEntityId: header.legal_entity_id,
        ...(header.operating_unit_id
            ? { orgUnitId: header.operating_unit_id }
            : {}),
        data: {
            examination_id: header.order_id,
            visit_id: header.visit_id,
            registration_number: header.registration_number,
            lines,
        },
    });
}

export const waitingLabOrderRefusal: PaymentCheck = async (db, visit) => {
    const policy = await readLabPolicy(db, visit.tenantId);
    if (!policy.holdCashierUntilComplete) return null;
    const pending = await db.one(
        z.object({ count: z.number() }),
        `select count(*)::int as count from sim_tr_lab_order
         where tenant_id = $1 and registrasi_id = $2
           and status in ('menunggu', 'diproses') and deleted_at is null`,
        [visit.tenantId, visit.visitId],
    );
    if (pending && pending.count > 0)
        return `${pending.count} pemeriksaan laboratorium masih menunggu hasil.`;
    return null;
};

export const waitingLabOrderHolds: PaymentHolds = async (db, visits) => {
    const map = new Map<string, string>();
    const policy = await readLabPolicy(db, visits.tenantId);
    if (!policy.holdCashierUntilComplete || visits.visitIds.length === 0)
        return map;
    const rows = await db.rows(
        z.object({ visit_id: z.string(), count: z.number() }),
        `select registrasi_id as visit_id, count(*)::int as count
         from sim_tr_lab_order
         where tenant_id = $1 and registrasi_id = any($2::uuid[])
           and status in ('menunggu', 'diproses') and deleted_at is null
         group by registrasi_id`,
        [visits.tenantId, `{${visits.visitIds.join(',')}}`],
    );
    for (const row of rows)
        map.set(row.visit_id, `${row.count} pemeriksaan lab berjalan`);
    return map;
};
