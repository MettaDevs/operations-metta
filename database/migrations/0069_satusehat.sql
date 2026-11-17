-- Koneksi Sandbox per legal entity. ID Organization tidak dapat ditukar setelah koneksi dibuat:
-- pekerjaan dan referensi FHIR yang sudah ada selalu milik organisasi semula.
CREATE TABLE public.satusehat_connections (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    organization_id text NOT NULL,
    client_id text NOT NULL,
    secret_ciphertext text NOT NULL,
    enabled_since timestamptz,
    PRIMARY KEY (tenant_id, legal_entity_id),
    UNIQUE (tenant_id, organization_id)
);

CREATE TABLE public.satusehat_locations (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    section_id uuid NOT NULL,
    room_id uuid,
    location_id text NOT NULL,
    UNIQUE NULLS NOT DISTINCT (tenant_id, legal_entity_id, section_id, room_id),
    FOREIGN KEY (tenant_id, legal_entity_id) REFERENCES public.satusehat_connections
);

CREATE TABLE public.satusehat_identities (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    resource_type text NOT NULL CHECK (resource_type IN ('Patient', 'Practitioner')),
    local_id uuid NOT NULL,
    source_hash text NOT NULL,
    ihs text NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, legal_entity_id, resource_type, local_id),
    FOREIGN KEY (tenant_id, legal_entity_id) REFERENCES public.satusehat_connections
);

CREATE TABLE public.satusehat_encounters (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    registration_number text NOT NULL,
    org_unit_id uuid,
    correlation_id text NOT NULL,
    revision integer NOT NULL DEFAULT 1,
    applied_revision integer NOT NULL DEFAULT 0,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'retry', 'blocked', 'uncertain', 'sent')),
    attempts integer NOT NULL DEFAULT 0,
    run_at timestamptz NOT NULL DEFAULT now(),
    claim_id uuid,
    lease_until timestamptz,
    create_pending boolean NOT NULL DEFAULT false,
    remote_id text,
    issue_code text,
    issue_field text,
    issue_rule text,
    http_status integer,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, legal_entity_id, visit_id),
    UNIQUE (tenant_id, legal_entity_id, registration_number),
    UNIQUE (tenant_id, legal_entity_id, remote_id),
    FOREIGN KEY (tenant_id, legal_entity_id) REFERENCES public.satusehat_connections
);

CREATE INDEX satusehat_encounters_ready ON public.satusehat_encounters (run_at)
    WHERE state IN ('queued', 'retry');

CREATE TABLE public.satusehat_conditions (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    diagnosis_id uuid NOT NULL,
    condition_id text NOT NULL,
    PRIMARY KEY (tenant_id, legal_entity_id, visit_id, diagnosis_id),
    UNIQUE (tenant_id, legal_entity_id, condition_id),
    FOREIGN KEY (tenant_id, legal_entity_id, visit_id) REFERENCES public.satusehat_encounters
);

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('core.satusehat.form', 'core', 'Integrasi SATUSEHAT', 'form', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
VALUES
    ('core.satusehat.read', 'core', 'core.satusehat.form', 'read', 'Lihat status SATUSEHAT', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
    ('core.satusehat.update', 'core', 'core.satusehat.form', 'update', 'Kelola Sandbox SATUSEHAT', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('core.organization.view', 'core.satusehat.read'),
       ('core.organization.maintain', 'core.satusehat.read'),
       ('core.organization.maintain', 'core.satusehat.update');
