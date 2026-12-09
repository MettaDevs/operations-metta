import {
    carePlanSourceSchema,
    type ReadSatusehatCarePlans,
} from '@core/foundation/satusehat/index.ts';

export const readSatusehatCarePlans: ReadSatusehatCarePlans = (
    db,
    scope,
    visitId,
) =>
    db.rows(
        carePlanSourceSchema,
        `select e.id as examination_id,
                nullif(btrim(l.rencana), '') as plan,
                nullif(btrim(l.tindakan_keperawatan), '') as nursing_actions,
                nullif(btrim(l.deskripsi_askep), '') as nursing_care_description,
                e.dokter_id as doctor_id,
                e.perawat_id as nurse_id,
                to_char(
                    coalesce(l.updated_at, e.updated_at, d.selesai_periksa_pada, r.selesai_pada, e.created_at),
                    'YYYY-MM-DD"T"HH24:MI:SS"Z"'
                ) as created_at
         from sim_tr_registrasi r
         join sim_tr_registrasi_tujuan d
           on d.tenant_id = r.tenant_id and d.registrasi_id = r.id
          and d.deleted_at is null and d.status = 'selesai'
         join sim_m_section sec
           on sec.tenant_id = d.tenant_id and sec.id = d.section_id
          and sec.jenis = 'rawat_jalan'
         join sim_tr_pemeriksaan e
           on e.tenant_id = d.tenant_id and e.tujuan_id = d.id
          and e.registrasi_id = r.id and e.deleted_at is null
         join sim_tr_pemeriksaan_lainnya l
           on l.tenant_id = e.tenant_id and l.pemeriksaan_id = e.id
          and l.deleted_at is null
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
           and r.deleted_at is null and r.status = 'selesai'
           and (
               nullif(btrim(l.rencana), '') is not null
               or nullif(btrim(l.tindakan_keperawatan), '') is not null
               or nullif(btrim(l.deskripsi_askep), '') is not null
           )
         order by d.urutan, e.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
