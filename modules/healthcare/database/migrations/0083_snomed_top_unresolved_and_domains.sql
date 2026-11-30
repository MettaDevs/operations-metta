-- Follow-up SNOMED CT mappings from top unresolved complaint & domain spans
-- (19,406 complaint rows + 7,167 history/allergy/education rows).

INSERT INTO sim_ref_snomed_abbreviation (short_form, expanded_form)
VALUES
    ('mersa', 'merasa'),
    ('kolestrol', 'kolesterol'),
    ('keluahn', 'keluhan'),
    ('keluahan', 'keluhan'),
    ('tenggorokkan', 'tenggorokan'),
    ('bdan', 'badan'),
    ('sudha', 'sudah'),
    ('dtang', 'datang'),
    ('puisng', 'pusing'),
    ('pielk', 'pilek'),
    ('akegi', 'alergi'),
    ('telor', 'telur'),
    ('amoxillin', 'amoxicillin')
ON CONFLICT (short_form) DO NOTHING;

WITH desired (phrase_id, term_id, snomed_code, priority) AS (
    VALUES
        ('hidung mampet', 'Hidung tersumbat', '68235000', 95),
        ('kepala sakit', 'Nyeri / sakit kepala', '25064002', 90)
)
INSERT INTO sim_ref_snomed_id_glossary (
    phrase_id,
    term_id,
    snomed_code,
    snomed_display,
    assertion_override,
    priority,
    active
)
SELECT
    d.phrase_id,
    d.term_id,
    f.kode,
    f.preferred_term,
    NULL,
    d.priority,
    TRUE
FROM desired d
JOIN sim_ref_snomed_finding f
  ON f.kode = d.snomed_code
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    priority = GREATEST(sim_ref_snomed_id_glossary.priority, EXCLUDED.priority),
    active = TRUE;
