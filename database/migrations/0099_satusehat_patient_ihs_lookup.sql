CREATE INDEX satusehat_patient_ihs_lookup
    ON public.satusehat_identities (tenant_id, legal_entity_id, facility_id, ihs)
    WHERE resource_type = 'Patient';
