CREATE TABLE public.satusehat_episodes_of_care (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    facility_id uuid NOT NULL,
    program_type text NOT NULL CHECK (program_type IN ('ANC', 'PNC')),
    local_episode_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    remote_id text,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished', 'cancelled')),
    period_start date NOT NULL,
    period_end date,
    payload_hash text,
    create_pending boolean NOT NULL DEFAULT false,
    updated_at timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    PRIMARY KEY (tenant_id, legal_entity_id, facility_id, program_type, local_episode_id),
    FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES public.satusehat_connections
);

CREATE INDEX satusehat_episodes_of_care_patient_index
    ON public.satusehat_episodes_of_care (tenant_id, legal_entity_id, facility_id, patient_id, program_type);
