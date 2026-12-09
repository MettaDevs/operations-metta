-- Modul KIA (Buku Pink Kemenkes: Data Dasar Ibu Hamil, Kunjungan ANC K1-K6, Skrining KSPR Poedji Rochjati,
-- Skrining Pre-Eklampsia, Lab Auto-Sync, dan Kunjungan Nifas PNC KF1-KF4) berbasis EpisodeOfCare SATUSEHAT.

-- 1. Katalog izin KIA -------------------------------------------------------------------------------------------------

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('healthcare.kia.form', 'healthcare', 'Layar KIA, ANC, dan PNC', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
VALUES ('healthcare.kia.read', 'healthcare', 'healthcare.kia.form', 'read', 'Lihat layanan KIA',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.kia.manage', 'healthcare', 'healthcare.kia.form', 'update', 'Kelola data ibu hamil, ANC, dan PNC',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.kia.view', 'healthcare', 'Melihat catatan KIA pasien',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.kia.perform', 'healthcare', 'Mencatat layanan KIA ibu hamil dan nifas',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('healthcare.kia.view', 'healthcare.kia.read'),
       ('healthcare.kia.perform', 'healthcare.kia.read'),
       ('healthcare.kia.perform', 'healthcare.kia.manage'),
       ('healthcare.examination.view', 'healthcare.kia.read'),
       ('healthcare.examination.perform', 'healthcare.kia.read'),
       ('healthcare.examination.perform', 'healthcare.kia.manage')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_duties (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.kia.inquire', 'healthcare', 'Lihat layanan KIA',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.kia.manage', 'healthcare', 'Kelola layanan KIA',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('healthcare.kia.inquire', 'healthcare.kia.view'),
       ('healthcare.kia.manage', 'healthcare.kia.perform')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_role_duties (role_id, duty_code)
SELECT r.id, d.code
FROM public.roles r
CROSS JOIN (VALUES ('healthcare.kia.inquire'), ('healthcare.kia.manage')) AS d(code)
WHERE r.is_owner AND r.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM public.core_module_installations i
              WHERE i.tenant_id = r.tenant_id AND i.module_id = 'healthcare' AND i.status = 'installed')
ON CONFLICT DO NOTHING;

UPDATE public.app_data_policies
SET protected_permissions = (
        SELECT json_agg(code ORDER BY code)
        FROM (SELECT jsonb_array_elements_text(protected_permissions::jsonb) AS code
              UNION
              SELECT unnest(ARRAY['healthcare.kia.read', 'healthcare.kia.manage'])) codes),
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.patient-unit';

-- 2. Data Dasar Ibu Hamil / Siklus Kehamilan (EpisodeOfCare) ----------------------------------------------------------

CREATE TABLE public.sim_tr_kia_episode (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    operating_unit_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    registrasi_id uuid,
    pemeriksaan_id uuid,
    dokter_id uuid,
    asisten_bidan_id uuid,
    perawat_id uuid,
    kehamilan_ke smallint NOT NULL,
    status character varying(20) DEFAULT 'aktif' NOT NULL,
    alasan_tutup character varying(40),
    tanggal_mulai date NOT NULL,
    tanggal_selesai date,
    tanggal_bersalin date,
    hpht date,
    hpl date,
    buku_kia character varying(20),
    tgl_terima_buku_kia date,
    golongan_darah character varying(5),
    rhesus character varying(10),
    gravida smallint,
    partus smallint,
    abortus smallint,
    anak_hidup smallint,
    lahir_mati smallint,
    lahir_kurang_bulan smallint,
    jarak_kehamilan_bulan smallint,
    tgl_persalinan_sebelumnya date,
    cara_persalinan_terakhir character varying(80),
    penolong_terakhir character varying(80),
    status_tt_terakhir character varying(20),
    riwayat_kb_terakhir character varying(100),
    berat_sebelum_hamil numeric(5,2),
    tinggi_badan numeric(5,2),
    imt_pra_hamil numeric(5,2),
    kategori_imt character varying(30),
    target_kenaikan_bb_min numeric(4,1),
    target_kenaikan_bb_max numeric(4,1),
    suami_nama character varying(150),
    suami_nik character varying(20),
    suami_umur smallint,
    suami_telp character varying(40),
    suami_pekerjaan character varying(100),
    rencana_penolong character varying(80),
    rencana_tempat_lahir character varying(120),
    rencana_pendamping character varying(100),
    rencana_transportasi character varying(100),
    rencana_pendonor character varying(150),
    gol_darah_pendonor character varying(10),
    p4k_stiker boolean DEFAULT false NOT NULL,
    ikut_kelas_ibu boolean DEFAULT false NOT NULL,
    nama_kader character varying(120),
    posyandu character varying(120),
    disabilitas boolean DEFAULT false NOT NULL,
    keterangan_disabilitas text,
    riwayat_komplikasi text,
    riwayat_penyakit_kronis text,
    riwayat_penyakit_keluarga text,
    perilaku_berisiko jsonb DEFAULT '[]'::jsonb NOT NULL,
    sanitasi_layak jsonb DEFAULT '{}'::jsonb NOT NULL,
    kspr_skor smallint DEFAULT 2 NOT NULL,
    kspr_kategori character varying(60) DEFAULT 'Kehamilan Risiko Rendah (KRR)' NOT NULL,
    kspr_warna character varying(20) DEFAULT '#16a34a' NOT NULL,
    kspr_faktor jsonb DEFAULT '[]'::jsonb NOT NULL,
    catatan text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_kia_episode_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_kia_episode_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_kia_episode_kehamilan_ke_check CHECK (kehamilan_ke > 0),
    CONSTRAINT sim_tr_kia_episode_status_check CHECK (status IN ('aktif', 'selesai', 'batal')),
    CONSTRAINT sim_tr_kia_episode_alasan_tutup_check CHECK (
        alasan_tutup IS NULL
        OR alasan_tutup IN ('melahirkan', 'abortus', 'hilang_follow_up', 'pindah', 'selesai_nifas', 'batal')
    ),
    CONSTRAINT sim_tr_kia_episode_buku_kia_check CHECK (
        buku_kia IS NULL OR buku_kia IN ('punya', 'tidak', 'hilang')
    ),
    CONSTRAINT sim_tr_kia_episode_rhesus_check CHECK (
        rhesus IS NULL OR rhesus IN ('positif', 'negatif')
    ),
    CONSTRAINT sim_tr_kia_episode_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_episode_registrasi_foreign
        FOREIGN KEY (tenant_id, registrasi_id) REFERENCES public.sim_tr_registrasi(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_episode_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_episode_dokter_foreign
        FOREIGN KEY (tenant_id, dokter_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_episode_bidan_foreign
        FOREIGN KEY (tenant_id, asisten_bidan_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_episode_perawat_foreign
        FOREIGN KEY (tenant_id, perawat_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_kia_episode_aktif_pasien_unique
    ON public.sim_tr_kia_episode USING btree (tenant_id, legal_entity_id, pasien_id)
    WHERE (status = 'aktif' AND deleted_at IS NULL);
CREATE INDEX sim_tr_kia_episode_pasien_history_index
    ON public.sim_tr_kia_episode USING btree (tenant_id, legal_entity_id, pasien_id, kehamilan_ke DESC, id)
    WHERE (deleted_at IS NULL);

-- 3. Kunjungan Antenatal Care (ANC) K1-K6 + 10T + USG + Skrining PE + Lab Sync --------------------------------------

CREATE TABLE public.sim_tr_kia_anc (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    kia_episode_id uuid NOT NULL,
    registrasi_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    pemeriksa_nakes_id uuid,
    tanggal_anc timestamp(0) without time zone NOT NULL,
    kunjungan_k character varying(10) NOT NULL,
    trimester smallint,
    usia_kehamilan_minggu smallint,
    usia_kehamilan_hari smallint,
    keluhan_utama text,
    status_obstetri_ringkas character varying(60),
    berat_badan numeric(5,2),
    tinggi_badan numeric(5,2),
    imt numeric(5,2),
    kenaikan_bb numeric(5,2),
    lila numeric(5,2),
    status_kek character varying(20),
    sistole smallint,
    diastole smallint,
    map numeric(5,2),
    nadi smallint,
    nafas smallint,
    suhu numeric(4,1),
    tfu_cm numeric(5,2),
    konjungtiva_anemis boolean DEFAULT false NOT NULL,
    edema_tungkai boolean DEFAULT false NOT NULL,
    refleks_patella character varying(30),
    jumlah_janin smallint DEFAULT 1 NOT NULL,
    djj smallint,
    presentasi_janin character varying(40),
    letak_janin character varying(40),
    tbj_gram integer,
    janin jsonb DEFAULT '[]'::jsonb NOT NULL,
    usg_dilakukan boolean DEFAULT false NOT NULL,
    usg_tanggal date,
    usg_gs_mm numeric(6,2),
    usg_crl_mm numeric(6,2),
    usg_bpd_mm numeric(6,2),
    usg_hc_mm numeric(6,2),
    usg_ac_mm numeric(6,2),
    usg_fl_mm numeric(6,2),
    usg_sdp_mm numeric(6,2),
    usg_tbj_gram integer,
    usg_usia_gestasi_minggu smallint,
    usg_hpl date,
    usg_plasenta character varying(80),
    usg_kesimpulan text,
    pe_risiko_sedang jsonb DEFAULT '[]'::jsonb NOT NULL,
    pe_risiko_tinggi jsonb DEFAULT '[]'::jsonb NOT NULL,
    pe_kesimpulan character varying(40),
    tablet_fe_diberikan boolean DEFAULT false NOT NULL,
    tablet_fe_jumlah smallint,
    status_imunisasi_tt character varying(20),
    tt_diberikan_hari_ini boolean DEFAULT false NOT NULL,
    imunisasi_id uuid,
    tema_konseling jsonb DEFAULT '[]'::jsonb NOT NULL,
    materi_konseling text,
    tatalaksana text,
    lab_hb numeric(5,2),
    lab_anemia character varying(30),
    lab_golongan_darah character varying(10),
    lab_rhesus character varying(15),
    lab_proteinuria character varying(20),
    lab_glukosa_sewaktu numeric(6,2),
    lab_glukosa_puasa numeric(6,2),
    lab_glukosa_2jpp numeric(6,2),
    lab_hiv character varying(20),
    lab_sifilis character varying(20),
    lab_hbsag character varying(20),
    lab_tb character varying(20),
    lab_malaria character varying(20),
    lab_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    keadaan_tiba character varying(60),
    keadaan_pulang character varying(60),
    dirujuk boolean DEFAULT false NOT NULL,
    tujuan_rujukan character varying(150),
    transportasi_rujukan character varying(100),
    alasan_rujukan text,
    tanggal_kontrol_berikutnya date,
    informed_consent boolean DEFAULT false NOT NULL,
    catatan_consent text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_kia_anc_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_kia_anc_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_kia_anc_kunjungan_k_check CHECK (kunjungan_k IN ('K1', 'K2', 'K3', 'K4', 'K5', 'K6')),
    CONSTRAINT sim_tr_kia_anc_trimester_check CHECK (trimester IS NULL OR trimester IN (1, 2, 3)),
    CONSTRAINT sim_tr_kia_anc_kek_check CHECK (status_kek IS NULL OR status_kek IN ('KEK', 'Normal')),
    CONSTRAINT sim_tr_kia_anc_episode_foreign
        FOREIGN KEY (tenant_id, kia_episode_id) REFERENCES public.sim_tr_kia_episode(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_anc_registrasi_foreign
        FOREIGN KEY (tenant_id, registrasi_id) REFERENCES public.sim_tr_registrasi(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_anc_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_anc_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_anc_nakes_foreign
        FOREIGN KEY (tenant_id, pemeriksa_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_anc_imunisasi_foreign
        FOREIGN KEY (tenant_id, imunisasi_id) REFERENCES public.sim_tr_imunisasi(tenant_id, id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX sim_tr_kia_anc_pemeriksaan_unique
    ON public.sim_tr_kia_anc USING btree (tenant_id, pemeriksaan_id)
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_kia_anc_episode_index
    ON public.sim_tr_kia_anc USING btree (tenant_id, kia_episode_id, tanggal_anc DESC, id)
    WHERE (deleted_at IS NULL);

-- 4. Kunjungan Nifas / Postnatal Care (PNC) KF1-KF4 -------------------------------------------------------------------

CREATE TABLE public.sim_tr_kia_pnc (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    kia_episode_id uuid,
    registrasi_id uuid NOT NULL,
    pemeriksaan_id uuid NOT NULL,
    pasien_id uuid NOT NULL,
    pemeriksa_nakes_id uuid,
    tanggal_pnc timestamp(0) without time zone NOT NULL,
    tanggal_bersalin date,
    hari_ke smallint,
    kunjungan_kf character varying(10) NOT NULL,
    berat_badan numeric(5,2),
    tinggi_badan numeric(5,2),
    lila numeric(5,2),
    sistole smallint,
    diastole smallint,
    nadi smallint,
    nafas smallint,
    suhu numeric(4,1),
    keadaan_umum character varying(60),
    pendarahan_pervaginam character varying(60),
    tfu_nifas character varying(60),
    kontraksi_uteri character varying(60),
    warna_lokia character varying(40),
    bau_lokia character varying(40),
    kondisi_perineum character varying(80),
    luka_operasi character varying(80),
    tanda_infeksi boolean DEFAULT false NOT NULL,
    payudara_asi character varying(60),
    produksi_asi character varying(40),
    bab character varying(40),
    bak character varying(40),
    komplikasi_nifas jsonb DEFAULT '[]'::jsonb NOT NULL,
    vitamin_a_diberikan boolean DEFAULT false NOT NULL,
    vitamin_a_dosis smallint,
    tablet_fe_diberikan boolean DEFAULT false NOT NULL,
    tablet_fe_jumlah smallint,
    kb_pasca_salin boolean DEFAULT false NOT NULL,
    metode_kb character varying(80),
    konseling jsonb DEFAULT '[]'::jsonb NOT NULL,
    tatalaksana text,
    keadaan_pulang character varying(60),
    dirujuk boolean DEFAULT false NOT NULL,
    tujuan_rujukan character varying(150),
    tanggal_kontrol_berikutnya date,
    catatan text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_kia_pnc_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_kia_pnc_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_kia_pnc_kf_check CHECK (kunjungan_kf IN ('KF1', 'KF2', 'KF3', 'KF4')),
    CONSTRAINT sim_tr_kia_pnc_hari_ke_check CHECK (hari_ke IS NULL OR hari_ke >= 0),
    CONSTRAINT sim_tr_kia_pnc_episode_foreign
        FOREIGN KEY (tenant_id, kia_episode_id) REFERENCES public.sim_tr_kia_episode(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_pnc_registrasi_foreign
        FOREIGN KEY (tenant_id, registrasi_id) REFERENCES public.sim_tr_registrasi(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_pnc_pemeriksaan_foreign
        FOREIGN KEY (tenant_id, pemeriksaan_id) REFERENCES public.sim_tr_pemeriksaan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_pnc_pasien_foreign
        FOREIGN KEY (tenant_id, pasien_id) REFERENCES public.sim_m_pasien(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_kia_pnc_nakes_foreign
        FOREIGN KEY (tenant_id, pemeriksa_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_kia_pnc_pemeriksaan_unique
    ON public.sim_tr_kia_pnc USING btree (tenant_id, pemeriksaan_id)
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_kia_pnc_pasien_index
    ON public.sim_tr_kia_pnc USING btree (tenant_id, legal_entity_id, pasien_id, tanggal_pnc DESC, id)
    WHERE (deleted_at IS NULL);

-- 5. Trigger versi, aktor, dan change log ----------------------------------------------------------------------------

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'sim_tr_kia_episode',
        'sim_tr_kia_anc',
        'sim_tr_kia_pnc'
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
FROM (VALUES ('sim_tr_kia_episode', 'Siklus kehamilan dan data dasar ibu hamil (KIA)'),
             ('sim_tr_kia_anc', 'Kunjungan antenatal care (ANC)'),
             ('sim_tr_kia_pnc', 'Kunjungan nifas (PNC)')) AS t(table_name, caption)
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = t.table_name);
