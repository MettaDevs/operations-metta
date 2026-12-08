-- Tambah source_field 'plan' (kolom Rencana / CarePlan) dan seed frasa Rencana (Procedure < 71388002)
-- ke sim_ref_snomed_domain_glossary agar kolom Rencana langsung menampilkan chip SNOMED CT.

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    DROP CONSTRAINT IF EXISTS sim_tr_pemeriksaan_domain_snomed_source_field_check;

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    ADD CONSTRAINT sim_tr_pemeriksaan_domain_snomed_source_field_check
    CHECK (source_field IN ('history_present', 'history_past', 'history_family', 'education', 'plan', 'allergy_other'));

INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority)
VALUES
    ('education', 'rencana imunisasi', 'Rencana imunisasi', '33879002', 'present', 198),
    ('education', 'rencana rujukan', 'Rencana rujukan', '3457005', 'present', 198),
    ('education', 'cek golongan darah', 'Cek golongan darah', '44608003', 'present', 195),
    ('education', 'cek golda', 'Cek golongan darah', '44608003', 'present', 195),
    ('education', 'cek gula darah', 'Cek gula darah', '36048009', 'present', 195),
    ('education', 'cek kolesterol', 'Cek kolesterol', '77068002', 'present', 195),
    ('education', 'cek laboratorium', 'Cek laboratorium', '15220000', 'present', 195),
    ('education', 'cek lab', 'Cek laboratorium', '15220000', 'present', 190),
    ('education', 'rencana kb', 'Rencana KB', '389095005', 'present', 195),
    ('education', 'rencana cabut gigi', 'Rencana cabut gigi', '55162003', 'present', 195),
    ('education', 'rencana rawat luka', 'Rencana rawat luka', '225358003', 'present', 195)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;
