-- 0074_satusehat_poin2_codes_and_body_structure.sql
-- Poin 2 SATUSEHAT:
-- 1) Katalog SNOMED CT Body structure (< 123037004) di database referensi bersama.
-- 2) Perluas domain SNOMED untuk 'body_structure' (lokasi nyeri & anatomi) dan 'allergy_reaction' (manifestasi reaksi alergi).
-- 3) Tambah kode SNOMED CT pada sim_m_keadaan_pulang (Stabil / Tidak Stabil / Perbaikan) & isi kode HL7 sim_m_status_pulang.

CREATE TABLE IF NOT EXISTS sim_ref_snomed_body_structure (
    kode character varying(30) PRIMARY KEY,
    preferred_term character varying(300) NOT NULL,
    fsn character varying(350) NOT NULL,
    branch character varying(60) NOT NULL DEFAULT 'MAIN/2026-09-01',
    search_tsv tsvector GENERATED ALWAYS AS (
        to_tsvector('simple', coalesce(preferred_term, '') || ' ' || coalesce(fsn, ''))
    ) STORED
);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_body_structure_tsv_idx
    ON sim_ref_snomed_body_structure USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_body_structure_trgm_idx
    ON sim_ref_snomed_body_structure USING GIN (LOWER(preferred_term) gin_trgm_ops);

-- Perluas CHECK constraint domain & source_field
ALTER TABLE sim_ref_snomed_domain_glossary
    DROP CONSTRAINT IF EXISTS sim_ref_snomed_domain_glossary_domain_check;
ALTER TABLE sim_ref_snomed_domain_glossary
    ADD CONSTRAINT sim_ref_snomed_domain_glossary_domain_check
    CHECK (domain IN ('personal_history', 'allergy_substance', 'education', 'body_structure', 'allergy_reaction'));

ALTER TABLE sim_snomed_domain_l2_cache
    DROP CONSTRAINT IF EXISTS sim_snomed_domain_l2_cache_domain_check;
ALTER TABLE sim_snomed_domain_l2_cache
    ADD CONSTRAINT sim_snomed_domain_l2_cache_domain_check
    CHECK (domain IN ('personal_history', 'allergy_substance', 'education', 'body_structure', 'allergy_reaction'));

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    DROP CONSTRAINT IF EXISTS sim_tr_pemeriksaan_domain_snomed_domain_check;
ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    ADD CONSTRAINT sim_tr_pemeriksaan_domain_snomed_domain_check
    CHECK (domain IN ('personal_history', 'allergy_substance', 'education', 'body_structure', 'allergy_reaction'));

ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    DROP CONSTRAINT IF EXISTS sim_tr_pemeriksaan_domain_snomed_source_field_check;
ALTER TABLE sim_tr_pemeriksaan_domain_snomed
    ADD CONSTRAINT sim_tr_pemeriksaan_domain_snomed_source_field_check
    CHECK (source_field IN (
        'history_present', 'history_past', 'history_family',
        'education', 'plan', 'allergy_other',
        'allergy_reaction', 'pain_location', 'anatomy_body_part'
    ));

