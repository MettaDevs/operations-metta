-- Master singkatan klinis & kebiasaan tulis nakes Indonesia (Layer 1A)
-- + tambahan frasa Edukasi frekuensi tinggi hasil mining Infokes 2016-2025.

CREATE TABLE IF NOT EXISTS sim_ref_snomed_abbreviation (
    short_form character varying(60) PRIMARY KEY,
    expanded_form character varying(160) NOT NULL,
    active boolean NOT NULL DEFAULT TRUE
);

INSERT INTO sim_ref_snomed_abbreviation (short_form, expanded_form)
VALUES
    ('yg', 'yang'),
    ('dgn', 'dengan'),
    ('dg', 'dengan'),
    ('tdk', 'tidak'),
    ('sdh', 'sudah'),
    ('blm', 'belum'),
    ('hr', 'hari'),
    ('bln', 'bulan'),
    ('thn', 'tahun'),
    ('mgg', 'minggu'),
    ('mnum', 'minum'),
    ('mkn', 'makan'),
    ('skt', 'sakit'),
    ('klh', 'keluhan'),
    ('kel', 'keluhan'),
    ('px', 'pasien'),
    ('os', 'pasien'),
    ('utk', 'untuk'),
    ('krn', 'karena'),
    ('jg', 'juga'),
    ('bkn', 'bukan'),
    ('tehnik', 'teknik'),
    ('seefood', 'seafood'),
    ('obs', 'observasi'),
    ('vit', 'vitamin'),
    ('ket', 'keterangan'),
    ('snh', 'stroke non hemoragik'),
    ('sh', 'stroke hemoragik'),
    ('ht', 'hipertensi'),
    ('dm', 'diabetes melitus'),
    ('oa', 'osteoartritis'),
    ('tbc', 'tuberkulosis'),
    ('isk', 'infeksi saluran kemih'),
    ('dbd', 'demam berdarah dengue'),
    ('dhf', 'demam berdarah dengue'),
    ('ckd', 'gagal ginjal kronis'),
    ('chf', 'gagal jantung'),
    ('phbs', 'perilaku hidup bersih dan sehat'),
    ('gilut', 'gigi dan mulut'),
    ('apn', 'asuhan persalinan normal'),
    ('taa', 'tidak ada keluhan')
ON CONFLICT (short_form) DO UPDATE SET
    expanded_form = EXCLUDED.expanded_form,
    active = TRUE;

-- Frasa edukasi frekuensi tinggi dari Infokes 2016-2025 (semua kode terverifikasi di sim_ref_snomed_procedure).
INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority)
VALUES
    ('education', 'perilaku hidup bersih dan sehat', 'Edukasi PHBS / kebersihan diri', '54657008', 'present', 195),
    ('education', 'kie perilaku hidup bersih dan sehat', 'Edukasi PHBS / kebersihan diri', '54657008', 'present', 198),
    ('education', 'phbs', 'Edukasi PHBS / kebersihan diri', '54657008', 'present', 185),
    ('education', 'kie phbs', 'Edukasi PHBS / kebersihan diri', '54657008', 'present', 195),
    ('education', 'jaga kesehatan gigi', 'Edukasi kebersihan gigi dan mulut', '58707002', 'present', 195),
    ('education', 'gosok gigi 2x sehari', 'Edukasi kebersihan gigi dan mulut', '58707002', 'present', 195),
    ('education', 'gosok gigi', 'Edukasi kebersihan gigi dan mulut', '58707002', 'present', 180),
    ('education', 'imunisasi rutin', 'Edukasi imunisasi', '171044003', 'present', 190),
    ('education', 'imunisasi', 'Edukasi imunisasi', '171044003', 'present', 165),
    ('education', 'rujukan berlaku 3 bulan', 'Rujukan pasien', '3457005', 'present', 195),
    ('education', 'rujuk', 'Rujukan pasien', '3457005', 'present', 155),
    ('education', 'minum obat secara teratur', 'Edukasi minum obat teratur', '967006', 'present', 195)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;
