-- 0080_snomed_deep_audit_fixes.sql
-- Deep line-by-line semantic audit fixes across all 1,190 active SNOMED CT glossary &
-- ambiguous-phrase rows. Every replacement code is verified against operations_terminology
-- (0 orphans).

-- ============================================================================
-- 1. sim_ref_snomed_ambiguous_phrase: fix 2 wrong SNOMED codes + add ambiguous "flek"
-- ============================================================================
UPDATE sim_ref_snomed_ambiguous_phrase
SET active = FALSE
WHERE (phrase_id = 'luka' AND snomed_code = '125666000')       -- was Burn (disorder), NOT Open wound
   OR (phrase_id = 'benjolan' AND snomed_code = '274741002');  -- was Generalized enlarged lymph nodes, NOT Mass of neck

INSERT INTO sim_ref_snomed_ambiguous_phrase (phrase_id, snomed_code, label_id, reason, rank_order, active)
VALUES
    ('luka', '125643001', 'Luka terbuka (open wound)', 'Lokasi atau jenis luka belum disebutkan. Pilih konsep luka yang sesuai.', 2, TRUE),
    ('benjolan', '299703001', 'Benjolan di leher (mass of neck)', 'Lokasi benjolan belum disebutkan. Pilih konsep umum atau cari lokasi spesifik.', 2, TRUE),
    ('flek', '289530006', 'Flek darah / perdarahan vagina', 'Istilah "flek" ambigu (flek perdarahan vagina, flek wajah/melasma, atau flek paru). Pilih yang sesuai.', 1, TRUE),
    ('flek', '36209000', 'Flek wajah (melasma / kloasma)', 'Istilah "flek" ambigu (flek perdarahan vagina, flek wajah/melasma, atau flek paru). Pilih yang sesuai.', 2, TRUE),
    ('flek', '154283005', 'Flek paru (tuberkulosis paru)', 'Istilah "flek" ambigu (flek perdarahan vagina, flek wajah/melasma, atau flek paru). Pilih yang sesuai.', 3, TRUE)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    label_id = EXCLUDED.label_id,
    reason = EXCLUDED.reason,
    rank_order = EXCLUDED.rank_order,
    active = TRUE;

-- ============================================================================
-- 2. sim_ref_snomed_id_glossary: fix systemic assertion_override='present' bug
--    Ordinary symptoms MUST keep assertion_override = NULL so negation ("(-)", "disangkal")
--    and resolution ("sudah berhenti") work accurately. Keep 'present' ONLY on
--    asymptomatic phrases and lexicalized negative-word clinical idioms.
-- ============================================================================
UPDATE sim_ref_snomed_id_glossary
SET assertion_override = NULL
WHERE active = TRUE
  AND assertion_override IS NOT NULL
  AND snomed_code NOT IN ('248264000', '84387000', '278978003')
  AND LOWER(TRIM(phrase_id)) NOT IN (
      'merasa tidak nyaman',
      'merasa tdk nyaman',
      'tidak nyaman',
      'tidak nyaman saat makan',
      'tdk nyaman saat makan',
      'tidak bisa bab',
      'tidak bisa makan',
      'tidak bisa tidur',
      'tidak nafsu makan',
      'tidak mau makan',
      'tidak enak badan',
      'perut gak enak',
      'tidak menstruasi',
      'haid tidak teratur',
      'menstruasi tidak teratur',
      'gula darah tidak terkontrol',
      'pandangan kurang jelas',
      'penglihatan kurang jelas',
      'kurang nafsu makan'
  );

UPDATE sim_ref_snomed_id_glossary
SET assertion_override = 'present'
WHERE active = TRUE
  AND LOWER(TRIM(phrase_id)) IN (
      'gula darah tidak terkontrol',
      'kurang nafsu makan',
      'kel -'
  );

