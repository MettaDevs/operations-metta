import { z } from 'zod';
import type { Scope } from '@core/foundation/satusehat/index.ts';
import type { Database } from '@core/platform/database/index.ts';

const unitSchema = z.object({
    name: z.string(),
    system: z.string().nullable(),
    code: z.string().nullable(),
});

const prescriptionLineSchema = z.object({
    prescriptionId: z.uuid(),
    lineId: z.uuid(),
    number: z.string(),
    order: z.number(),
    compound: z.number().nullable(),
    authoredAt: z.string().nullable(),
    doctorId: z.uuid().nullable(),
    pharmacistId: z.uuid().nullable(),
    reviewerId: z.uuid().nullable(),
    item: z
        .object({
            id: z.uuid(),
            number: z.string(),
            kfa: z.string().nullable(),
        })
        .nullable(),
    quantity: z.string().nullable(),
    unit: unitSchema.nullable(),
    dose: z.string().nullable(),
    doseUnit: unitSchema.nullable(),
    frequency: z.number().nullable(),
    duration: z.number().nullable(),
    route: z.object({ code: z.string(), name: z.string() }).nullable(),
    timingEvent: z.string().nullable(),
    instruction: z.string().nullable(),
    signa: z.string().nullable(),
    note: z.string().nullable(),
    prescriptionNote: z.string().nullable(),
});

export function readSatusehatPrescriptions(
    db: Database,
    scope: Scope,
    visitId: string,
) {
    return db.rows(
        prescriptionLineSchema,
        `select r.id as "prescriptionId", d.id as "lineId", r.nomor as number, d.urutan as "order", d.racikan_ke as compound,
                to_char(r.dikirim_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "authoredAt",
                r.dokter_id as "doctorId", r.apoteker_nakes_id as "pharmacistId",
                r.pengkaji_nakes_id as "reviewerId",
                case when b.id is not null then
                    json_build_object('id', b.id, 'number', b.kode, 'kfa', b.kode_kfa)
                end as item,
                trim_scale(d.jumlah)::text as quantity,
                case when u.id is not null then
                    json_build_object('name', u.nama, 'system', u.sistem_kode_satusehat, 'code', u.kode_satusehat)
                end as unit,
                trim_scale(d.dosis)::text as dose,
                case when du.id is not null then
                    json_build_object('name', du.nama, 'system', du.sistem_kode_satusehat, 'code', du.kode_satusehat)
                end as "doseUnit",
                d.frekuensi as frequency, d.lama_hari as duration,
                case when ro.id is not null then json_build_object('code', ro.kode, 'name', ro.nama) end as route,
                a.kode_satusehat as "timingEvent", a.nama as instruction, d.signa,
                d.keterangan as note, r.catatan as "prescriptionNote"
         from sim_tr_resep r
         join sim_tr_pemeriksaan e on e.tenant_id = r.tenant_id and e.id = r.pemeriksaan_id
         join sim_tr_registrasi g on g.tenant_id = e.tenant_id and g.id = e.registrasi_id
         join sim_tr_resep_detail d on d.tenant_id = r.tenant_id and d.resep_id = r.id
         left join gd_m_barang b on b.tenant_id = d.tenant_id and b.legal_entity_id = g.legal_entity_id and b.id = d.obat_id
         left join gd_m_satuan u on u.tenant_id = d.tenant_id and u.legal_entity_id = g.legal_entity_id and u.id = d.satuan_id
         left join gd_m_satuan du on du.tenant_id = d.tenant_id and du.legal_entity_id = g.legal_entity_id and du.id = d.dosis_satuan_id
         left join sim_m_aturan_pakai a on a.tenant_id = d.tenant_id and a.id = d.aturan_pakai_id
         left join sim_m_rute_obat ro on ro.tenant_id = d.tenant_id and ro.id = d.rute_id
         where r.tenant_id = $1 and g.legal_entity_id = $2 and g.id = $3
           and r.status = 'dikirim'
           and r.deleted_at is null and e.deleted_at is null and g.deleted_at is null and d.deleted_at is null
         order by r.dikirim_pada, r.id, d.urutan, d.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
}
