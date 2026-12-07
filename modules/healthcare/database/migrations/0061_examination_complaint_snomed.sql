CREATE TABLE IF NOT EXISTS sim_tr_pemeriksaan_keluhan_snomed (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL REFERENCES sim_tr_pemeriksaan(id) ON DELETE CASCADE,
    source_field character varying(30) NOT NULL
        CHECK (source_field IN ('chief_complaint', 'additional_complaint')),
    source_span text NOT NULL,
    term_id text NOT NULL,
    assertion character varying(20) NOT NULL
        CHECK (assertion IN ('present', 'resolved', 'absent', 'uncertain')),
    status character varying(20) NOT NULL
        CHECK (status IN ('matched', 'narrative_only', 'needs_review')),
    snomed_code character varying(30),
    snomed_display character varying(300),
    reason text,
    method character varying(30) NOT NULL
        CHECK (method IN (
            'exact_term_gate',
            'closed_pool_llm',
            'literal_gate',
            'no_candidate_gate',
            'manual_clinician'
        )),
    urutan integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT sim_tr_pemeriksaan_keluhan_snomed_state_check CHECK (
        (status = 'matched' AND snomed_code IS NOT NULL AND snomed_display IS NOT NULL)
        OR (status <> 'matched' AND snomed_code IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS sim_tr_pemeriksaan_keluhan_snomed_exam_idx
    ON sim_tr_pemeriksaan_keluhan_snomed (tenant_id, pemeriksaan_id, source_field, urutan);
