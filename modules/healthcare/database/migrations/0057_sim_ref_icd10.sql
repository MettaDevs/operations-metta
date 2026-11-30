CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS sim_ref_icd10 (
    kode VARCHAR(20) PRIMARY KEY,
    kode_bpjs VARCHAR(20),
    nama VARCHAR(300) NOT NULL,
    grup_icd VARCHAR(120),
    non_spesialis BOOLEAN NOT NULL DEFAULT FALSE,
    skdr BOOLEAN NOT NULL DEFAULT FALSE,
    search_tsv TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('simple', kode || ' ' || nama || ' ' || COALESCE(grup_icd, ''))
    ) STORED
);

CREATE INDEX IF NOT EXISTS sim_ref_icd10_tsv_idx
    ON sim_ref_icd10 USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS sim_ref_icd10_trgm_idx
    ON sim_ref_icd10 USING GIN (LOWER(kode || ' ' || nama) gin_trgm_ops);
