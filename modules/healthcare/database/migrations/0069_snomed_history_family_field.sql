-- Tambah source_field 'history_family' (FamilyMemberHistory SATUSEHAT) pada penyimpanan SNOMED CT domain.

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    DROP CONSTRAINT IF EXISTS sim_tr_pemeriksaan_domain_snomed_source_field_check;

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    ADD CONSTRAINT sim_tr_pemeriksaan_domain_snomed_source_field_check
    CHECK (source_field IN ('history_present', 'history_past', 'history_family', 'education', 'allergy_other'));
