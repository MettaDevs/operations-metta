-- 0082_snomed_devwin1_longtail_and_typos.sql
-- Long-tail clinical findings, Poli Jiwa / Puskesmas symptoms, and safe explicit
-- spelling/slang aliases mined from 19,406 unique rows across dev-windows1 & local DBs.

INSERT INTO sim_ref_snomed_abbreviation (short_form, expanded_form)
VALUES
    ('lemes', 'lemas'),
    ('ambeyen', 'ambeien'),
    ('ambaien', 'ambeien'),
    ('pegel', 'pegal'),
    ('gatel', 'gatal'),
    ('militus', 'melitus'),
    ('pendarahan', 'perdarahan'),
    ('riwayan', 'riwayat'),
    ('riwayar', 'riwayat'),
    ('pasiem', 'pasien'),
    ('komtrol', 'kontrol'),
    ('kontrpl', 'kontrol'),
    ('kpntrol', 'kontrol'),
    ('tengan', 'tangan'),
    ('keringan', 'keringat'),
    ('kramer', 'kremer'),
    ('kelihan', 'keluhan'),
    ('batul', 'batuk'),
    ('minngu', 'minggu')
ON CONFLICT (short_form) DO UPDATE SET
    expanded_form = EXCLUDED.expanded_form,
    active = TRUE;

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active)
SELECT v.phrase_id, v.term_id, f.kode, f.preferred_term, NULL, v.priority, TRUE
FROM (
    VALUES
        ('melihat bayangan', 'Halusinasi visual (melihat bayangan)', '64269007', 95),
        ('melihat bayang', 'Halusinasi visual (melihat bayangan)', '64269007', 90),
        ('mendengar suara', 'Halusinasi auditorik (mendengar suara)', '45150006', 95),
        ('suara serak', 'Suara serak', '50219008', 95),
        ('serak', 'Suara serak', '50219008', 80),
        ('bintitan', 'Bintitan (hordeolum)', '1489008', 95),
        ('biang keringat', 'Biang keringat (miliaria)', '63951004', 95),
        ('badan sakit', 'Nyeri / pegal badan', '68962001', 90),
        ('sakit badan', 'Nyeri / pegal badan', '68962001', 90),
        ('kepala terasa berat', 'Nyeri / rasa berat kepala', '25064002', 85),
        ('kepala berat', 'Nyeri / rasa berat kepala', '25064002', 85)
) AS v(phrase_id, term_id, snomed_code, priority)
JOIN sim_ref_snomed_finding f ON f.kode = v.snomed_code
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    priority = GREATEST(sim_ref_snomed_id_glossary.priority, EXCLUDED.priority),
    active = TRUE;
