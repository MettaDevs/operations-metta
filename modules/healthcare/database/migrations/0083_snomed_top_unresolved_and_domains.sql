-- Follow-up SNOMED CT mappings from top unresolved complaint & domain spans
-- (19,406 complaint rows + 7,167 history/allergy/education rows).

INSERT INTO sim_ref_snomed_abbreviation (short_form, expanded_form, category, is_active)
VALUES
    ('mersa', 'merasa', 'slang', TRUE),
    ('kolestrol', 'kolesterol', 'typo', TRUE),
    ('keluahn', 'keluhan', 'typo', TRUE),
    ('keluahan', 'keluhan', 'typo', TRUE),
    ('tenggorokkan', 'tenggorokan', 'typo', TRUE),
    ('bdan', 'badan', 'typo', TRUE),
    ('sudha', 'sudah', 'typo', TRUE),
    ('dtang', 'datang', 'typo', TRUE),
    ('puisng', 'pusing', 'typo', TRUE),
    ('pielk', 'pilek', 'typo', TRUE),
    ('akegi', 'alergi', 'typo', TRUE),
    ('telor', 'telur', 'slang', TRUE),
    ('amoxillin', 'amoxicillin', 'typo', TRUE)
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
    source_tag,
    is_active
)
SELECT
    d.phrase_id,
    d.term_id,
    f.snomed_code,
    f.preferred_term,
    NULL,
    d.priority,
    'devwin1_top_unresolved_0083',
    TRUE
FROM desired d
JOIN sim_ref_snomed_finding f
  ON f.snomed_code = d.snomed_code
ON CONFLICT (phrase_id, snomed_code) DO NOTHING;
