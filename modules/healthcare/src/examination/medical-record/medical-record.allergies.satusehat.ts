import {
    satusehatAllergySchema,
    type ReadSatusehatAllergies,
} from '@core/foundation/satusehat/index.ts';
import { isoSql } from '@core/platform/database/index.ts';

export const readSatusehatAllergies: ReadSatusehatAllergies = (
    db,
    scope,
    visitId,
) =>
    db.rows(
        satusehatAllergySchema,
        `select a.id, a.status, b.nama as drug_name, b.kode_kfa as kfa_code,
                ${isoSql('a.dicatat_pada')} as recorded_at, a.dicatat_oleh_nakes_id as recorder_id,
                a.reaksi as reaction, code.code as reaction_code, code.display as reaction_display
         from sim_tr_registrasi r
         join sim_tr_pemeriksaan e on e.tenant_id = r.tenant_id and e.registrasi_id = r.id and e.deleted_at is null
         join sim_m_pasien_alergi a on a.tenant_id = e.tenant_id and a.pemeriksaan_id = e.id and a.pasien_id = r.pasien_id
         left join gd_m_barang b on b.tenant_id = a.tenant_id and b.id = a.obat_id
         left join lateral (
             select min(s.snomed_code) as code, min(s.snomed_display) as display
             from sim_tr_pemeriksaan_domain_snomed s
             where s.tenant_id = e.tenant_id and s.pemeriksaan_id = e.id
               and s.domain = 'allergy_reaction' and s.source_field = 'allergy_reaction'
               and s.status = 'matched' and s.assertion = 'present'
               and s.method in ('manual_clinician', 'exact_term_gate')
               and lower(btrim(s.source_span)) = lower(btrim(a.reaksi))
             having count(distinct s.snomed_code) = 1
         ) code on true
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
           and r.deleted_at is null and a.deleted_at is null
           and a.kategori = 'obat' and a.obat_id is not null
         order by a.dicatat_pada, a.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
