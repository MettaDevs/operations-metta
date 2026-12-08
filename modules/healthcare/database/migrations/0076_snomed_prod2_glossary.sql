-- 0076_snomed_prod2_glossary.sql
-- Glosarium hasil deep-mining 61 database klinis pada server prod2 (277.493 baris).
-- Seluruh kode SNOMED CT terverifikasi terhadap operations_terminology (0 orphan).

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active)
VALUES
    ('asam lambung', 'Dispepsia / asam lambung', '162031009', 'Indigestion', 'present', 195, TRUE),
    ('tidak enak badan', 'Badan tidak enak (malaise)', '367391008', 'Feels off-colour', 'present', 195, TRUE),
    ('alergi', 'Alergi', '609328004', 'Allergy', 'present', 175, TRUE),
    ('cacar', 'Cacar air (varisela)', '38907003', 'Varicella', 'present', 190, TRUE),
    ('berlubang', 'Gigi berlubang (karies)', '80967001', 'Dental caries', 'present', 170, TRUE),
    ('flek darah', 'Flek / perdarahan vagina', '289530006', 'Observations of vaginal bleeding', 'present', 200, TRUE),
    ('flex darah', 'Flek / perdarahan vagina', '289530006', 'Observations of vaginal bleeding', 'present', 200, TRUE),
    ('flek', 'Flek / perdarahan vagina', '289530006', 'Observations of vaginal bleeding', 'present', 190, TRUE),
    ('flex', 'Flek / perdarahan vagina', '289530006', 'Observations of vaginal bleeding', 'present', 190, TRUE),
    ('telat haid', 'Telat haid', '36521000', 'Missed period', 'present', 195, TRUE),
    ('tidak menstruasi', 'Tidak menstruasi (amenore)', '14302001', 'Amenorrhea', 'present', 195, TRUE),
    ('haid tidak teratur', 'Haid tidak teratur', '80182007', 'Irregular menstrual cycle', 'present', 200, TRUE),
    ('menstruasi tidak teratur', 'Haid tidak teratur', '80182007', 'Irregular menstrual cycle', 'present', 200, TRUE),
    ('mules', 'Mules / kram perut', '60043000', 'Midabdominal crampy pain', 'present', 185, TRUE),
    ('sariawan', 'Sariawan mulut', '26284000', 'Ulcer of mouth', 'present', 190, TRUE),
    ('kram kaki', 'Kram kaki', '55300003', 'Cramp', 'present', 190, TRUE),
    ('kaki kram', 'Kram kaki', '55300003', 'Cramp', 'present', 190, TRUE)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_id_glossary.priority, EXCLUDED.priority),
    active = TRUE;

INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority, active)
VALUES
    -- === PERSONAL HISTORY (prod2 61 DBs) ===
    ('personal_history', 'diabetes melitus tipe 1', 'Diabetes melitus tipe 1', '46635009', 'present', 205, TRUE),
    ('personal_history', 'dm tipe 1', 'Diabetes melitus tipe 1', '46635009', 'present', 200, TRUE),
    ('personal_history', 'kanker', 'Kanker / keganasan', '363346000', 'present', 195, TRUE),
    ('personal_history', 'cancer', 'Kanker / keganasan', '363346000', 'present', 195, TRUE),
    ('personal_history', 'usus buntu', 'Apendisitis / usus buntu', '74400008', NULL, 195, TRUE),
    ('personal_history', 'empedu', 'Batu empedu', '235919008', NULL, 180, TRUE),
    ('personal_history', 'demam', 'Demam', '386661006', NULL, 170, TRUE),
    ('personal_history', 'talasemia', 'Talasemia', '40108008', 'present', 195, TRUE),
    ('personal_history', 'lsk', 'Liken simpleks kronikus', '200775004', 'present', 190, TRUE),

    -- === ALLERGY SUBSTANCE (prod2 61 DBs) ===
    ('allergy_substance', 'alkohol', 'Alkohol', '53041004', 'present', 190, TRUE),
    ('allergy_substance', 'nsaid', 'OAINS / NSAID', '372665008', 'present', 195, TRUE),
    ('allergy_substance', 'panadol merah', 'Panadol (Parasetamol)', '387517004', 'present', 205, TRUE),
    ('allergy_substance', 'scopma plus', 'Scopma Plus (Parasetamol)', '387517004', 'present', 200, TRUE),
    ('allergy_substance', 'natrium diclofenac', 'Natrium diklofenak', '7034005', 'present', 200, TRUE),
    ('allergy_substance', 'ctm', 'Klorfeniramin (CTM)', '372914003', 'present', 195, TRUE),
    ('allergy_substance', 'ondansetron', 'Ondansetron', '372487007', 'present', 195, TRUE),
    ('allergy_substance', 'ranitidin', 'Ranitidin', '372755005', 'present', 195, TRUE),
    ('allergy_substance', 'pindang', 'Ikan / seafood', '44027008', 'present', 190, TRUE),
    ('allergy_substance', 'chloramphenicol', 'Kloramfenikol', '372777009', 'present', 195, TRUE),
    ('allergy_substance', 'acyclovir', 'Asiklovir', '372729009', 'present', 195, TRUE),
    ('allergy_substance', 'eritromisin', 'Eritromisin', '372694001', 'present', 195, TRUE),
    ('allergy_substance', 'lidocain', 'Lidokain', '387480006', 'present', 195, TRUE),
    ('allergy_substance', 'asam clavulanat', 'Asam klavulanat', '395939008', 'present', 200, TRUE),
    ('allergy_substance', 'nadic', 'Natrium diklofenak', '7034005', 'present', 195, TRUE),
    ('allergy_substance', 'sanmol', 'Sanmol (Parasetamol)', '387517004', 'present', 195, TRUE),
    ('allergy_substance', 'amoxixilin', 'Amoksisilin', '372687004', 'present', 195, TRUE),

    -- === EDUCATION / PLAN (prod2 61 DBs) ===
    ('education', 'pengobatan', 'Terapi / pengobatan', '276239002', 'present', 180, TRUE),
    ('education', 'tumpatan gic', 'Penambalan gigi (GIC)', '173307000', 'present', 205, TRUE),
    ('education', 'tumpatan komposit', 'Penambalan gigi (komposit)', '173307000', 'present', 205, TRUE),
    ('education', 'alganol', 'Perawatan / tumpatan gigi', '173307000', 'present', 190, TRUE),
    ('education', 'devitec', 'Perawatan saluran akar / tumpatan gigi', '173307000', 'present', 190, TRUE),
    ('education', 'eugenol', 'Perawatan / tumpatan gigi', '173307000', 'present', 190, TRUE),
    ('education', 'cavit', 'Tumpatan sementara gigi', '173307000', 'present', 190, TRUE),
    ('education', 'cresotin', 'Perawatan saluran akar gigi', '173307000', 'present', 190, TRUE),
    ('education', 'cresotine', 'Perawatan saluran akar gigi', '173307000', 'present', 190, TRUE),
    ('education', 'rujuk sp.m', 'Rujukan spesialis mata', '3457005', 'present', 205, TRUE),
    ('education', 'rujuk sp.jp', 'Rujukan spesialis jantung', '183519002', 'present', 205, TRUE),
    ('education', 'rujuk sp.s', 'Rujukan spesialis saraf', '183521007', 'present', 205, TRUE),
    ('education', 'rujuk sp.kk', 'Rujukan spesialis kulit & kelamin', '3457005', 'present', 205, TRUE),
    ('education', 'rujuk sp.ot', 'Rujukan spesialis ortopedi', '3457005', 'present', 205, TRUE),
    ('education', 'rujuk sp.b', 'Rujukan spesialis bedah', '306180006', 'present', 205, TRUE),
    ('education', 'cek dl', 'Pemeriksaan darah lengkap (DL)', '26604007', 'present', 200, TRUE),
    ('education', 'wt ringan', 'Perawatan luka (wound toilet)', '225358003', 'present', 200, TRUE),
    ('education', 'kompres hangat', 'Kompres hangat', '1255521008', 'present', 195, TRUE),
    ('education', 'minum cukup', 'Edukasi asupan cairan cukup', '313210009', 'present', 195, TRUE),
    ('education', 'tanda dehidrasi', 'Edukasi tanda dehidrasi', '713379006', 'present', 200, TRUE),
    ('education', 'edukasi diet', 'Edukasi diet', '11816003', 'present', 195, TRUE)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_domain_glossary.priority, EXCLUDED.priority),
    active = TRUE;

INSERT INTO sim_ref_snomed_abbreviation (short_form, expanded_form, active)
VALUES
    ('ba/pil', 'batuk pilek', TRUE)
ON CONFLICT (short_form) DO UPDATE SET
    expanded_form = EXCLUDED.expanded_form,
    active = TRUE;
