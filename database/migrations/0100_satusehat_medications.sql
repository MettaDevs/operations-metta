CREATE TABLE satusehat_medications (
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    facility_id uuid NOT NULL,
    medication_key text NOT NULL,
    remote_id text,
    payload_hash text,
    create_pending boolean NOT NULL DEFAULT false,
    PRIMARY KEY (tenant_id, legal_entity_id, facility_id, medication_key),
    FOREIGN KEY (tenant_id, legal_entity_id, facility_id) REFERENCES satusehat_connections
);
