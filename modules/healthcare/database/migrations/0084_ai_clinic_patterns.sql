CREATE TABLE IF NOT EXISTS sim_ai_clinic_icd10_prior (
    tenant_id      UUID NOT NULL,
    section_key    VARCHAR(80) NOT NULL,
    symptom_key    VARCHAR(120) NOT NULL,
    icd10_code     VARCHAR(20) NOT NULL,
    icd10_name     VARCHAR(255) NOT NULL,
    support_count  INTEGER NOT NULL DEFAULT 1,
    total_for_key  INTEGER NOT NULL DEFAULT 1,
    wilson_score   DOUBLE PRECISION NOT NULL DEFAULT 0,
    recency_weight DOUBLE PRECISION NOT NULL DEFAULT 1,
    last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, section_key, symptom_key, icd10_code)
);

CREATE INDEX IF NOT EXISTS idx_sim_ai_clinic_icd10_lookup
    ON sim_ai_clinic_icd10_prior (
        tenant_id,
        section_key,
        symptom_key,
        wilson_score DESC,
        support_count DESC
    );

CREATE TABLE IF NOT EXISTS sim_ai_clinic_note_pattern (
    tenant_id      UUID NOT NULL,
    section_key    VARCHAR(80) NOT NULL,
    note_kind      VARCHAR(32) NOT NULL,
    trigger_key    VARCHAR(120) NOT NULL,
    canonical_text TEXT NOT NULL,
    snomed_code    VARCHAR(32),
    snomed_display VARCHAR(255),
    support_count  INTEGER NOT NULL DEFAULT 1,
    recency_weight DOUBLE PRECISION NOT NULL DEFAULT 1,
    last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, section_key, note_kind, trigger_key, canonical_text)
);

CREATE INDEX IF NOT EXISTS idx_sim_ai_clinic_note_lookup
    ON sim_ai_clinic_note_pattern (
        tenant_id,
        section_key,
        note_kind,
        trigger_key,
        support_count DESC,
        recency_weight DESC
    );
