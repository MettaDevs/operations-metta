-- Katalog referensi SNOMED CT tambahan untuk Alergi non-obat (< 105590001 Substance)
-- dan Edukasi/Tindakan (< 71388002 Procedure) pada database referensi bersama (`operations_terminology`).

CREATE TABLE IF NOT EXISTS sim_ref_snomed_substance (
    kode character varying(30) PRIMARY KEY,
    preferred_term character varying(300) NOT NULL,
    fsn character varying(350) NOT NULL,
    branch character varying(60) NOT NULL DEFAULT 'MAIN/2026-09-01',
    search_tsv tsvector GENERATED ALWAYS AS (
        to_tsvector('simple', coalesce(preferred_term, '') || ' ' || coalesce(fsn, ''))
    ) STORED
);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_substance_tsv_idx
    ON sim_ref_snomed_substance USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_substance_trgm_idx
    ON sim_ref_snomed_substance USING GIN (LOWER(preferred_term) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS sim_ref_snomed_procedure (
    kode character varying(30) PRIMARY KEY,
    preferred_term character varying(300) NOT NULL,
    fsn character varying(350) NOT NULL,
    branch character varying(60) NOT NULL DEFAULT 'MAIN/2026-09-01',
    search_tsv tsvector GENERATED ALWAYS AS (
        to_tsvector('simple', coalesce(preferred_term, '') || ' ' || coalesce(fsn, ''))
    ) STORED
);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_procedure_tsv_idx
    ON sim_ref_snomed_procedure USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_procedure_trgm_idx
    ON sim_ref_snomed_procedure USING GIN (LOWER(preferred_term) gin_trgm_ops);