-- Seed glosarium Layer 1 untuk body_structure & allergy_reaction (0 orphan terverifikasi)
INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority, active)
VALUES
    ('body_structure', 'kepala', 'Kepala', '69536005', 'present', 180, TRUE),
    ('body_structure', 'dahi', 'Dahi', '52795006', 'present', 185, TRUE),
    ('body_structure', 'kening', 'Dahi', '52795006', 'present', 185, TRUE),
    ('body_structure', 'wajah', 'Wajah', '89545001', 'present', 180, TRUE),
    ('body_structure', 'muka', 'Wajah', '89545001', 'present', 180, TRUE),
    ('body_structure', 'mata kanan', 'Mata kanan', '772179005', 'present', 200, TRUE),
    ('body_structure', 'mata kiri', 'Mata kiri', '772180008', 'present', 200, TRUE),
    ('body_structure', 'mata', 'Mata', '81745001', 'present', 180, TRUE),
    ('body_structure', 'telinga kanan', 'Telinga kanan', '25577004', 'present', 200, TRUE),
    ('body_structure', 'telinga kiri', 'Telinga kiri', '89644007', 'present', 200, TRUE),
    ('body_structure', 'telinga', 'Telinga', '117590005', 'present', 180, TRUE),
    ('body_structure', 'hidung', 'Hidung', '45206002', 'present', 180, TRUE),
    ('body_structure', 'mulut', 'Mulut', '74262004', 'present', 180, TRUE),
    ('body_structure', 'bibir', 'Bibir', '48477009', 'present', 180, TRUE),
    ('body_structure', 'lidah', 'Lidah', '21974007', 'present', 180, TRUE),
    ('body_structure', 'gigi', 'Gigi', '38199008', 'present', 180, TRUE),
    ('body_structure', 'gusi', 'Gusi', '113279002', 'present', 180, TRUE),
    ('body_structure', 'tenggorokan', 'Tenggorokan', '54066008', 'present', 185, TRUE),
    ('body_structure', 'leher', 'Leher', '45048000', 'present', 180, TRUE),
    ('body_structure', 'bahu kanan', 'Bahu kanan', '91774008', 'present', 200, TRUE),
    ('body_structure', 'bahu kiri', 'Bahu kiri', '91775009', 'present', 200, TRUE),
    ('body_structure', 'bahu', 'Bahu', '16982005', 'present', 180, TRUE),
    ('body_structure', 'pundak', 'Bahu', '16982005', 'present', 180, TRUE),
    ('body_structure', 'dada', 'Dada', '51185008', 'present', 180, TRUE),
    ('body_structure', 'payudara kanan', 'Payudara kanan', '73056007', 'present', 200, TRUE),
    ('body_structure', 'payudara kiri', 'Payudara kiri', '80248007', 'present', 200, TRUE),
    ('body_structure', 'payudara', 'Payudara', '76752008', 'present', 185, TRUE),
    ('body_structure', 'punggung', 'Punggung', '37822005', 'present', 180, TRUE),
    ('body_structure', 'pinggang', 'Pinggang / punggung bawah', '37822005', 'present', 190, TRUE),
    ('body_structure', 'punggung bawah', 'Pinggang / punggung bawah', '37822005', 'present', 190, TRUE),
    ('body_structure', 'ulu hati', 'Ulu hati (epigastrium)', '27947004', 'present', 195, TRUE),
    ('body_structure', 'epigastrium', 'Ulu hati (epigastrium)', '27947004', 'present', 195, TRUE),
    ('body_structure', 'perut kanan bawah', 'Perut kanan bawah', '48544008', 'present', 205, TRUE),
    ('body_structure', 'perut kiri bawah', 'Perut kiri bawah', '68505006', 'present', 205, TRUE),
    ('body_structure', 'perut kanan atas', 'Perut kanan atas', '50519007', 'present', 205, TRUE),
    ('body_structure', 'perut kiri atas', 'Perut kiri atas', '86367003', 'present', 205, TRUE),
    ('body_structure', 'perut', 'Perut / abdomen', '818983003', 'present', 180, TRUE),
    ('body_structure', 'abdomen', 'Perut / abdomen', '818983003', 'present', 180, TRUE),
    ('body_structure', 'lengan kanan', 'Lengan kanan', '6921000', 'present', 200, TRUE),
    ('body_structure', 'lengan kiri', 'Lengan kiri', '80768000', 'present', 200, TRUE),
    ('body_structure', 'lengan', 'Lengan', '53120007', 'present', 180, TRUE),
    ('body_structure', 'siku', 'Siku', '127949000', 'present', 185, TRUE),
    ('body_structure', 'pergelangan tangan', 'Pergelangan tangan', '8205005', 'present', 195, TRUE),
    ('body_structure', 'tangan kanan', 'Tangan kanan', '78791008', 'present', 200, TRUE),
    ('body_structure', 'tangan kiri', 'Tangan kiri', '85151006', 'present', 200, TRUE),
    ('body_structure', 'tangan', 'Tangan', '85562004', 'present', 180, TRUE),
    ('body_structure', 'jari tangan', 'Jari tangan', '7569003', 'present', 190, TRUE),
    ('body_structure', 'bokong', 'Bokong', '46862004', 'present', 185, TRUE),
    ('body_structure', 'pantat', 'Bokong', '46862004', 'present', 185, TRUE),
    ('body_structure', 'panggul', 'Panggul', '29836001', 'present', 185, TRUE),
    ('body_structure', 'pinggul', 'Panggul', '29836001', 'present', 185, TRUE),
    ('body_structure', 'paha', 'Paha', '68367000', 'present', 185, TRUE),
    ('body_structure', 'lutut kanan', 'Lutut kanan', '719443008', 'present', 200, TRUE),
    ('body_structure', 'lutut kiri', 'Lutut kiri', '719442003', 'present', 200, TRUE),
    ('body_structure', 'lutut', 'Lutut', '72696002', 'present', 185, TRUE),
    ('body_structure', 'betis', 'Betis', '53840002', 'present', 185, TRUE),
    ('body_structure', 'pergelangan kaki', 'Pergelangan kaki', '344001', 'present', 195, TRUE),
    ('body_structure', 'kaki kanan', 'Kaki kanan', '7769000', 'present', 200, TRUE),
    ('body_structure', 'kaki kiri', 'Kaki kiri', '22335008', 'present', 200, TRUE),
    ('body_structure', 'kaki', 'Kaki', '56459004', 'present', 180, TRUE),
    ('body_structure', 'tungkai', 'Tungkai', '61685007', 'present', 185, TRUE),
    ('body_structure', 'kulit', 'Kulit', '39937001', 'present', 175, TRUE),
    ('body_structure', 'anus', 'Anus', '53505006', 'present', 185, TRUE),
    ('body_structure', 'dubur', 'Anus', '53505006', 'present', 185, TRUE),
    ('allergy_reaction', 'gatal', 'Gatal', '418290006', 'present', 185, TRUE),
    ('allergy_reaction', 'gatal-gatal', 'Gatal', '418290006', 'present', 185, TRUE),
    ('allergy_reaction', 'gatal2', 'Gatal', '418290006', 'present', 185, TRUE),
    ('allergy_reaction', 'ruam', 'Ruam kulit', '271807003', 'present', 190, TRUE),
    ('allergy_reaction', 'ruam kulit', 'Ruam kulit', '271807003', 'present', 190, TRUE),
    ('allergy_reaction', 'bintik merah', 'Ruam kulit', '271807003', 'present', 190, TRUE),
    ('allergy_reaction', 'biduran', 'Biduran / urtikaria', '126485001', 'present', 195, TRUE),
    ('allergy_reaction', 'urtikaria', 'Biduran / urtikaria', '126485001', 'present', 195, TRUE),
    ('allergy_reaction', 'kaligata', 'Biduran / urtikaria', '126485001', 'present', 195, TRUE),
    ('allergy_reaction', 'bentol', 'Bentol (wheal)', '247472004', 'present', 190, TRUE),
    ('allergy_reaction', 'bentol-bentol', 'Bentol (wheal)', '247472004', 'present', 190, TRUE),
    ('allergy_reaction', 'bentol2', 'Bentol (wheal)', '247472004', 'present', 190, TRUE),
    ('allergy_reaction', 'kemerahan', 'Kemerahan kulit (eritema)', '247441003', 'present', 190, TRUE),
    ('allergy_reaction', 'merah-merah', 'Kemerahan kulit (eritema)', '247441003', 'present', 190, TRUE),
    ('allergy_reaction', 'kulit merah', 'Kemerahan kulit (eritema)', '247441003', 'present', 190, TRUE),
    ('allergy_reaction', 'bengkak mata', 'Bengkak sekitar mata', '49563000', 'present', 200, TRUE),
    ('allergy_reaction', 'mata bengkak', 'Bengkak sekitar mata', '49563000', 'present', 200, TRUE),
    ('allergy_reaction', 'kelopak mata bengkak', 'Bengkak sekitar mata', '49563000', 'present', 200, TRUE),
    ('allergy_reaction', 'bengkak bibir', 'Bengkak bibir', '699376002', 'present', 200, TRUE),
    ('allergy_reaction', 'bibir bengkak', 'Bengkak bibir', '699376002', 'present', 200, TRUE),
    ('allergy_reaction', 'wajah bengkak', 'Bengkak wajah', '278528006', 'present', 200, TRUE),
    ('allergy_reaction', 'muka bengkak', 'Bengkak wajah', '278528006', 'present', 200, TRUE),
    ('allergy_reaction', 'bengkak wajah', 'Bengkak wajah', '278528006', 'present', 200, TRUE),
    ('allergy_reaction', 'kaki bengkak', 'Bengkak kaki', '297142003', 'present', 200, TRUE),
    ('allergy_reaction', 'bengkak kaki', 'Bengkak kaki', '297142003', 'present', 200, TRUE),
    ('allergy_reaction', 'bengkak', 'Bengkak', '65124004', 'present', 175, TRUE),
    ('allergy_reaction', 'sesak', 'Sesak napas', '267036007', 'present', 190, TRUE),
    ('allergy_reaction', 'sesak napas', 'Sesak napas', '267036007', 'present', 190, TRUE),
    ('allergy_reaction', 'sesak nafas', 'Sesak napas', '267036007', 'present', 190, TRUE),
    ('allergy_reaction', 'syok anafilaksis', 'Anafilaksis', '39579001', 'present', 205, TRUE),
    ('allergy_reaction', 'anafilaksis', 'Anafilaksis', '39579001', 'present', 205, TRUE),
    ('allergy_reaction', 'melepuh', 'Kulit melepuh / vesikel', '827008005', 'present', 190, TRUE),
    ('allergy_reaction', 'lenting', 'Kulit melepuh / vesikel', '827008005', 'present', 190, TRUE),
    ('allergy_reaction', 'stevens johnson', 'Sindrom Stevens-Johnson', '73442001', 'present', 205, TRUE),
    ('allergy_reaction', 'sjs', 'Sindrom Stevens-Johnson', '73442001', 'present', 205, TRUE),
    ('allergy_reaction', 'kulit kepala berkerak', 'Kulit berkerak / seborrhea', '1268733004', 'present', 195, TRUE),
    ('allergy_reaction', 'berkerak', 'Kulit berkerak / seborrhea', '1268733004', 'present', 195, TRUE),
    ('allergy_reaction', 'pingsan', 'Pingsan / sinkop', '271594007', 'present', 190, TRUE),
    ('allergy_reaction', 'mual', 'Mual', '422587007', 'present', 180, TRUE),
    ('allergy_reaction', 'muntah', 'Muntah', '422400008', 'present', 180, TRUE),
    ('allergy_reaction', 'diare', 'Diare', '62315008', 'present', 185, TRUE),
    ('allergy_reaction', 'mencret', 'Diare', '62315008', 'present', 185, TRUE),
    ('allergy_reaction', 'sakit perut', 'Nyeri perut', '21522001', 'present', 190, TRUE),
    ('allergy_reaction', 'nyeri perut', 'Nyeri perut', '21522001', 'present', 190, TRUE),
    ('allergy_reaction', 'pusing', 'Pusing', '404640003', 'present', 180, TRUE),
    ('allergy_reaction', 'batuk', 'Batuk', '49727002', 'present', 180, TRUE),
    ('allergy_reaction', 'bersin', 'Bersin', '76067001', 'present', 185, TRUE),
    ('allergy_reaction', 'bersin-bersin', 'Bersin', '76067001', 'present', 185, TRUE),
    ('allergy_reaction', 'pilek', 'Pilek', '64531003', 'present', 180, TRUE),
    ('allergy_reaction', 'mata merah', 'Mata merah', '703630003', 'present', 195, TRUE)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_domain_glossary.priority, EXCLUDED.priority),
    active = TRUE;

