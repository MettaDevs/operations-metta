-- Existing connections retain their legal-entity scope and encryption AAD.
ALTER TABLE satusehat_encounters DROP CONSTRAINT satusehat_encounters_tenant_id_legal_entity_id_fkey;
ALTER TABLE satusehat_locations DROP CONSTRAINT satusehat_locations_tenant_id_legal_entity_id_fkey;
ALTER TABLE satusehat_identities DROP CONSTRAINT satusehat_identities_tenant_id_legal_entity_id_fkey;
ALTER TABLE satusehat_connections DROP CONSTRAINT satusehat_connections_pkey;
ALTER TABLE satusehat_locations DROP CONSTRAINT satusehat_locations_tenant_id_legal_entity_id_section_id_ro_key;
ALTER TABLE satusehat_identities DROP CONSTRAINT satusehat_identities_pkey;

ALTER TABLE satusehat_connections ADD COLUMN facility_id uuid;
ALTER TABLE satusehat_encounters ADD COLUMN facility_id uuid;
ALTER TABLE satusehat_locations ADD COLUMN facility_id uuid;
ALTER TABLE satusehat_identities ADD COLUMN facility_id uuid;
UPDATE satusehat_connections SET facility_id = legal_entity_id;
UPDATE satusehat_encounters SET facility_id = legal_entity_id;
UPDATE satusehat_locations SET facility_id = legal_entity_id;
UPDATE satusehat_identities SET facility_id = legal_entity_id;
ALTER TABLE satusehat_connections ALTER COLUMN facility_id SET NOT NULL,
    ADD PRIMARY KEY (tenant_id, legal_entity_id, facility_id);
ALTER TABLE satusehat_encounters
    ADD FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES satusehat_connections;
ALTER TABLE satusehat_locations ALTER COLUMN facility_id SET NOT NULL,
    ADD FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES satusehat_connections,
    ADD UNIQUE NULLS NOT DISTINCT (tenant_id, legal_entity_id, facility_id, section_id, room_id);
ALTER TABLE satusehat_identities ALTER COLUMN facility_id SET NOT NULL,
    ADD PRIMARY KEY (tenant_id, legal_entity_id, facility_id, resource_type, local_id),
    ADD FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES satusehat_connections;

CREATE TABLE satusehat_clinical_resources (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    resource_key text NOT NULL,
    remote_id text,
    payload_hash text,
    create_pending boolean NOT NULL DEFAULT false,
    PRIMARY KEY (tenant_id, legal_entity_id, visit_id, resource_key),
    FOREIGN KEY (tenant_id, legal_entity_id, visit_id) REFERENCES satusehat_encounters
);

CREATE TABLE satusehat_diagnosis_codes (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    facility_id uuid NOT NULL,
    source_kind text NOT NULL CHECK (source_kind IN ('diagnosis', 'complaint', 'consciousness')),
    source_value text NOT NULL,
    snomed_code text NOT NULL CHECK (snomed_code ~ '^[0-9]{6,18}$'),
    snomed_display text NOT NULL,
    PRIMARY KEY (tenant_id, legal_entity_id, facility_id, source_kind, source_value),
    FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES satusehat_connections
);
