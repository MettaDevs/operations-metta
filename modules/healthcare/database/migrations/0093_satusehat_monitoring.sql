-- Registration and examination roles monitor transmissions within their existing unit scope.
INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('healthcare.visit.view', 'core.satusehat.read'),
       ('healthcare.visit.register', 'core.satusehat.read'),
       ('healthcare.visit.void', 'core.satusehat.read'),
       ('healthcare.examination.view', 'core.satusehat.read'),
       ('healthcare.examination.perform', 'core.satusehat.read')
ON CONFLICT DO NOTHING;

-- Standalone SATUSEHAT duties can be assigned with the same unit scope in the role editor.
UPDATE public.app_data_policies
SET protected_permissions = (
        SELECT json_agg(code ORDER BY code)
        FROM (SELECT jsonb_array_elements_text(protected_permissions::jsonb) AS code
              UNION
              SELECT unnest(ARRAY['core.satusehat.read', 'core.satusehat.update'])) codes),
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.patient-unit';