-- ============================================================================
-- 3. sim_ref_snomed_id_glossary: deactivate unintentional duplicates, wrong mappings,
--    and dangerous bare substrings
-- ============================================================================
UPDATE sim_ref_snomed_id_glossary
SET active = FALSE
WHERE (phrase_id = 'gigi ngilu' AND snomed_code = '27355003')        -- duplicate with Sensitive dentin (13468005)
   OR (phrase_id = 'gigi susu goyang' AND snomed_code = '8004003')   -- wrong: Teething syndrome != Loose tooth
   OR (phrase_id = 'sariawan' AND snomed_code = '426965005')         -- duplicate with Ulcer of mouth (26284000)
   OR (phrase_id = 'tanpa keluhan' AND snomed_code = '84387000')     -- duplicate with No complaints (248264000)
   OR (phrase_id = 'telat haid' AND snomed_code = '36521000')        -- duplicate with Delayed period (84292000)
   OR (phrase_id = 'sakit gusi' AND snomed_code = '27355003')        -- wrong: Toothache -> 11114002 Gingival pain
   OR (phrase_id = 'sulit menelan' AND snomed_code = '30233002')     -- wrong: Odynophagia -> 288939007 Difficulty swallowing
   OR (phrase_id = 'tenggorokan gatal' AND snomed_code = '162397003')        -- wrong: Throat pain -> 162400007 Throat irritation
   OR (phrase_id = 'tenggorokan terasa gatal' AND snomed_code = '162397003') -- wrong: Throat pain -> 162400007 Throat irritation
   OR (phrase_id = 'mriang' AND snomed_code = '386661006')           -- wrong: Fever -> 367391008 Malaise (consistent with meriang)
   OR (phrase_id = 'gangren radix' AND snomed_code = '80967001')     -- imprecise: Dental caries -> 66569006 Retained dental root
   OR (phrase_id = 'perut gak enak' AND snomed_code = '21522001')    -- imprecise: Abdominal pain -> 43364001 Abdominal discomfort
   OR (phrase_id = 'dada terasa berat' AND snomed_code = '29857009') -- imprecise: Chest pain -> 23924001 Pressure in chest
   OR (phrase_id = 'kaki kram' AND snomed_code = '55300003')         -- generic Cramp -> 449917004 Cramp in lower limb
   OR (phrase_id = 'kram kaki' AND snomed_code = '55300003')         -- generic Cramp -> 449917004 Cramp in lower limb
   OR (phrase_id = 'sulit kencing' AND snomed_code = '49650001')     -- wrong: Dysuria -> 102835006 Difficulty in voiding
   OR (phrase_id = 'nek uluhati' AND snomed_code = '422587007')      -- imprecise: Nausea -> 119416008 Epigastric discomfort
   -- Dangerous bare substrings (handled standalone or require anatomical noun)
   OR phrase_id IN ('tidak ada', 'tidak ada1', 'tak', 'berlubang', 'bertumpuk', 'jantung', 'ngilu', 'flek', 'flex');

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active)
VALUES
    ('sakit gusi', 'Sakit / nyeri gusi', '11114002', 'Gingival pain', NULL, 190, TRUE),
    ('nyeri gusi', 'Sakit / nyeri gusi', '11114002', 'Gingival pain', NULL, 190, TRUE),
    ('sulit menelan', 'Sulit menelan (disfagia)', '288939007', 'Difficulty swallowing', NULL, 95, TRUE),
    ('tenggorokan gatal', 'Tenggorokan gatal / iritasi', '162400007', 'Throat irritation', NULL, 95, TRUE),
    ('tenggorokan terasa gatal', 'Tenggorokan gatal / iritasi', '162400007', 'Throat irritation', NULL, 100, TRUE),
    ('mriang', 'Meriang / tidak enak badan', '367391008', 'Feels off-colour', NULL, 180, TRUE),
    ('gangren radix', 'Sisa akar gigi (gangren radix)', '66569006', 'Retained dental root', NULL, 200, TRUE),
    ('gangren pulpa', 'Nekrosis pulpa (gangren pulpa)', '42711005', 'Necrosis of the pulp', NULL, 200, TRUE),
    ('perut gak enak', 'Perut tidak nyaman', '43364001', 'Abdominal discomfort', 'present', 190, TRUE),
    ('dada terasa berat', 'Dada terasa berat / tertekan', '23924001', 'Pressure in chest', NULL, 95, TRUE),
    ('kaki kram', 'Kram pada kaki / tungkai', '449917004', 'Cramp in lower limb', NULL, 190, TRUE),
    ('kram kaki', 'Kram pada kaki / tungkai', '449917004', 'Cramp in lower limb', NULL, 190, TRUE),
    ('sulit kencing', 'Sulit berkemih', '102835006', 'Difficulty in voiding', NULL, 195, TRUE),
    ('nek uluhati', 'Tidak nyaman / eneg ulu hati', '119416008', 'Epigastric discomfort', NULL, 195, TRUE),
    ('tidak nyaman', 'Tidak nyaman', '247347003', 'Discomfort', 'present', 70, TRUE),
    ('tidak bisa tidur', 'Sulit tidur (insomnia)', '193462001', 'Sleeplessness', 'present', 95, TRUE),
    ('tidak nafsu makan', 'Nafsu makan berkurang', '79890006', 'Loss of appetite', 'present', 95, TRUE),
    ('tidak mau makan', 'Nafsu makan berkurang', '79890006', 'Loss of appetite', 'present', 95, TRUE)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_id_glossary.priority, EXCLUDED.priority),
    active = TRUE;

