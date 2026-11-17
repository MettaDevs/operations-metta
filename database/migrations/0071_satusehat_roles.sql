-- SATUSEHAT has its own duties. Access to the organization directory does not grant access to the integration.
DELETE FROM public.security_privilege_permissions
WHERE privilege_code IN ('core.organization.view', 'core.organization.maintain')
  AND permission_code IN ('core.satusehat.read', 'core.satusehat.update');

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
VALUES ('core.satusehat.view', 'core', 'Pantau pengiriman SATUSEHAT', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('core.satusehat.administer', 'core', 'Kelola koneksi dan pengiriman SATUSEHAT', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('core.satusehat.view', 'core.satusehat.read'),
       ('core.satusehat.administer', 'core.satusehat.read'),
       ('core.satusehat.administer', 'core.satusehat.update');

INSERT INTO public.security_duties (code, app_id, name, created_at, updated_at)
VALUES ('core.satusehat.monitor', 'core', 'SATUSEHAT · Pemantau', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('core.satusehat.manage', 'core', 'SATUSEHAT · Sysadmin', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('core.satusehat.monitor', 'core.satusehat.view'),
       ('core.satusehat.manage', 'core.satusehat.administer'),
       ('core.access.manage', 'core.satusehat.administer');

INSERT INTO public.security_role_duties (role_id, duty_code)
SELECT id, 'core.satusehat.manage' FROM public.roles WHERE is_owner AND deleted_at IS NULL
ON CONFLICT DO NOTHING;

ALTER TABLE public.satusehat_encounters ADD COLUMN issue_resource_key text;
