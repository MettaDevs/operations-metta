-- Glosarium hasil mining massal 139 database klinis produksi (prod1: dokter mandiri,
-- dokter gigi, klinik pratama, Unicare, Asta Medica, Polda/Polres — 510.770 baris).
-- Seluruh kode SNOMED CT terverifikasi terhadap operations_terminology.

INSERT INTO sim_ref_snomed_id_glossary (phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority)
VALUES
    ('tidak ada', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 175),
    ('keluhan: -', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 190),
    ('keluhan saat ini (-)', 'Tidak ada keluhan', '248264000', 'No complaints', 'present', 195),
    ('bapilnas', 'Batuk', '49727002', 'Cough', 'present', 195),
    ('bapilnas', 'Pilek', '64531003', 'Nasal discharge', 'present', 195),
    ('bapilnas', 'Demam', '386661006', 'Fever', 'present', 195),
    ('flu singapur', 'Flu Singapura (HFMD)', '266108008', 'Enteroviral vesicular stomatitis with exanthem', 'present', 190),
    ('gendongan', 'Gondongan (Mumps)', '36989005', 'Mumps', 'present', 185),
    ('mriang', 'Demam / meriang', '386661006', 'Fever', 'present', 180),
    ('caries gigi', 'Karies gigi', '80967001', 'Dental caries', 'present', 190),
    ('caries', 'Karies gigi', '80967001', 'Dental caries', 'present', 175),
    ('sisa akar', 'Sisa akar gigi', '66569006', 'Retained dental root', 'present', 190),
    ('gigi sakit', 'Sakit gigi', '27355003', 'Toothache', 'present', 190),
    ('nyeri', 'Nyeri', '22253000', 'Pain', 'present', 110)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_display = EXCLUDED.snomed_display,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;

INSERT INTO sim_ref_snomed_domain_glossary (domain, phrase_id, term_id, snomed_code, assertion_override, priority)
VALUES
    -- === PERSONAL HISTORY (139 prod1 clinics) ===
    ('personal_history', 'asma', 'Asma', '195967001', 'present', 180),
    ('personal_history', 'asthma', 'Asma', '195967001', 'present', 180),
    ('personal_history', 'cad', 'Penyakit jantung koroner (CAD)', '53741008', 'present', 175),
    ('personal_history', 'jantung', 'Penyakit jantung', '56265001', 'present', 155),
    ('personal_history', 'asam lambung', 'Dispepsia / asam lambung', '162031009', 'present', 175),
    ('personal_history', 'dyspepsia', 'Dispepsia', '162031009', 'present', 175),
    ('personal_history', 'magh', 'Gastritis / maag', '4556007', 'present', 165),
    ('personal_history', 'hypertension', 'Hipertensi', '38341003', 'present', 175),
    ('personal_history', 'batu ginjal', 'Batu ginjal', '95570007', 'present', 185),
    ('personal_history', 'dm tipe 2', 'Diabetes melitus tipe 2', '44054006', 'present', 190),
    ('personal_history', 'hhd', 'Penyakit jantung hipertensi (HHD)', '64715009', 'present', 180),
    ('personal_history', 'kejang demam', 'Kejang demam', '41497008', NULL, 185),
    ('personal_history', 'pneumonia', 'Pneumonia', '233604007', NULL, 175),
    ('personal_history', 'parkinson', 'Penyakit Parkinson', '49049000', 'present', 180),
    ('personal_history', 'tonsilitis', 'Tonsilitis', '90176007', NULL, 170),
    ('personal_history', 'hepatitis b', 'Hepatitis B', '66071002', 'present', 185),
    ('personal_history', 'sle', 'Lupus eritematosus sistemik (SLE)', '55464009', 'present', 180),
    ('personal_history', 'sesak', 'Sesak napas', '267036007', NULL, 145),
    ('personal_history', 'mriang', 'Demam', '386661006', NULL, 145),
    ('personal_history', 'panas', 'Demam', '386661006', NULL, 140),
    ('personal_history', 'batuk', 'Batuk', '49727002', NULL, 140),
    ('personal_history', 'gatal', 'Gatal', '418290006', NULL, 140),

    -- === ALLERGY SUBSTANCE (139 prod1 clinics) ===
    ('allergy_substance', 'dingin', 'Udara dingin', '256234008', 'present', 155),
    ('allergy_substance', 'ketorolac', 'Ketorolak', '372501008', 'present', 185),
    ('allergy_substance', 'cefixime', 'Sefiksim', '387536009', 'present', 185),
    ('allergy_substance', 'ampicilin', 'Ampisilin', '387170002', 'present', 185),
    ('allergy_substance', 'codein', 'Kodein', '387494007', 'present', 185),
    ('allergy_substance', 'ambroxol', 'Ambroksol', '698024002', 'present', 185),
    ('allergy_substance', 'amlodipin', 'Amlodipin', '386864001', 'present', 185),
    ('allergy_substance', 'cypro', 'Siprofloksasin', '372840008', 'present', 165),

    -- === EDUCATION / PLAN (139 prod1 clinics) ===
    ('education', 'pasien sudah diberikan informasi kesehatan dan phbs', 'Edukasi kesehatan dan PHBS', '54657008', 'present', 200),
    ('education', 'kie pola hidup sehat', 'Edukasi pola hidup sehat', '311401005', 'present', 195),
    ('education', 'edukasi', 'Edukasi pasien', '311401005', 'present', 130),
    ('education', 'th lanjut', 'Lanjutkan terapi obat', '967006', 'present', 180),
    ('education', 't/h lanjut', 'Lanjutkan terapi obat', '967006', 'present', 180),
    ('education', 'terapi lanjut', 'Lanjutkan terapi obat', '967006', 'present', 185),
    ('education', 'lanjutkan obat', 'Lanjutkan terapi obat', '967006', 'present', 185),
    ('education', 'tx medikamentosa + kie', 'Terapi obat dan edukasi', '967006', 'present', 195),
    ('education', 'anc rutin', 'Pemeriksaan kehamilan (ANC) rutin', '424525001', 'present', 190),
    ('education', 'rujuk poli dalam', 'Rujukan poli penyakit dalam', '3457005', 'present', 195),
    ('education', 'rujuk poli interna', 'Rujukan poli penyakit dalam', '3457005', 'present', 195),
    ('education', 'wt + dressing', 'Perawatan luka dan ganti balutan', '225358003', 'present', 195),
    ('education', 'wt', 'Perawatan luka (wound toilet)', '225358003', 'present', 150)
ON CONFLICT (domain, phrase_id) DO UPDATE SET
    term_id = EXCLUDED.term_id,
    snomed_code = EXCLUDED.snomed_code,
    assertion_override = EXCLUDED.assertion_override,
    priority = EXCLUDED.priority,
    active = TRUE;