-- Kode SNOMED CT pada master Keadaan Pulang (Condition "Meninggalkan Faskes" SATUSEHAT)
ALTER TABLE public.sim_m_keadaan_pulang
    ADD COLUMN IF NOT EXISTS kode_snomed character varying(30),
    ADD COLUMN IF NOT EXISTS nama_snomed character varying(200);

COMMENT ON COLUMN public.sim_m_keadaan_pulang.kode_snomed IS
    'Kode SNOMED CT kondisi klinis saat meninggalkan faskes (Condition SATUSEHAT), mis. 359746009 Stabil.';

UPDATE public.sim_m_keadaan_pulang
SET kode_snomed = '359746009', nama_snomed = 'Patient status stable'
WHERE LOWER(TRIM(kode)) = 'stabil' AND kode_snomed IS NULL;

UPDATE public.sim_m_keadaan_pulang
SET kode_snomed = '162668006', nama_snomed = 'Patient''s condition unstable'
WHERE LOWER(TRIM(kode)) = 'tidak stabil' AND kode_snomed IS NULL;

UPDATE public.sim_m_keadaan_pulang
SET kode_snomed = '268910001', nama_snomed = 'Patient''s condition improved'
WHERE LOWER(TRIM(kode)) = 'perbaikan' AND kode_snomed IS NULL;

-- Kode HL7 discharge-disposition pada master Status Pulang (Encounter.hospitalization.dischargeDisposition SATUSEHAT)
UPDATE public.sim_m_status_pulang
SET kode_satusehat = 'home'
WHERE perilaku = 'rawat_jalan' AND kode_satusehat IS NULL;

UPDATE public.sim_m_status_pulang
SET kode_satusehat = 'other-hcf'
WHERE perilaku = 'rujuk_eksternal' AND kode_satusehat IS NULL;

UPDATE public.sim_m_status_pulang
SET kode_satusehat = 'exp'
WHERE perilaku = 'meninggal' AND kode_satusehat IS NULL;