-- ============================================================================
-- 4. sim_ref_snomed_domain_glossary: fix wrong codes across body_structure,
--    allergy_reaction, allergy_substance, education, and personal_history
-- ============================================================================
-- 4a. Deactivate dangerous bare substrings & lossy compound mappings
UPDATE sim_ref_snomed_domain_glossary
SET active = FALSE
WHERE (domain = 'education' AND phrase_id IN ('imun', 'pencabutan'))
   OR (domain = 'personal_history' AND phrase_id IN ('empedu', 'pjk ec hhd'));

-- 4b. Normalize assertion_override consistency in personal_history (acute/episodic -> NULL so
--     history_past defaults to resolved and history_present defaults to present)
UPDATE sim_ref_snomed_domain_glossary
SET assertion_override = NULL
WHERE domain = 'personal_history'
  AND phrase_id IN ('batu ginjal', 'lbp', 'dyspepsia', 'ikterus kremer', 'ikterus neonatus', 'kremer');

-- 4c. Upsert corrected codes & specific specialty referrals (all verified in operations_terminology)
INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority, active)
VALUES
    -- body_structure fixes (were Orbicularis oculi muscle & Lower back structure!)
    ('body_structure', 'mata kanan', 'Mata kanan', '1290032005', 'present', 200, TRUE),
    ('body_structure', 'mata kiri', 'Mata kiri', '1290031003', 'present', 200, TRUE),
    ('body_structure', 'punggung', 'Punggung', '77568009', 'present', 180, TRUE),

    -- allergy_reaction fixes (were Seborrhoea & Periorbital edema)
    ('allergy_reaction', 'berkerak', 'Kulit berkerak (krusta)', '271765003', 'present', 195, TRUE),
    ('allergy_reaction', 'kulit kepala berkerak', 'Kulit kepala bersisik / berkerak', '275887009', 'present', 195, TRUE),
    ('allergy_reaction', 'kelopak mata bengkak', 'Kelopak mata bengkak', '193967004', 'present', 200, TRUE),

    -- allergy_substance fix (pindang is Fish, not generic Seafood)
    ('allergy_substance', 'pindang', 'Ikan pindang', '735971005', 'present', 190, TRUE),

    -- education fixes: endodontic drugs/procedures, safe pencabutan gigi, & specific specialty referrals
    ('education', 'cresotin', 'Perawatan saluran akar / endodontik (Cresotin)', '55670007', 'present', 190, TRUE),
    ('education', 'cresotine', 'Perawatan saluran akar / endodontik (Cresotin)', '55670007', 'present', 190, TRUE),
    ('education', 'devitec', 'Devitalisasi pulpa / endodontik (Devitec)', '55670007', 'present', 190, TRUE),
    ('education', 'pencabutan gigi', 'Pencabutan gigi', '55162003', 'present', 195, TRUE),
    ('education', 'rujuk poli mata', 'Rujukan ke poli mata', '183543004', NULL, 205, TRUE),
    ('education', 'rujuk sp.m', 'Rujukan ke poli mata (Sp.M)', '183543004', 'present', 205, TRUE),
    ('education', 'rujuk sp.kk', 'Rujukan ke poli kulit dan kelamin (Sp.KK)', '183518005', 'present', 205, TRUE),
    ('education', 'rujuk poli kulit', 'Rujukan ke poli kulit dan kelamin', '183518005', NULL, 205, TRUE),
    ('education', 'rujuk sp.ot', 'Rujukan ke poli ortopedi (Sp.OT)', '183545006', 'present', 205, TRUE),
    ('education', 'rujuk poli ortopedi', 'Rujukan ke poli ortopedi', '183545006', NULL, 205, TRUE),
    ('education', 'rujuk poli tht', 'Rujukan ke poli THT', '183544005', NULL, 205, TRUE),
    ('education', 'rujuk sp.tht', 'Rujukan ke poli THT (Sp.THT)', '183544005', 'present', 205, TRUE),
    ('education', 'rujuk poli paru', 'Rujukan ke poli paru', '306114008', NULL, 205, TRUE),
    ('education', 'rujuk sp.p', 'Rujukan ke poli paru (Sp.P)', '306114008', 'present', 205, TRUE),
    ('education', 'rujuk poli kandungan', 'Rujukan ke poli kandungan', '183548008', NULL, 205, TRUE),
    ('education', 'rujuk poli obgyn', 'Rujukan ke poli kandungan (Obgyn)', '183548008', NULL, 205, TRUE),
    ('education', 'rujuk sp.og', 'Rujukan ke poli kandungan (Sp.OG)', '183548008', 'present', 205, TRUE),
    ('education', 'rujuk poli jiwa', 'Rujukan ke poli jiwa / psikiatri', '183524004', NULL, 205, TRUE),
    ('education', 'rujuk sp.kj', 'Rujukan ke poli jiwa (Sp.KJ)', '183524004', 'present', 205, TRUE),
    ('education', 'rujuk poli urologi', 'Rujukan ke poli urologi', '306201000', NULL, 205, TRUE),
    ('education', 'rujuk sp.u', 'Rujukan ke poli urologi (Sp.U)', '306201000', 'present', 205, TRUE),
    ('education', 'rujuk poli rehab medik', 'Rujukan ke poli rehabilitasi medik', '307374004', NULL, 205, TRUE),
    ('education', 'rujuk poli gigi', 'Rujukan ke poli gigi', '772071006', NULL, 205, TRUE),
    ('education', 'rujuk bedah saraf', 'Rujukan ke poli bedah saraf', '183546007', NULL, 205, TRUE),
    ('education', 'rujuk sp.bs', 'Rujukan ke poli bedah saraf (Sp.BS)', '183546007', 'present', 205, TRUE),

    -- personal_history fixes
    ('personal_history', 'lsk', 'Liken simpleks kronikus (LSK)', '53891004', 'present', 190, TRUE),
    ('personal_history', 'amandel', 'Tonsilitis / radang amandel', '90176007', NULL, 165, TRUE),
    ('personal_history', 'magh', 'Dispepsia / maag', '162031009', NULL, 165, TRUE),
    ('personal_history', 'mriang', 'Meriang / malaise', '367391008', NULL, 145, TRUE),
    ('personal_history', 'endometrioma', 'Endometrioma / endometriosis ovarium', '266589005', 'present', 175, TRUE),
    ('personal_history', 'gula darah tinggi', 'Hiperglikemia / gula darah tinggi', '80394007', 'present', 150, TRUE)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_domain_glossary.priority, EXCLUDED.priority),
    active = TRUE;
