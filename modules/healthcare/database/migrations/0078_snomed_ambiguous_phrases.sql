-- 0078_snomed_ambiguous_phrases.sql
-- Database-driven ambiguous/polysemous standalone Indonesian phrases for SNOMED CT selective abstention.
-- Replaces hardcoded TypeScript lookup tables; every snomed_code is joined against sim_ref_snomed_finding at runtime.

CREATE TABLE IF NOT EXISTS sim_ref_snomed_ambiguous_phrase (
    phrase_id   VARCHAR(120) NOT NULL,
    snomed_code VARCHAR(32)  NOT NULL,
    label_id    VARCHAR(160) NOT NULL,
    reason      TEXT         NOT NULL,
    rank_order  SMALLINT     NOT NULL DEFAULT 1,
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    PRIMARY KEY (phrase_id, snomed_code)
);

CREATE INDEX IF NOT EXISTS idx_sim_ref_snomed_ambiguous_active
    ON sim_ref_snomed_ambiguous_phrase (phrase_id, rank_order)
    WHERE active = TRUE;

INSERT INTO sim_ref_snomed_ambiguous_phrase (phrase_id, snomed_code, label_id, reason, rank_order, active)
VALUES
    ('radang', '405737000', 'Radang tenggorokan (faringitis)', 'Istilah "radang" ambigu tanpa lokasi (tenggorokan, amandel, atau radang umum). Pilih yang sesuai.', 1, TRUE),
    ('radang', '267102003', 'Sakit tenggorokan', 'Istilah "radang" ambigu tanpa lokasi (tenggorokan, amandel, atau radang umum). Pilih yang sesuai.', 2, TRUE),
    ('radang', '90176007', 'Radang amandel (tonsilitis)', 'Istilah "radang" ambigu tanpa lokasi (tenggorokan, amandel, atau radang umum). Pilih yang sesuai.', 3, TRUE),
    ('radang', '128139000', 'Radang / inflamasi umum', 'Istilah "radang" ambigu tanpa lokasi (tenggorokan, amandel, atau radang umum). Pilih yang sesuai.', 4, TRUE),

    ('masuk angin', '367391008', 'Tidak enak badan (malaise)', 'Istilah lokal "masuk angin" tidak punya 1 padanan SNOMED CT tunggal. Pilih gejala dominan.', 1, TRUE),
    ('masuk angin', '116289008', 'Perut kembung', 'Istilah lokal "masuk angin" tidak punya 1 padanan SNOMED CT tunggal. Pilih gejala dominan.', 2, TRUE),
    ('masuk angin', '422587007', 'Mual', 'Istilah lokal "masuk angin" tidak punya 1 padanan SNOMED CT tunggal. Pilih gejala dominan.', 3, TRUE),
    ('masuk angin', '68962001', 'Pegal / nyeri otot', 'Istilah lokal "masuk angin" tidak punya 1 padanan SNOMED CT tunggal. Pilih gejala dominan.', 4, TRUE),

    ('panas dalam', '267102003', 'Sakit tenggorokan', 'Istilah lokal "panas dalam" ambigu. Pilih gejala klinis yang dialami pasien.', 1, TRUE),
    ('panas dalam', '26284000', 'Sariawan (ulkus mulut)', 'Istilah lokal "panas dalam" ambigu. Pilih gejala klinis yang dialami pasien.', 2, TRUE),
    ('panas dalam', '386661006', 'Demam', 'Istilah lokal "panas dalam" ambigu. Pilih gejala klinis yang dialami pasien.', 3, TRUE),

    ('benjolan', '300848003', 'Massa / benjolan pada struktur tubuh', 'Lokasi benjolan belum disebutkan. Pilih konsep umum atau cari lokasi spesifik.', 1, TRUE),
    ('benjolan', '274741002', 'Benjolan di leher', 'Lokasi benjolan belum disebutkan. Pilih konsep umum atau cari lokasi spesifik.', 2, TRUE),
    ('benjolan', '300872008', 'Pembengkakan struktur tubuh', 'Lokasi benjolan belum disebutkan. Pilih konsep umum atau cari lokasi spesifik.', 3, TRUE),

    ('luka', '416462003', 'Luka umum', 'Lokasi atau jenis luka belum disebutkan. Pilih konsep luka yang sesuai.', 1, TRUE),
    ('luka', '125666000', 'Luka terbuka (skin wound)', 'Lokasi atau jenis luka belum disebutkan. Pilih konsep luka yang sesuai.', 2, TRUE),
    ('luka', '399963005', 'Luka lecet (abrasi)', 'Lokasi atau jenis luka belum disebutkan. Pilih konsep luka yang sesuai.', 3, TRUE),

    ('bengkak', '65124004', 'Bengkak (swelling)', 'Lokasi bengkak belum disebutkan. Pilih konsep bengkak umum atau cari lokasi spesifik.', 1, TRUE),
    ('bengkak', '267038008', 'Edema', 'Lokasi bengkak belum disebutkan. Pilih konsep bengkak umum atau cari lokasi spesifik.', 2, TRUE),
    ('bengkak', '298349001', 'Bengkak pada jaringan lunak', 'Lokasi bengkak belum disebutkan. Pilih konsep bengkak umum atau cari lokasi spesifik.', 3, TRUE),

    ('nyeri', '22253000', 'Nyeri umum (pain)', 'Lokasi nyeri belum disebutkan. Pilih nyeri umum atau cari lokasi spesifik.', 1, TRUE),

    ('keluhan lambung', '162031009', 'Dispepsia / gangguan pencernaan', 'Keluhan lambung bisa berupa dispepsia, nyeri ulu hati, atau gastritis. Pilih yang sesuai.', 1, TRUE),
    ('keluhan lambung', '79922009', 'Nyeri ulu hati', 'Keluhan lambung bisa berupa dispepsia, nyeri ulu hati, atau gastritis. Pilih yang sesuai.', 2, TRUE),
    ('keluhan lambung', '4556007', 'Gastritis', 'Keluhan lambung bisa berupa dispepsia, nyeri ulu hati, atau gastritis. Pilih yang sesuai.', 3, TRUE),

    ('bdn', '68962001', 'Pegal / nyeri badan', 'Singkatan "bdn" belum jelas keluhan spesifiknya. Pilih gejala yang dimaksud.', 1, TRUE),
    ('bdn', '367391008', 'Badan tidak enak (malaise)', 'Singkatan "bdn" belum jelas keluhan spesifiknya. Pilih gejala yang dimaksud.', 2, TRUE),
    ('bdn', '84229001', 'Badan lemas (fatigue)', 'Singkatan "bdn" belum jelas keluhan spesifiknya. Pilih gejala yang dimaksud.', 3, TRUE),

    ('skt', '22253000', 'Nyeri / sakit umum', 'Singkatan "skt" belum menyebutkan lokasi sakit. Pilih atau cari lokasi spesifik.', 1, TRUE),
    ('skt', '25064002', 'Sakit kepala', 'Singkatan "skt" belum menyebutkan lokasi sakit. Pilih atau cari lokasi spesifik.', 2, TRUE),
    ('skt', '21522001', 'Sakit perut', 'Singkatan "skt" belum menyebutkan lokasi sakit. Pilih atau cari lokasi spesifik.', 3, TRUE),

    ('ny', '22253000', 'Nyeri umum (pain)', 'Singkatan "ny" belum menyebutkan lokasi nyeri. Pilih atau cari lokasi spesifik.', 1, TRUE)
ON CONFLICT (phrase_id, snomed_code) DO UPDATE SET
    label_id = EXCLUDED.label_id,
    reason = EXCLUDED.reason,
    rank_order = EXCLUDED.rank_order,
    active = TRUE;
