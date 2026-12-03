-- Module pengadaan tahap 1: kerangka module dan master kategori pengadaan.
-- Module ini mengisi sisi sourcing pengadaan (kategori, kualifikasi vendor, HPS, permintaan penawaran, seleksi vendor).
-- Purchase order, penerimaan, faktur, dan pembayaran vendor tetap milik Core (src/foundation/purchasing/). Fitur yang
-- juga dibutuhkan module lain ditaruh di Core, bukan di sini (keputusan pemilik produk, 26 November 2026).
--
-- 1. Katalog module: app, entry point, permission, privilege, duty, dan menu. Nama yang tampil di layar datang dari
--    baris ini.
-- 2. Kategori pengadaan (pgd_m_kategori_pengadaan): master setup kecil per tenant, misalnya Pengadaan Barang,
--    Pengadaan Jasa, dan Pengadaan Aset. Kodenya pendek dan diketik pengguna, tanpa number sequence.
--
-- Tidak ada baris yang dihapus fisik: tabel membawa deleted_at, dan indeks unik kode bisnis parsial.

-- 1. Katalog -------------------------------------------------------------------------------------------------------

INSERT INTO public.apps (id, name, version, status, database_name, description, has_ui, icon, created_at, updated_at)
VALUES ('procurement', 'Pengadaan', '0.1.0', 'active', NULL,
        'Kategori pengadaan, kualifikasi vendor, dan permintaan penawaran.', true, 'clipboard-list',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('procurement.procurement-category.form', 'procurement', 'Layar kategori pengadaan', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
SELECT p.code, 'procurement', 'procurement.procurement-category.form', p.level, p.name, now() AT TIME ZONE 'utc',
       now() AT TIME ZONE 'utc'
FROM (VALUES ('procurement.procurement-category.read', 'read', 'Lihat kategori pengadaan'),
             ('procurement.procurement-category.create', 'create', 'Tambah kategori pengadaan'),
             ('procurement.procurement-category.update', 'update', 'Ubah kategori pengadaan'),
             ('procurement.procurement-category.delete', 'delete', 'Hapus kategori pengadaan')) AS p(code, level, name)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
SELECT p.code, 'procurement', p.name, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES ('procurement.procurement-category.view', 'Melihat kategori pengadaan'),
             ('procurement.procurement-category.maintain', 'Memelihara kategori pengadaan'),
             ('procurement.procurement-category.retire', 'Menghapus kategori pengadaan')) AS p(code, name)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('procurement.procurement-category.view', 'procurement.procurement-category.read'),
       ('procurement.procurement-category.maintain', 'procurement.procurement-category.read'),
       ('procurement.procurement-category.maintain', 'procurement.procurement-category.create'),
       ('procurement.procurement-category.maintain', 'procurement.procurement-category.update'),
       ('procurement.procurement-category.retire', 'procurement.procurement-category.read'),
       ('procurement.procurement-category.retire', 'procurement.procurement-category.delete')
ON CONFLICT DO NOTHING;

-- Lihat untuk siapa pun yang perlu tahu setelan pengadaan; kelola untuk admin pengadaan.
INSERT INTO public.security_duties (code, app_id, name, created_at, updated_at)
SELECT d.code, 'procurement', d.name, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES ('procurement.setup.inquire', 'Lihat setelan pengadaan'),
             ('procurement.setup.manage', 'Kelola setelan pengadaan')) AS d(code, name)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('procurement.setup.inquire', 'procurement.procurement-category.view'),
       ('procurement.setup.manage', 'procurement.procurement-category.maintain'),
       ('procurement.setup.manage', 'procurement.procurement-category.retire')
ON CONFLICT DO NOTHING;

-- Grup rail sama dengan folder area di src/: `dashboard/`, lalu Setup yang mengumpulkan halaman pengaturan dengan
-- judul bagian mengikuti foldernya.
UPDATE public.apps
SET navigation = '[{"id":"dashboard","label":"Dashboard","icon":"layout-dashboard","items":[
        {"id":"dashboard","label":"Dashboard","href":"/procurement/dashboard"}]},
    {"id":"setup","label":"Setup","icon":"settings","items":[
        {"id":"procurement-categories","label":"Kategori pengadaan","href":"/procurement/sourcing/procurement-categories","section":"Pengadaan","permission":"procurement.procurement-category.read"}]}]'::jsonb,
    updated_at = now() AT TIME ZONE 'utc'
WHERE id = 'procurement';

-- 2. Kategori pengadaan --------------------------------------------------------------------------------------------

CREATE TABLE public.pgd_m_kategori_pengadaan (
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
    CONSTRAINT pgd_m_kategori_pengadaan_pkey PRIMARY KEY (id),
    CONSTRAINT pgd_m_kategori_pengadaan_tenant_id_id_unique UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX pgd_m_kategori_pengadaan_kode_unique
    ON public.pgd_m_kategori_pengadaan USING btree (tenant_id, lower((kode)::text)) WHERE (deleted_at IS NULL);

CREATE TRIGGER bump_row_version BEFORE UPDATE ON public.pgd_m_kategori_pengadaan
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_bump_row_version();
CREATE TRIGGER stamp_audit_actor BEFORE INSERT OR UPDATE ON public.pgd_m_kategori_pengadaan
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_stamp_audit_actor();
CREATE TRIGGER log_change AFTER INSERT OR DELETE OR UPDATE ON public.pgd_m_kategori_pengadaan
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_log_change();

-- Didaftarkan tanpa dicatat bawaan; tenant menyalakannya sendiri di log perubahan (lihat Core 0066).
INSERT INTO public.change_log_setup_tables (id, tenant_id, table_name, table_caption, log_insertion, log_modification,
                                            log_deletion, created_at, updated_at)
SELECT gen_random_uuid(), NULL, 'pgd_m_kategori_pengadaan', 'Kategori pengadaan', 'none', 'none', 'none',
       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = 'pgd_m_kategori_pengadaan');
