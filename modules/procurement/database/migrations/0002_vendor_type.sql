-- Jenis vendor: master setup kecil per tenant untuk mengelompokkan vendor pengadaan, misalnya Supplier, Distributor,
-- Kontraktor, atau Penyedia jasa. Kodenya pendek dan diketik pengguna, tanpa number sequence. Vendor sendiri tetap
-- milik Core (src/foundation/purchasing/); jenis vendor nanti dipasang ke profil pengadaan vendor di module ini.
--
-- 1. Katalog izin: entry point, permission, dan privilege jenis vendor, masuk duty setelan pengadaan yang sudah ada.
-- 2. pgd_m_jenis_vendor.
-- 3. Menu: Setup → Vendor → Jenis vendor.

-- 1. Katalog izin --------------------------------------------------------------------------------------------------

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('procurement.vendor-type.form', 'procurement', 'Layar jenis vendor', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
SELECT p.code, 'procurement', 'procurement.vendor-type.form', p.level, p.name, now() AT TIME ZONE 'utc',
       now() AT TIME ZONE 'utc'
FROM (VALUES ('procurement.vendor-type.read', 'read', 'Lihat jenis vendor'),
             ('procurement.vendor-type.create', 'create', 'Tambah jenis vendor'),
             ('procurement.vendor-type.update', 'update', 'Ubah jenis vendor'),
             ('procurement.vendor-type.delete', 'delete', 'Hapus jenis vendor')) AS p(code, level, name)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
SELECT p.code, 'procurement', p.name, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES ('procurement.vendor-type.view', 'Melihat jenis vendor'),
             ('procurement.vendor-type.maintain', 'Memelihara jenis vendor'),
             ('procurement.vendor-type.retire', 'Menghapus jenis vendor')) AS p(code, name)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('procurement.vendor-type.view', 'procurement.vendor-type.read'),
       ('procurement.vendor-type.maintain', 'procurement.vendor-type.read'),
       ('procurement.vendor-type.maintain', 'procurement.vendor-type.create'),
       ('procurement.vendor-type.maintain', 'procurement.vendor-type.update'),
       ('procurement.vendor-type.retire', 'procurement.vendor-type.read'),
       ('procurement.vendor-type.retire', 'procurement.vendor-type.delete')
ON CONFLICT DO NOTHING;

-- Duty setelan pengadaan yang sudah dipegang role ikut membawa jenis vendor, jadi tidak ada role yang perlu diubah.
INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('procurement.setup.inquire', 'procurement.vendor-type.view'),
       ('procurement.setup.manage', 'procurement.vendor-type.maintain'),
       ('procurement.setup.manage', 'procurement.vendor-type.retire')
ON CONFLICT DO NOTHING;

-- 2. Jenis vendor --------------------------------------------------------------------------------------------------

CREATE TABLE public.pgd_m_jenis_vendor (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    kode character varying(20) NOT NULL,
    nama character varying(150) NOT NULL,
    keterangan character varying(500),
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT pgd_m_jenis_vendor_pkey PRIMARY KEY (id),
    CONSTRAINT pgd_m_jenis_vendor_tenant_id_id_unique UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX pgd_m_jenis_vendor_kode_unique
    ON public.pgd_m_jenis_vendor USING btree (tenant_id, lower((kode)::text)) WHERE (deleted_at IS NULL);

CREATE TRIGGER bump_row_version BEFORE UPDATE ON public.pgd_m_jenis_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_bump_row_version();
CREATE TRIGGER stamp_audit_actor BEFORE INSERT OR UPDATE ON public.pgd_m_jenis_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_stamp_audit_actor();
CREATE TRIGGER log_change AFTER INSERT OR DELETE OR UPDATE ON public.pgd_m_jenis_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_log_change();

-- Didaftarkan tanpa dicatat bawaan; tenant menyalakannya sendiri di log perubahan (lihat Core 0066).
INSERT INTO public.change_log_setup_tables (id, tenant_id, table_name, table_caption, log_insertion, log_modification,
                                            log_deletion, created_at, updated_at)
SELECT gen_random_uuid(), NULL, 'pgd_m_jenis_vendor', 'Jenis vendor', 'none', 'none', 'none',
       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = 'pgd_m_jenis_vendor');

-- 3. Menu ----------------------------------------------------------------------------------------------------------

UPDATE public.apps a
SET navigation = (
        SELECT jsonb_agg(
                   CASE WHEN g->>'id' = 'setup'
                        THEN jsonb_set(g, '{items}', coalesce(g->'items', '[]'::jsonb) || coalesce((
                            SELECT jsonb_agg(item)
                            FROM jsonb_array_elements('[
                                {"id":"vendor-types","label":"Jenis vendor","href":"/procurement/vendor/vendor-types","section":"Vendor","permission":"procurement.vendor-type.read"}]'::jsonb) AS added(item)
                            WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(g->'items', '[]'::jsonb)) existing
                                              WHERE existing->>'id' = added.item->>'id')), '[]'::jsonb))
                        ELSE g END
                   ORDER BY ordinal)
        FROM jsonb_array_elements(a.navigation) WITH ORDINALITY AS groups(g, ordinal)),
    updated_at = now() AT TIME ZONE 'utc'
WHERE a.id = 'procurement';
