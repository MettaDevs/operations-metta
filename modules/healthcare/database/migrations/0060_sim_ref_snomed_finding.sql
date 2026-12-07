CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS sim_ref_snomed_finding (
    kode VARCHAR(30) PRIMARY KEY,
    preferred_term VARCHAR(300) NOT NULL,
    fsn VARCHAR(350) NOT NULL,
    synonyms TEXT NOT NULL DEFAULT '',
    branch VARCHAR(60) NOT NULL DEFAULT 'MAIN/2026-09-01',
    search_tsv TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('simple', kode || ' ' || preferred_term || ' ' || synonyms)
    ) STORED
);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_finding_tsv_idx
    ON sim_ref_snomed_finding USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_finding_trgm_idx
    ON sim_ref_snomed_finding USING GIN (LOWER(preferred_term) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS sim_ref_snomed_finding_alias (
    alias_norm VARCHAR(300) NOT NULL,
    kode VARCHAR(30) NOT NULL REFERENCES sim_ref_snomed_finding(kode) ON DELETE CASCADE,
    PRIMARY KEY (alias_norm, kode)
);

CREATE INDEX IF NOT EXISTS sim_ref_snomed_finding_alias_norm_idx
    ON sim_ref_snomed_finding_alias (alias_norm);
