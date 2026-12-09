-- Modul Imunisasi dan Kartu Menuju Sehat (KMS) anak di dalam healthcare: master kategori dan jenis vaksin (menggantikan
-- 49 kolom bit sistem lama), tautan vaksin ke barang persediaan per legal entity, profil kelahiran KMS pasien, catatan
-- tumbuh kembang pemeriksaan, dan transaksi imunisasi yang selaras dengan FHIR R4 Immunization SATUSEHAT.

-- 1. Katalog izin Vaksin dan Imunisasi/KMS ----------------------------------------------------------------------------

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('healthcare.vaccine.form', 'healthcare', 'Layar master vaksin', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.form', 'healthcare', 'Layar imunisasi dan KMS', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
VALUES ('healthcare.vaccine.read', 'healthcare', 'healthcare.vaccine.form', 'read', 'Lihat vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.vaccine.create', 'healthcare', 'healthcare.vaccine.form', 'create', 'Tambah vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.vaccine.update', 'healthcare', 'healthcare.vaccine.form', 'update', 'Ubah vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.vaccine.delete', 'healthcare', 'healthcare.vaccine.form', 'delete', 'Hapus vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.read', 'healthcare', 'healthcare.immunization.form', 'read',
        'Lihat imunisasi dan KMS', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.manage', 'healthcare', 'healthcare.immunization.form', 'update',
        'Kelola imunisasi dan KMS', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.vaccine.view', 'healthcare', 'Melihat master vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.vaccine.maintain', 'healthcare', 'Memelihara master vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.vaccine.retire', 'healthcare', 'Menghapus master vaksin',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.view', 'healthcare', 'Melihat imunisasi dan KMS',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.perform', 'healthcare', 'Mencatat imunisasi dan KMS',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('healthcare.vaccine.view', 'healthcare.vaccine.read'),
       ('healthcare.vaccine.maintain', 'healthcare.vaccine.read'),
       ('healthcare.vaccine.maintain', 'healthcare.vaccine.create'),
       ('healthcare.vaccine.maintain', 'healthcare.vaccine.update'),
       ('healthcare.vaccine.retire', 'healthcare.vaccine.read'),
       ('healthcare.vaccine.retire', 'healthcare.vaccine.delete'),
       ('healthcare.immunization.view', 'healthcare.immunization.read'),
       ('healthcare.immunization.perform', 'healthcare.immunization.read'),
       ('healthcare.immunization.perform', 'healthcare.immunization.manage'),
       ('healthcare.examination.view', 'healthcare.vaccine.read'),
       ('healthcare.examination.view', 'healthcare.immunization.read'),
       ('healthcare.examination.perform', 'healthcare.vaccine.read'),
       ('healthcare.examination.perform', 'healthcare.immunization.read'),
       ('healthcare.examination.perform', 'healthcare.immunization.manage')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_duties (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.immunization.inquire', 'healthcare', 'Lihat imunisasi dan KMS',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.immunization.manage', 'healthcare', 'Kelola imunisasi dan KMS',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('healthcare.clinical-setup.inquire', 'healthcare.vaccine.view'),
       ('healthcare.clinical-setup.manage', 'healthcare.vaccine.maintain'),
       ('healthcare.clinical-setup.manage', 'healthcare.vaccine.retire'),
       ('healthcare.examination.inquire', 'healthcare.vaccine.view'),
       ('healthcare.examination.manage', 'healthcare.vaccine.view'),
       ('healthcare.immunization.inquire', 'healthcare.immunization.view'),
       ('healthcare.immunization.manage', 'healthcare.immunization.perform')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_role_duties (role_id, duty_code)
SELECT r.id, d.code
FROM public.roles r
CROSS JOIN (VALUES ('healthcare.immunization.inquire'), ('healthcare.immunization.manage')) AS d(code)
WHERE r.is_owner AND r.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM public.core_module_installations i
              WHERE i.tenant_id = r.tenant_id AND i.module_id = 'healthcare' AND i.status = 'installed')
ON CONFLICT DO NOTHING;

UPDATE public.app_data_policies
SET protected_permissions = (
        SELECT json_agg(code ORDER BY code)
        FROM (SELECT jsonb_array_elements_text(protected_permissions::jsonb) AS code
              UNION
              SELECT unnest(ARRAY['healthcare.immunization.read', 'healthcare.immunization.manage'])) codes),
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.patient-unit';

-- 2. Master Kategori & Jenis Vaksin + Tautan Barang ------------------------------------------------------------------

CREATE TABLE public.sim_m_kategori_vaksin (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    kode character varying(40) NOT NULL,
    nama character varying(120) NOT NULL,
    urutan smallint DEFAULT 0 NOT NULL,
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_kategori_vaksin_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_kategori_vaksin_tenant_id_id_unique UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX sim_m_kategori_vaksin_kode_unique
    ON public.sim_m_kategori_vaksin USING btree (tenant_id, lower((kode)::text))
    WHERE (deleted_at IS NULL);

CREATE TABLE public.sim_m_vaksin (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    kategori_id uuid NOT NULL,
    kode character varying(60) NOT NULL,
    nama character varying(150) NOT NULL,
    kelompok_usia character varying(20) DEFAULT 'semua' NOT NULL,
    kode_cvx_group character varying(20),
    kode_cvx character varying(20),
    alasan_program character varying(30),
    nomor_dosis_bawaan smallint DEFAULT 1 NOT NULL,
    rute_kode character varying(20) DEFAULT 'IM' NOT NULL,
    dosis_bawaan numeric(10,3) DEFAULT 0.5 NOT NULL,
    satuan_dosis character varying(30) DEFAULT 'mL' NOT NULL,
    urutan smallint DEFAULT 0 NOT NULL,
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_vaksin_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_vaksin_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_vaksin_kelompok_usia_check CHECK (kelompok_usia IN ('anak', 'dewasa', 'semua')),
    CONSTRAINT sim_m_vaksin_alasan_program_check CHECK (
        alasan_program IS NULL
        OR alasan_program IN ('IM-Dasar', 'IM-Baduta', 'IM-SD', 'IM-WUS', 'IM-Tambahan', 'IM-Khusus', 'IM-Pilihan')
    ),
    CONSTRAINT sim_m_vaksin_rute_kode_check CHECK (rute_kode IN ('IM', 'PO', 'SC', 'ID')),
    CONSTRAINT sim_m_vaksin_nomor_dosis_check CHECK (nomor_dosis_bawaan > 0),
    CONSTRAINT sim_m_vaksin_dosis_check CHECK (dosis_bawaan > 0),
    CONSTRAINT sim_m_vaksin_kategori_foreign
        FOREIGN KEY (tenant_id, kategori_id) REFERENCES public.sim_m_kategori_vaksin(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_m_vaksin_kode_unique
    ON public.sim_m_vaksin USING btree (tenant_id, lower((kode)::text))
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_m_vaksin_kategori_index
    ON public.sim_m_vaksin USING btree (tenant_id, kategori_id, urutan, id)
    WHERE (deleted_at IS NULL);

CREATE TABLE public.sim_m_vaksin_obat (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    vaksin_id uuid NOT NULL,
    barang_id uuid NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_vaksin_obat_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_vaksin_obat_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_vaksin_obat_vaksin_foreign
        FOREIGN KEY (tenant_id, vaksin_id) REFERENCES public.sim_m_vaksin(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_m_vaksin_obat_barang_foreign
        FOREIGN KEY (tenant_id, legal_entity_id, barang_id)
        REFERENCES public.gd_m_barang(tenant_id, legal_entity_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_m_vaksin_obat_unique
    ON public.sim_m_vaksin_obat USING btree (tenant_id, legal_entity_id, vaksin_id)
    WHERE (deleted_at IS NULL);

-- 3. Profil Kelahiran KMS Pasien & Catatan Kunjungan KMS --------------------------------------------------------------

CREATE TABLE public.sim_m_pasien_kms (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    berat_lahir_kg numeric(5,2),
    panjang_lahir_cm numeric(5,1),
    anak_ke smallint,
    macam_persalinan character varying(50),
    penolong_persalinan character varying(100),
    tempat_persalinan character varying(50),
    catatan_0_5_jam character varying(200),
    catatan_6_48_jam character varying(200),
    catatan_3_7_hari character varying(200),
    catatan_8_28_hari character varying(200),
    asi_eksklusif character varying(20),
    vit_a_6_bulan boolean,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_pasien_kms_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_pasien_kms_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_pasien_kms_berat_check CHECK (berat_lahir_kg IS NULL OR berat_lahir_kg > 0),
    CONSTRAINT sim_m_pasien_kms_panjang_check CHECK (panjang_lahir_cm IS NULL OR panjang_lahir_cm > 0),
    CONSTRAINT sim_m_pasien_kms_anak_ke_check CHECK (anak_ke IS NULL OR anak_ke > 0),
    CONSTRAINT sim_m_pasien_kms_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_m_pasien_kms_pasien_unique
    ON public.sim_m_pasien_kms USING btree (tenant_id, pasien_id)
    WHERE (deleted_at IS NULL);

CREATE TABLE public.sim_tr_pemeriksaan_kms (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL,
    kepandaian character varying(500),
    makanan_anak character varying(500),
    asi_saat_ini character varying(30),
    nasihat character varying(500),
    catatan character varying(500),
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_pemeriksaan_kms_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_pemeriksaan_kms_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_pemeriksaan_kms_asi_check CHECK (
        asi_saat_ini IS NULL OR asi_saat_ini IN ('asi_eksklusif', 'asi_mpasi', 'non_asi')
    ),
    CONSTRAINT sim_tr_pemeriksaan_kms_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_pemeriksaan_kms_pemeriksaan_unique
    ON public.sim_tr_pemeriksaan_kms USING btree (tenant_id, pemeriksaan_id)
    WHERE (deleted_at IS NULL);

-- 4. Transaksi Imunisasi ---------------------------------------------------------------------------------------------

CREATE TABLE public.sim_tr_imunisasi (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    vaksin_id uuid,
    barang_id uuid,
    batch_id uuid,
    nama_vaksin character varying(150),
    status character varying(20) DEFAULT 'completed' NOT NULL,
    status_reason character varying(20),
    primary_source boolean DEFAULT true NOT NULL,
    report_origin character varying(20),
    tanggal_pemberian timestamp(0) without time zone NOT NULL,
    nomor_dosis smallint,
    dosis_jumlah numeric(10,3),
    dosis_satuan character varying(30),
    rute_kode character varying(20),
    lokasi_suntik character varying(60),
    no_batch character varying(100),
    tanggal_kedaluwarsa date,
    alasan_program character varying(30),
    kode_kfa character varying(20),
    kode_cvx_group character varying(20),
    kode_cvx character varying(20),
    pelaksana_nakes_id uuid,
    ada_kipi boolean DEFAULT false NOT NULL,
    gejala_kipi text,
    tanggal_kipi timestamp(0) without time zone,
    catatan text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_imunisasi_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_imunisasi_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_imunisasi_status_check CHECK (status IN ('completed', 'not-done')),
    CONSTRAINT sim_tr_imunisasi_report_origin_check CHECK (
        report_origin IS NULL OR report_origin IN ('provider', 'record', 'recall')
    ),
    CONSTRAINT sim_tr_imunisasi_rute_check CHECK (
        rute_kode IS NULL OR rute_kode IN ('IM', 'PO', 'SC', 'ID')
    ),
    CONSTRAINT sim_tr_imunisasi_alasan_program_check CHECK (
        alasan_program IS NULL
        OR alasan_program IN ('IM-Dasar', 'IM-Baduta', 'IM-SD', 'IM-WUS', 'IM-Tambahan', 'IM-Khusus', 'IM-Pilihan')
    ),
    CONSTRAINT sim_tr_imunisasi_nomor_dosis_check CHECK (nomor_dosis IS NULL OR nomor_dosis > 0),
    CONSTRAINT sim_tr_imunisasi_dosis_jumlah_check CHECK (dosis_jumlah IS NULL OR dosis_jumlah > 0),
    CONSTRAINT sim_tr_imunisasi_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_imunisasi_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_imunisasi_vaksin_foreign
        FOREIGN KEY (tenant_id, vaksin_id) REFERENCES public.sim_m_vaksin(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_imunisasi_barang_foreign
        FOREIGN KEY (tenant_id, legal_entity_id, barang_id)
        REFERENCES public.gd_m_barang(tenant_id, legal_entity_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_imunisasi_batch_foreign
        FOREIGN KEY (tenant_id, legal_entity_id, batch_id)
        REFERENCES public.gd_m_batch(tenant_id, legal_entity_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_imunisasi_nakes_foreign
        FOREIGN KEY (tenant_id, pelaksana_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX sim_tr_imunisasi_pemeriksaan_index
    ON public.sim_tr_imunisasi USING btree (tenant_id, pemeriksaan_id, tanggal_pemberian, id)
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_imunisasi_pasien_index
    ON public.sim_tr_imunisasi USING btree (tenant_id, pasien_id, tanggal_pemberian DESC, id)
    WHERE (deleted_at IS NULL);

-- 5. Trigger versi, aktor, dan change log ----------------------------------------------------------------------------

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'sim_m_kategori_vaksin',
        'sim_m_vaksin',
        'sim_m_vaksin_obat',
        'sim_m_pasien_kms',
        'sim_tr_pemeriksaan_kms',
        'sim_tr_imunisasi'
    ]
    LOOP
        EXECUTE format('CREATE TRIGGER bump_row_version BEFORE UPDATE ON public.%I
                            FOR EACH ROW EXECUTE FUNCTION public.coreerp_bump_row_version()', t);
        EXECUTE format('CREATE TRIGGER stamp_audit_actor BEFORE INSERT OR UPDATE ON public.%I
                            FOR EACH ROW EXECUTE FUNCTION public.coreerp_stamp_audit_actor()', t);
        EXECUTE format('CREATE TRIGGER log_change AFTER INSERT OR DELETE OR UPDATE ON public.%I
                            FOR EACH ROW EXECUTE FUNCTION public.coreerp_log_change()', t);
    END LOOP;
END;
$$;

INSERT INTO public.change_log_setup_tables (id, tenant_id, table_name, table_caption, log_insertion, log_modification,
                                            log_deletion, created_at, updated_at)
SELECT gen_random_uuid(), NULL, t.table_name, t.caption, 'all', 'all', 'all',
       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
FROM (VALUES ('sim_m_kategori_vaksin', 'Kategori vaksin'),
             ('sim_m_vaksin', 'Master vaksin'),
             ('sim_m_vaksin_obat', 'Tautan vaksin ke barang'),
             ('sim_m_pasien_kms', 'Profil kelahiran KMS pasien'),
             ('sim_tr_pemeriksaan_kms', 'Catatan tumbuh kembang KMS'),
             ('sim_tr_imunisasi', 'Pencatatan imunisasi')) AS t(table_name, caption)
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = t.table_name);

-- 6. Data acuan 17 kategori & 50 vaksin katalog Puskesmas + trigger instalasi ----------------------------------------

CREATE OR REPLACE FUNCTION public.sim_isi_acuan_imunisasi(p_tenant uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
    stamp timestamp(0) without time zone := now() AT TIME ZONE 'utc';
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sim_m_kategori_vaksin WHERE tenant_id = p_tenant) THEN
        INSERT INTO public.sim_m_kategori_vaksin (id, tenant_id, kode, nama, urutan, aktif, created_at, updated_at)
        SELECT gen_random_uuid(), p_tenant, k.kode, k.nama, k.urutan, true, stamp, stamp
        FROM (VALUES
            ('BCG', 'BCG', 1),
            ('HEPATITIS_B', 'Hepatitis B', 2),
            ('DPT_HB_HIB', 'DPT-HB-Hib', 3),
            ('HEXAVALEN', 'Heksavalen', 4),
            ('DTP', 'DTP / DTaP', 5),
            ('OPV', 'Polio Oral (OPV)', 6),
            ('IPV', 'Polio Suntik (IPV)', 7),
            ('PCV', 'Pneumokokus (PCV)', 8),
            ('ROTAVIRUS', 'Rotavirus', 9),
            ('ROTARIX', 'Rotarix', 10),
            ('MR', 'Campak & Rubela (MR)', 11),
            ('VALENINA', 'Valenina', 12),
            ('TD', 'Tetanus Difteri (Td)', 13),
            ('DT', 'Difteri Tetanus (DT)', 14),
            ('COVID', 'COVID-19', 15),
            ('JE', 'Japanese Encephalitis (JE)', 16),
            ('HPV', 'HPV', 17)
        ) AS k(kode, nama, urutan);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.sim_m_vaksin WHERE tenant_id = p_tenant) THEN
        INSERT INTO public.sim_m_vaksin (
            id, tenant_id, kategori_id, kode, nama, kelompok_usia, kode_cvx_group, kode_cvx,
            alasan_program, nomor_dosis_bawaan, rute_kode, dosis_bawaan, satuan_dosis, urutan, aktif,
            created_at, updated_at
        )
        SELECT gen_random_uuid(), p_tenant, kat.id, v.kode, v.nama, v.kelompok_usia, v.kode_cvx_group, v.kode_cvx,
               v.alasan_program, v.nomor_dosis_bawaan, v.rute_kode, v.dosis_bawaan, v.satuan_dosis, v.urutan, true,
               stamp, stamp
        FROM (VALUES
            ('BCG', 'BCG', 'BCG', 'anak', 'VG03', '19', 'IM-Dasar', 1, 'ID', 0.050, 'mL', 1),
            ('HEPATITIS_B', 'HB_0', 'Hepatitis B 0 (HB-0)', 'anak', 'VG45', '08', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 2),
            ('HEPATITIS_B', 'HB_1', 'Hepatitis B 1', 'semua', 'VG45', '45', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 3),
            ('HEPATITIS_B', 'HB_2', 'Hepatitis B 2', 'semua', 'VG45', '45', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 4),
            ('HEPATITIS_B', 'HB_3', 'Hepatitis B 3', 'semua', 'VG45', '45', 'IM-Dasar', 3, 'IM', 0.500, 'mL', 5),
            ('HEPATITIS_B', 'HEPATITIS_B_BOOSTER', 'Hepatitis B Booster', 'dewasa', 'VG45', '43', 'IM-Khusus', 4, 'IM', 1.000, 'mL', 6),
            ('DPT_HB_HIB', 'DPT_HB_HIB_1', 'DPT-HB-Hib 1', 'anak', NULL, '198', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 7),
            ('DPT_HB_HIB', 'DPT_HB_HIB_2', 'DPT-HB-Hib 2', 'anak', NULL, '198', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 8),
            ('DPT_HB_HIB', 'DPT_HB_HIB_3', 'DPT-HB-Hib 3', 'anak', NULL, '198', 'IM-Dasar', 3, 'IM', 0.500, 'mL', 9),
            ('DPT_HB_HIB', 'DPT_HB_HIB_4', 'DPT-HB-Hib 4 (Baduta)', 'anak', NULL, '198', 'IM-Baduta', 4, 'IM', 0.500, 'mL', 10),
            ('HEXAVALEN', 'HEXAVALEN_1', 'Heksavalen 1', 'anak', NULL, '146', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 11),
            ('HEXAVALEN', 'HEXAVALEN_2', 'Heksavalen 2', 'anak', NULL, '146', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 12),
            ('HEXAVALEN', 'HEXAVALEN_3', 'Heksavalen 3', 'anak', NULL, '146', 'IM-Dasar', 3, 'IM', 0.500, 'mL', 13),
            ('DTP', 'DTP_1', 'DTP 1', 'anak', NULL, '20', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 14),
            ('DTP', 'DTP_2', 'DTP 2', 'anak', NULL, '20', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 15),
            ('DTP', 'DTP_3', 'DTP 3', 'anak', NULL, '20', 'IM-Dasar', 3, 'IM', 0.500, 'mL', 16),
            ('DTP', 'DTP_4', 'DTP 4', 'anak', NULL, '20', 'IM-Baduta', 4, 'IM', 0.500, 'mL', 17),
            ('OPV', 'OPV_1', 'OPV 1 (Polio Oral 1)', 'anak', NULL, '02', 'IM-Dasar', 1, 'PO', 2.000, 'tetes', 18),
            ('OPV', 'OPV_2', 'OPV 2 (Polio Oral 2)', 'anak', NULL, '02', 'IM-Dasar', 2, 'PO', 2.000, 'tetes', 19),
            ('OPV', 'OPV_3', 'OPV 3 (Polio Oral 3)', 'anak', NULL, '02', 'IM-Dasar', 3, 'PO', 2.000, 'tetes', 20),
            ('OPV', 'OPV_4', 'OPV 4 (Polio Oral 4)', 'anak', NULL, '02', 'IM-Dasar', 4, 'PO', 2.000, 'tetes', 21),
            ('IPV', 'IPV_1', 'IPV 1 (Polio Suntik 1)', 'anak', NULL, '10', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 22),
            ('IPV', 'IPV_2', 'IPV 2 (Polio Suntik 2)', 'anak', NULL, '10', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 23),
            ('PCV', 'PCV_1', 'PCV 1', 'anak', NULL, '133', 'IM-Dasar', 1, 'IM', 0.500, 'mL', 24),
            ('PCV', 'PCV_2', 'PCV 2', 'anak', NULL, '133', 'IM-Dasar', 2, 'IM', 0.500, 'mL', 25),
            ('PCV', 'PCV_3', 'PCV 3', 'anak', NULL, '133', 'IM-Baduta', 3, 'IM', 0.500, 'mL', 26),
            ('PCV', 'PCV_4', 'PCV 4', 'anak', NULL, '133', 'IM-Pilihan', 4, 'IM', 0.500, 'mL', 27),
            ('ROTAVIRUS', 'ROTAVIRUS_1', 'Rotavirus 1', 'anak', NULL, '116', 'IM-Dasar', 1, 'PO', 2.000, 'mL', 28),
            ('ROTAVIRUS', 'ROTAVIRUS_2', 'Rotavirus 2', 'anak', NULL, '116', 'IM-Dasar', 2, 'PO', 2.000, 'mL', 29),
            ('ROTAVIRUS', 'ROTAVIRUS_3', 'Rotavirus 3', 'anak', NULL, '116', 'IM-Dasar', 3, 'PO', 2.000, 'mL', 30),
            ('ROTARIX', 'ROTARIX_1', 'Rotarix 1', 'anak', NULL, '119', 'IM-Dasar', 1, 'PO', 1.500, 'mL', 31),
            ('ROTARIX', 'ROTARIX_2', 'Rotarix 2', 'anak', NULL, '119', 'IM-Dasar', 2, 'PO', 1.500, 'mL', 32),
            ('MR', 'MR', 'Campak-Rubela (MR)', 'anak', NULL, '04', 'IM-Dasar', 1, 'SC', 0.500, 'mL', 33),
            ('MR', 'MR_2', 'Campak-Rubela (MR-2)', 'anak', NULL, '04', 'IM-Baduta', 2, 'SC', 0.500, 'mL', 34),
            ('MR', 'MR_BIAS', 'Campak-Rubela (MR BIAS)', 'anak', NULL, '04', 'IM-SD', 3, 'SC', 0.500, 'mL', 35),
            ('VALENINA', 'VALENINA_1', 'Valenina 1', 'semua', 'VG21', '21', 'IM-Pilihan', 1, 'SC', 0.500, 'mL', 36),
            ('VALENINA', 'VALENINA_2', 'Valenina 2', 'semua', 'VG21', '21', 'IM-Pilihan', 2, 'SC', 0.500, 'mL', 37),
            ('VALENINA', 'VALENINA_3', 'Valenina 3', 'semua', 'VG21', '21', 'IM-Pilihan', 3, 'SC', 0.500, 'mL', 38),
            ('TD', 'TD1', 'Td 1', 'semua', NULL, '09', 'IM-WUS', 1, 'IM', 0.500, 'mL', 39),
            ('TD', 'TD2', 'Td 2', 'semua', NULL, '09', 'IM-WUS', 2, 'IM', 0.500, 'mL', 40),
            ('TD', 'TD3', 'Td 3', 'semua', NULL, '09', 'IM-WUS', 3, 'IM', 0.500, 'mL', 41),
            ('TD', 'TD4', 'Td 4', 'semua', NULL, '09', 'IM-WUS', 4, 'IM', 0.500, 'mL', 42),
            ('TD', 'TD5', 'Td 5', 'semua', NULL, '09', 'IM-WUS', 5, 'IM', 0.500, 'mL', 43),
            ('DT', 'DT1_BIAS', 'DT 1 (BIAS)', 'anak', NULL, '28', 'IM-SD', 1, 'IM', 0.500, 'mL', 44),
            ('COVID', 'COVID_1', 'COVID-19 Dosis 1', 'semua', 'VG213', '213', 'IM-Khusus', 1, 'IM', 0.500, 'mL', 45),
            ('COVID', 'COVID_2', 'COVID-19 Dosis 2', 'semua', 'VG213', '213', 'IM-Khusus', 2, 'IM', 0.500, 'mL', 46),
            ('COVID', 'COVID_3', 'COVID-19 Dosis 3 (Booster)', 'dewasa', 'VG213', '213', 'IM-Khusus', 3, 'IM', 0.500, 'mL', 47),
            ('JE', 'JE', 'Japanese Encephalitis (JE)', 'anak', NULL, '134', 'IM-Khusus', 1, 'SC', 0.500, 'mL', 48),
            ('HPV', 'HPV_1', 'HPV 1', 'anak', NULL, '165', 'IM-SD', 1, 'IM', 0.500, 'mL', 49),
            ('HPV', 'HPV_2', 'HPV 2', 'anak', NULL, '165', 'IM-SD', 2, 'IM', 0.500, 'mL', 50)
        ) AS v(kategori_kode, kode, nama, kelompok_usia, kode_cvx_group, kode_cvx,
               alasan_program, nomor_dosis_bawaan, rute_kode, dosis_bawaan, satuan_dosis, urutan)
        JOIN public.sim_m_kategori_vaksin kat
          ON kat.tenant_id = p_tenant AND kat.kode = v.kategori_kode AND kat.deleted_at IS NULL;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sim_isi_acuan_imunisasi_saat_dipasang() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM public.sim_isi_acuan_imunisasi(NEW.tenant_id);
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS sim_isi_acuan_imunisasi ON public.core_module_installations;
CREATE TRIGGER sim_isi_acuan_imunisasi
    AFTER INSERT OR UPDATE OF status ON public.core_module_installations
    FOR EACH ROW WHEN (NEW.module_id = 'healthcare' AND NEW.status = 'installed')
    EXECUTE FUNCTION public.sim_isi_acuan_imunisasi_saat_dipasang();

SELECT public.sim_isi_acuan_imunisasi(i.tenant_id)
FROM public.core_module_installations i
WHERE i.module_id = 'healthcare' AND i.status = 'installed';

-- 7. Menu Shell: Setup → Klinis → Vaksin -----------------------------------------------------------------------------

UPDATE public.apps a
SET navigation = (
        SELECT jsonb_agg(
                   CASE WHEN g->>'id' = 'setup'
                        THEN jsonb_set(g, '{items}', coalesce(g->'items', '[]'::jsonb) || coalesce((
                            SELECT jsonb_agg(item)
                            FROM jsonb_array_elements('[
                                {"id":"vaccines","label":"Vaksin","href":"/healthcare/clinical/vaccines","section":"Klinis","permission":"healthcare.vaccine.read","keywords":["vaksin","imunisasi","kms"]}]'::jsonb) AS added(item)
                            WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(g->'items', '[]'::jsonb)) existing
                                              WHERE existing->>'id' = added.item->>'id')), '[]'::jsonb))
                        ELSE g END
                   ORDER BY ordinal)
        FROM jsonb_array_elements(a.navigation) WITH ORDINALITY AS groups(g, ordinal)),
    updated_at = now() AT TIME ZONE 'utc'
WHERE a.id = 'healthcare'
  AND jsonb_typeof(a.navigation) = 'array';
