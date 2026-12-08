-- Dukungan panel kiri pemeriksaan rawat jalan: dokumen pasien tervalidasi dengan S3-native object storage, penanda
-- sumber CPPT (SIMPUS vs RME lama), observasi SOAP lanjutan kunjungan, penanda CKG, dan bidang risiko kehamilan KSPR.

-- 1. Dokumen pasien --------------------------------------------------------------------------------------------------

CREATE TABLE public.sim_m_pasien_dokumen (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    registrasi_id uuid,
    kategori character varying(100) NOT NULL,
    nama_dokumen character varying(200) NOT NULL,
    nama_file character varying(255) NOT NULL,
    mime_type character varying(64) NOT NULL,
    ukuran_byte integer NOT NULL,
    sha256 character(64) NOT NULL,
    storage_driver character varying(20) DEFAULT 'database' NOT NULL,
    storage_bucket character varying(150),
    storage_key character varying(512),
    isi bytea,
    diunggah_oleh_user_id uuid,
    diunggah_pada timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_pasien_dokumen_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_pasien_dokumen_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_pasien_dokumen_mime_check CHECK (
        mime_type IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
    ),
    CONSTRAINT sim_m_pasien_dokumen_size_check CHECK (ukuran_byte > 0 AND ukuran_byte <= 5242880),
    CONSTRAINT sim_m_pasien_dokumen_storage_driver_check CHECK (
        storage_driver IN ('s3', 'database')
    ),
    CONSTRAINT sim_m_pasien_dokumen_storage_payload_check CHECK (
        (storage_driver = 'database' AND isi IS NOT NULL AND storage_key IS NULL)
        OR (storage_driver = 's3' AND isi IS NULL AND storage_key IS NOT NULL)
    ),
    CONSTRAINT sim_m_pasien_dokumen_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_m_pasien_dokumen_registrasi_foreign
        FOREIGN KEY (tenant_id, registrasi_id) REFERENCES public.sim_tr_registrasi(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX sim_m_pasien_dokumen_pasien_index
    ON public.sim_m_pasien_dokumen USING btree (tenant_id, pasien_id, diunggah_pada, id)
    WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX sim_m_pasien_dokumen_storage_key_unique
    ON public.sim_m_pasien_dokumen USING btree (tenant_id, storage_key)
    WHERE (storage_key IS NOT NULL AND deleted_at IS NULL);

-- 2. Sumber CPPT bawaan dan riwayat CPPT RME eksternal ---------------------------------------------------------------

ALTER TABLE public.sim_tr_pemeriksaan
    ADD COLUMN IF NOT EXISTS sumber character varying(40) DEFAULT 'SIMPUS' NOT NULL;

ALTER TABLE public.sim_tr_pemeriksaan
    DROP CONSTRAINT IF EXISTS sim_tr_pemeriksaan_sumber_check,
    ADD CONSTRAINT sim_tr_pemeriksaan_sumber_check CHECK (btrim(sumber::text) <> '');

-- Riwayat CPPT migrasi saat menggantikan RME lama agar penanda sumber (mis. RME LAMA) tampil di samping SIMPUS tanpa
-- mencemari tabel antrean atau tagihan operasional.
CREATE TABLE public.sim_tr_cppt_riwayat_eksternal (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    sumber character varying(40) NOT NULL,
    referensi_eksternal character varying(120),
    unit_nama character varying(150) NOT NULL,
    no_registrasi character varying(60) NOT NULL,
    tanggal_waktu timestamp(0) without time zone NOT NULL,
    ppa_nama character varying(150),
    dokter_nama character varying(150),
    keluhan_utama text,
    keluhan_tambahan text,
    riwayat_sekarang text,
    riwayat_dahulu text,
    riwayat_keluarga text,
    kesadaran character varying(80),
    sistole smallint,
    diastole smallint,
    tinggi_badan numeric(5,1),
    berat_badan numeric(5,1),
    lingkar_perut numeric(5,1),
    detak_nadi smallint,
    nafas smallint,
    oksigenasi smallint,
    suhu numeric(4,1),
    skala_nyeri smallint,
    asesmen text,
    terapi_obat text,
    terapi_non_obat text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_cppt_riwayat_eksternal_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_cppt_riwayat_eksternal_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_cppt_riwayat_eksternal_sumber_check CHECK (btrim(sumber::text) <> ''),
    CONSTRAINT sim_tr_cppt_riwayat_eksternal_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX sim_tr_cppt_riwayat_eksternal_pasien_index
    ON public.sim_tr_cppt_riwayat_eksternal USING btree (tenant_id, pasien_id, tanggal_waktu DESC, id)
    WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX sim_tr_cppt_riwayat_eksternal_ref_unique
    ON public.sim_tr_cppt_riwayat_eksternal USING btree (tenant_id, pasien_id, sumber, referensi_eksternal)
    WHERE (referensi_eksternal IS NOT NULL AND deleted_at IS NULL);

-- 3. Catatan observasi SOAP lanjutan per pemeriksaan -----------------------------------------------------------------

CREATE TABLE public.sim_tr_pemeriksaan_observasi (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL,
    judul character varying(150) NOT NULL,
    dicatat_pada timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    subjektif text,
    objektif text,
    asesmen text,
    perencanaan text,
    dibuat_oleh_nakes_id uuid,
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_pemeriksaan_observasi_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_pemeriksaan_observasi_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_pemeriksaan_observasi_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_pemeriksaan_observasi_nakes_foreign
        FOREIGN KEY (tenant_id, dibuat_oleh_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX sim_tr_pemeriksaan_observasi_exam_index
    ON public.sim_tr_pemeriksaan_observasi USING btree (tenant_id, pemeriksaan_id, dicatat_pada DESC)
    WHERE (deleted_at IS NULL);

-- 4. Penanda CKG & bidang KSPR siap form KIA di registrasi -----------------------------------------------------------

ALTER TABLE public.sim_tr_registrasi
    ADD COLUMN IF NOT EXISTS ckg_ditandai boolean DEFAULT false NOT NULL,
    ADD COLUMN IF NOT EXISTS ckg_ditandai_pada timestamp(0) without time zone,
    ADD COLUMN IF NOT EXISTS ckg_ditandai_oleh_user_id uuid,
    ADD COLUMN IF NOT EXISTS kspr_skor smallint,
    ADD COLUMN IF NOT EXISTS kspr_status character varying(100),
    ADD COLUMN IF NOT EXISTS kspr_warna character varying(20);

-- 5. Trigger dan change log ------------------------------------------------------------------------------------------

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['sim_m_pasien_dokumen', 'sim_tr_cppt_riwayat_eksternal',
                             'sim_tr_pemeriksaan_observasi']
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
FROM (VALUES ('sim_m_pasien_dokumen', 'Dokumen pasien'),
             ('sim_tr_cppt_riwayat_eksternal', 'Riwayat CPPT RME eksternal'),
             ('sim_tr_pemeriksaan_observasi', 'Catatan observasi SOAP pemeriksaan')) AS t(table_name, caption)
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = t.table_name);
