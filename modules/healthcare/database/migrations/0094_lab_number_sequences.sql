UPDATE public.app_number_sequence_references
SET default_settings = '{"minimum_number":1,"maximum_number":999999,"segments":[{"type":"year"},{"type":"constant","value":"LAB-"},{"type":"scope"},{"type":"constant","value":"-"},{"type":"number","length":6}]}',
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.lab-order-number';

UPDATE public.app_number_sequence_references
SET default_settings = '{"minimum_number":1,"maximum_number":999999,"segments":[{"type":"year"},{"type":"constant","value":"SMP-"},{"type":"scope"},{"type":"constant","value":"-"},{"type":"number","length":6}]}',
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.lab-sample-number';

UPDATE public.tenant_number_sequences s
SET segments = r.default_settings::jsonb->'segments',
    updated_at = now() AT TIME ZONE 'utc'
FROM public.app_number_sequence_references r
WHERE r.id = s.reference_id
  AND r.code IN ('healthcare.lab-order-number', 'healthcare.lab-sample-number');

INSERT INTO public.tenant_number_sequences (
    id, tenant_id, reference_id, scope_type, operating_unit_id,
    status, is_continuous, allow_automatic, allow_manual,
    preallocation_enabled, preallocation_quantity,
    minimum_number, maximum_number, segments, reset_period,
    allow_lower_number, allow_higher_number, created_at, updated_at, version
)
SELECT gen_random_uuid(),
       u.tenant_id,
       r.id,
       'operating_unit',
       u.organization_id,
       'active',
       false,
       true,
       false,
       true,
       20,
       1,
       999999,
       r.default_settings->'segments',
       'never',
       false,
       false,
       now() AT TIME ZONE 'utc',
       now() AT TIME ZONE 'utc',
       1
FROM public.operating_units u
JOIN public.core_module_installations m
  ON m.tenant_id = u.tenant_id
 AND m.module_id = 'healthcare'
JOIN public.app_number_sequence_references r
  ON r.code IN ('healthcare.lab-order-number', 'healthcare.lab-sample-number')
WHERE NOT EXISTS (
      SELECT 1
      FROM public.tenant_number_sequences s
      WHERE s.tenant_id = u.tenant_id
        AND s.reference_id = r.id
        AND s.scope_type = 'operating_unit'
        AND s.operating_unit_id = u.organization_id
        AND s.status = 'active'
  );
