-- Tambahan pola "kunjungan sehat" & "tidak ada keluhan" hasil mining Puskesmas (300k+ baris)
-- dan klinik swasta (Seroja), seluruhnya dipetakan ke SNOMED CT 248264000 (No complaints)
-- dengan assertion_override = 'present' agar tidak terbalik oleh negasi.

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority)
VALUES
    ('kunjungan sehat', 'Kunjungan sehat (tanpa keluhan)', '248264000', 'No complaints', 'present', 190),
    ('tidak ada keluhan sakit', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 195),
    ('tidak ada keluhan', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('tdk ada keluhan', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('tanpa keluhan', 'Tanpa keluhan', '248264000', 'No complaints', 'present', 185),
    ('keluhan tidak ada', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 185),
    ('keluhan taa', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('kel taa', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('kel : taa', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('keluhan (-)', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('kel (-)', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 185),
    ('kel:-', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 185),
    ('taa', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 175),
    ('tak', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 170),
    ('nihil', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 165)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;
