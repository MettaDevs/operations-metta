-- 0079_snomed_hitl_feedback_and_tenant_learning.sql
-- Continual Human-in-the-Loop (HITL) feedback events & per-tenant auto-promoted SNOMED CT tables
-- across all 6 clinical domains (complaint, personal_history, allergy_substance, education, body_structure, allergy_reaction).

CREATE TABLE IF NOT EXISTS sim_snomed_feedback_event (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL,
    domain            VARCHAR(32) NOT NULL,
    normalized_phrase VARCHAR(180) NOT NULL,
    raw_span          TEXT NOT NULL,
    chosen_code       VARCHAR(32) NOT NULL,
    chosen_display    VARCHAR(255) NOT NULL,
    assertion         VARCHAR(16) NOT NULL DEFAULT 'present',
    practitioner_id   UUID,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sim_snomed_feedback_tenant_phrase
    ON sim_snomed_feedback_event (tenant_id, domain, normalized_phrase, created_at DESC);

CREATE TABLE IF NOT EXISTS sim_snomed_tenant_domain_glossary (
    tenant_id          UUID NOT NULL,
    domain             VARCHAR(32) NOT NULL,
    phrase_id          VARCHAR(180) NOT NULL,
    term_id            VARCHAR(180) NOT NULL,
    snomed_code        VARCHAR(32) NOT NULL,
    snomed_display     VARCHAR(255) NOT NULL,
    assertion_override VARCHAR(16),
    priority           SMALLINT NOT NULL DEFAULT 220,
    active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, domain, phrase_id)
);

CREATE INDEX IF NOT EXISTS idx_sim_snomed_tenant_domain_active
    ON sim_snomed_tenant_domain_glossary (tenant_id, domain)
    WHERE active = TRUE;

CREATE TABLE IF NOT EXISTS sim_snomed_tenant_ambiguous_phrase (
    tenant_id   UUID NOT NULL,
    domain      VARCHAR(32) NOT NULL,
    phrase_id   VARCHAR(180) NOT NULL,
    snomed_code VARCHAR(32) NOT NULL,
    label_id    VARCHAR(180) NOT NULL,
    reason      TEXT NOT NULL,
    rank_order  SMALLINT NOT NULL DEFAULT 1,
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, domain, phrase_id, snomed_code)
);

CREATE INDEX IF NOT EXISTS idx_sim_snomed_tenant_ambiguous_active
    ON sim_snomed_tenant_ambiguous_phrase (tenant_id, domain, phrase_id, rank_order)
    WHERE active = TRUE;
