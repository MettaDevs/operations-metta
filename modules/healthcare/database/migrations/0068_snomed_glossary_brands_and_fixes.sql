-- Tambahan merek obat alergi Indonesia & udara dingin hasil audit 200 kasus typo.
-- Seluruh kode terverifikasi di sim_ref_snomed_substance.

INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority)
VALUES
    ('allergy_substance', 'udara dingin', 'Udara dingin', '256234008', 'present', 185),
    ('allergy_substance', 'paramex', 'Parasetamol (Paramex)', '387517004', 'present', 180),
    ('allergy_substance', 'panadol', 'Parasetamol (Panadol)', '387517004', 'present', 180),
    ('allergy_substance', 'dexamethasone', 'Deksametason', '372584003', 'present', 185),
    ('allergy_substance', 'deksametason', 'Deksametason', '372584003', 'present', 185),
    ('allergy_substance', 'danalgin', 'Metamizol (Danalgin)', '780831000', 'present', 180)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;
