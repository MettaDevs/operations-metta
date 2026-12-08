-- Section bawaan LAB (jenis laboratorium) per tenant yang memasang healthcare, agar alur Laboratorium langsung siap
-- dipakai tanpa membuat section secara manual lebih dulu.

CREATE OR REPLACE FUNCTION public.sim_isi_section_lab_bawaan(target_tenant uuid) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    default_unit_id uuid;
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.sim_m_section
        WHERE tenant_id = target_tenant AND deleted_at IS NULL
          AND (jenis = 'laboratorium' OR lower(kode) = 'lab')
    ) THEN
        RETURN;
    END IF;

    SELECT o.id INTO default_unit_id
    FROM public.organizations o
    JOIN public.operating_units u ON u.organization_id = o.id AND u.tenant_id = o.tenant_id
    WHERE o.tenant_id = target_tenant AND o.status = 'active'
    ORDER BY o.created_at NULLS FIRST, o.id
    LIMIT 1;

    IF default_unit_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.sim_m_section
        WHERE tenant_id = target_tenant AND operating_unit_id = default_unit_id
          AND lower(nama) = 'lab' AND deleted_at IS NULL
    ) THEN
        INSERT INTO public.sim_m_section
            (id, tenant_id, operating_unit_id, kode, nama, jenis, kode_no_bukti, mode_antrean, awalan_antrean, aktif, created_at, updated_at)
        VALUES
            (gen_random_uuid(), target_tenant, default_unit_id, 'LAB', 'LAB', 'laboratorium', 'LAB', 'bersama', 'L', true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sim_isi_acuan_lab() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.module_id = 'healthcare' AND NEW.status = 'installed' THEN
        PERFORM public.sim_isi_acuan_lab_tenant(NEW.tenant_id);
        PERFORM public.sim_isi_section_lab_bawaan(NEW.tenant_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sim_isi_section_lab_unit() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.core_module_installations
        WHERE tenant_id = NEW.tenant_id AND module_id = 'healthcare' AND status = 'installed'
    ) THEN
        PERFORM public.sim_isi_section_lab_bawaan(NEW.tenant_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sim_isi_section_lab_unit ON public.operating_units;
CREATE TRIGGER sim_isi_section_lab_unit
    AFTER INSERT ON public.operating_units
    FOR EACH ROW EXECUTE FUNCTION public.sim_isi_section_lab_unit();

DO $$
DECLARE
    rec record;
BEGIN
    FOR rec IN SELECT DISTINCT tenant_id FROM public.core_module_installations
               WHERE module_id = 'healthcare' AND status = 'installed'
    LOOP
        PERFORM public.sim_isi_section_lab_bawaan(rec.tenant_id);
    END LOOP;
END;
$$;
