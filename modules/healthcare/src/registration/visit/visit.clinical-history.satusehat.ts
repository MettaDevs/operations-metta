import {
    clinicalHistorySourceSchema,
    type ReadSatusehatClinicalHistory,
} from '@core/foundation/satusehat/index.ts';

export const readSatusehatClinicalHistory: ReadSatusehatClinicalHistory = (
    db,
    scope,
    visitId,
) =>
    db.rows(
        clinicalHistorySourceSchema,
        `select d.id as destination_id, e.id as examination_id, e.dokter_id as doctor_id,
                to_char(d.selesai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at,
                coalesce(s.perilaku = 'rujuk_internal', false) as internal_referral,
                coalesce(s.perilaku = 'rujuk_eksternal', false) as external_referral,
                d.rujuk_eksternal_tujuan as referral_destination,
                d.rujuk_eksternal_poli as referral_specialty,
                d.rujuk_eksternal_alasan as referral_reason,
                d.catatan_rujukan as referral_note,
                case when p.id is not null then json_build_object(
                    'local_code', p.kode, 'local_name', p.nama, 'snomed_code', p.kode_snomed
                ) end as prognosis,
                case when k.id is not null then json_build_object(
                    'local_code', k.kode, 'local_name', k.nama, 'snomed_code', k.kode_snomed
                ) end as discharge,
                d.kontrol_ulang as follow_up, d.tanggal_kontrol::text as follow_up_date,
                coalesce((
                    select json_agg(json_build_object(
                        'source_field', row.source_field,
                        'code', row.snomed_code,
                        'display', row.snomed_display,
                        'assertion', row.assertion,
                        'text', row.source_span
                    ) order by row.sort_order)
                    from (
                        select distinct on (ds.source_field, ds.snomed_code)
                               ds.source_field, ds.snomed_code, ds.snomed_display,
                               ds.assertion, ds.source_span, ds.sort_order
                        from sim_tr_pemeriksaan_riwayat_penyakit rp
                        join sim_tr_pemeriksaan_domain_snomed ds
                          on ds.tenant_id = e.tenant_id and ds.pemeriksaan_id = e.id
                        where rp.tenant_id = e.tenant_id and rp.pemeriksaan_id = e.id
                          and not rp.tidak_ada
                          and ds.domain = 'personal_history'
                          and ds.source_field in ('history_past', 'history_present')
                          and ds.status = 'matched'
                          and ds.assertion in ('present', 'resolved')
                          and ds.method in ('manual_clinician', 'exact_term_gate')
                          and ds.snomed_code ~ '^[0-9]{6,18}$'
                          and btrim(ds.snomed_display) <> ''
                          and coalesce(btrim(case ds.source_field
                              when 'history_past' then rp.riwayat_dahulu
                              else rp.riwayat_sekarang end), '') <> ''
                        order by ds.source_field, ds.snomed_code, ds.sort_order
                    ) row
                ), '[]'::json) as illnesses
         from sim_tr_registrasi r
         join sim_tr_registrasi_tujuan d
           on d.tenant_id = r.tenant_id and d.registrasi_id = r.id
          and d.deleted_at is null and d.status = 'selesai'
         join sim_m_section sec
           on sec.tenant_id = d.tenant_id and sec.id = d.section_id
          and sec.jenis = 'rawat_jalan'
         left join sim_tr_pemeriksaan e
           on e.tenant_id = d.tenant_id and e.tujuan_id = d.id
          and e.registrasi_id = r.id and e.deleted_at is null
         left join sim_m_status_pulang s
           on s.tenant_id = d.tenant_id and s.id = d.status_pulang_id
         left join sim_m_prognosa p
           on p.tenant_id = e.tenant_id and p.id = e.prognosa_id
         left join sim_m_keadaan_pulang k
           on k.tenant_id = d.tenant_id and k.id = d.keadaan_pulang_id
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
           and r.deleted_at is null and r.status = 'selesai'
         order by d.selesai_periksa_pada desc nulls last, d.urutan desc, d.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
