import { z } from 'zod';
import type { Scope } from '@core/foundation/satusehat/index.ts';
import { isoSql, type Database } from '@core/platform/database/index.ts';

export const satusehatImmunizationSchema = z.object({
    id: z.uuid(),
    examination_id: z.uuid(),
    patient_id: z.uuid(),
    vaccine_id: z.uuid().nullable(),
    vaccine_code: z.string().nullable(),
    vaccine_name: z.string(),
    status: z.enum(['completed', 'not-done']),
    status_reason: z.string().nullable(),
    primary_source: z.boolean(),
    report_origin: z.enum(['provider', 'record', 'recall']).nullable(),
    occurrence_at: z.iso.datetime(),
    recorded_at: z.iso.datetime().nullable(),
    dose_number: z.number().int().nullable(),
    dose_quantity: z.number().nullable(),
    dose_unit: z.string().nullable(),
    route_code: z.string().nullable(),
    site: z.string().nullable(),
    lot_number: z.string().nullable(),
    expiration_date: z.string().nullable(),
    program_reason: z.string().nullable(),
    kfa_code: z.string().nullable(),
    cvx_group_code: z.string().nullable(),
    cvx_code: z.string().nullable(),
    section_id: z.uuid(),
    room_id: z.uuid().nullable(),
    performer_id: z.uuid().nullable(),
    has_aefi: z.boolean(),
    aefi_symptoms: z.string().nullable(),
    aefi_at: z.iso.datetime().nullable(),
    notes: z.string().nullable(),
});

export type SatusehatImmunization = z.output<
    typeof satusehatImmunizationSchema
>;

export type ReadSatusehatImmunizations = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<SatusehatImmunization[]>;

export const readSatusehatImmunizations: ReadSatusehatImmunizations = (
    db,
    scope,
    visitId,
) =>
    db.rows(
        satusehatImmunizationSchema,
        `select i.id, i.pemeriksaan_id as examination_id, i.pasien_id as patient_id,
                i.vaksin_id as vaccine_id, v.kode as vaccine_code,
                coalesce(i.nama_vaksin, v.nama, '') as vaccine_name,
                i.status, i.status_reason, i.primary_source, i.report_origin,
                ${isoSql('i.tanggal_pemberian')} as occurrence_at,
                ${isoSql('i.created_at')} as recorded_at,
                i.nomor_dosis as dose_number,
                i.dosis_jumlah::float8 as dose_quantity,
                i.dosis_satuan as dose_unit,
                i.rute_kode as route_code,
                i.lokasi_suntik as site,
                coalesce(i.no_batch, bt.no_batch) as lot_number,
                coalesce(i.tanggal_kedaluwarsa, bt.kedaluwarsa)::text as expiration_date,
                i.alasan_program as program_reason,
                coalesce(i.kode_kfa, b.kode_kfa) as kfa_code,
                coalesce(i.kode_cvx_group, v.kode_cvx_group) as cvx_group_code,
                coalesce(i.kode_cvx, v.kode_cvx) as cvx_code,
                d.section_id,
                d.ruangan_id as room_id,
                i.pelaksana_nakes_id as performer_id,
                i.ada_kipi as has_aefi,
                i.gejala_kipi as aefi_symptoms,
                ${isoSql('i.tanggal_kipi')} as aefi_at,
                i.catatan as notes
         from sim_tr_registrasi r
         join sim_tr_pemeriksaan e
           on e.tenant_id = r.tenant_id and e.registrasi_id = r.id and e.deleted_at is null
         join sim_tr_registrasi_tujuan d
           on d.tenant_id = e.tenant_id and d.id = e.tujuan_id and d.deleted_at is null
         join sim_tr_imunisasi i
           on i.tenant_id = e.tenant_id and i.pemeriksaan_id = e.id and i.deleted_at is null
         left join sim_m_vaksin v on v.tenant_id = i.tenant_id and v.id = i.vaksin_id
         left join gd_m_barang b
           on b.tenant_id = i.tenant_id and b.legal_entity_id = i.legal_entity_id and b.id = i.barang_id
         left join gd_m_batch bt
           on bt.tenant_id = i.tenant_id and bt.legal_entity_id = i.legal_entity_id and bt.id = i.batch_id
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
           and r.deleted_at is null
         order by i.tanggal_pemberian, i.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
