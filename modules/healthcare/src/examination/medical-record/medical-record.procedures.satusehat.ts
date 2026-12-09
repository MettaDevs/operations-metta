import {
    educationProcedureSourceSchema,
    performedProcedureSourceSchema,
    type ReadSatusehatProcedures,
} from '@core/foundation/satusehat/index.ts';

export const readSatusehatProcedures: ReadSatusehatProcedures = async (
    db,
    scope,
    visitId,
) => {
    const performed = await db.rows(
        performedProcedureSourceSchema,
        `select pt.id, btrim(m.kode_icd9cm) as code, m.nama as name,
                coalesce(pt.dokter_id, e.dokter_id) as doctor_id,
                pt.diagnosa_id as diagnosis_id,
                to_char(d.mulai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as started_at,
                to_char(d.selesai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ended_at,
                to_char(r.selesai_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at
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
         join sim_tr_pemeriksaan_tindakan pt
           on pt.tenant_id = e.tenant_id and pt.pemeriksaan_id = e.id
          and pt.deleted_at is null
         join sim_m_tindakan m
           on m.tenant_id = pt.tenant_id and m.id = pt.tindakan_id
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
           and r.deleted_at is null and r.status = 'selesai'
           and nullif(btrim(m.kode_icd9cm), '') is not null
         order by d.urutan, e.id, pt.urutan, pt.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );

    const educations = await db.rows(
        educationProcedureSourceSchema,
        `select row.examination_id, row.snomed_code as code, row.snomed_display as display,
                row.source_span as text, row.doctor_id,
                row.started_at, row.ended_at, row.finished_at
         from (
             select distinct on (e.id, ds.snomed_code)
                    e.id as examination_id, ds.snomed_code, ds.snomed_display,
                    ds.source_span, ds.sort_order, e.dokter_id as doctor_id,
                    to_char(d.mulai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as started_at,
                    to_char(d.selesai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ended_at,
                    to_char(r.selesai_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at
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
             join sim_tr_pemeriksaan_domain_snomed ds
               on ds.tenant_id = e.tenant_id and ds.pemeriksaan_id = e.id
             where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
               and r.deleted_at is null and r.status = 'selesai'
               and coalesce(btrim(l.edukasi), '') <> ''
               and ds.domain = 'education'
               and ds.source_field = 'education'
               and ds.status = 'matched'
               and ds.assertion = 'present'
               and ds.method in ('manual_clinician', 'exact_term_gate')
               and ds.snomed_code ~ '^[0-9]{6,18}$'
               and btrim(ds.snomed_display) <> ''
             order by e.id, ds.snomed_code, ds.sort_order
         ) row
         order by row.examination_id, row.sort_order`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );

    return { performed, educations };
};
