-- Override glosarium SNOMED CT lokal per tenant (menimpa atau melengkapi glosarium global
-- di `operations_terminology` tanpa mencemari klinik lain) serta cache persisten hasil
-- pemetaan Layer 2 AI agar keluhan berulang tidak memanggil LLM ulang setelah server restart.

CREATE TABLE IF NOT EXISTS sim_snomed_tenant_glossary (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    phrase_id character varying(120) NOT NULL,
    term_id character varying(120) NOT NULL,
    snomed_code character varying(30) NOT NULL,
    snomed_display character varying(300) NOT NULL,
    assertion_override character varying(20)
        CHECK (
            assertion_override IS NULL
            OR assertion_override IN ('present', 'resolved', 'absent', 'uncertain')
        ),
    priority smallint NOT NULL DEFAULT 110,
    active boolean NOT NULL DEFAULT TRUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, phrase_id, snomed_code)
);

CREATE INDEX IF NOT EXISTS sim_snomed_tenant_glossary_lookup_idx
    ON sim_snomed_tenant_glossary (tenant_id, active, priority DESC);

CREATE TABLE IF NOT EXISTS sim_snomed_l2_cache (
    tenant_id uuid NOT NULL,
    cache_key text NOT NULL,
    chief_norm text NOT NULL,
    additional_norm text NOT NULL,
    items jsonb NOT NULL,
    unresolved_count integer NOT NULL DEFAULT 0,
    hit_count integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, cache_key)
);

CREATE INDEX IF NOT EXISTS sim_snomed_l2_cache_updated_idx
    ON sim_snomed_l2_cache (tenant_id, updated_at DESC);
