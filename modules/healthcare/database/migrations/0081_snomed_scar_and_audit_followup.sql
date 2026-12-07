-- 0081_snomed_scar_and_audit_followup.sql
-- Prevent "bekas luka" (Scar, 275322007) from falling through to generic "luka" (Wound, 416462003).
-- Verified against operations_terminology (sim_ref_snomed_finding: 275322007 | Scar | Scar (disorder)).

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active)
VALUES
    ('bekas luka', 'Bekas luka (jaringan parut)', '275322007', 'Scar', NULL, 95, TRUE)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    assertion_override = EXCLUDED.assertion_override,
    priority = GREATEST(sim_ref_snomed_id_glossary.priority, EXCLUDED.priority),
    active = TRUE;
