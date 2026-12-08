-- Modul Laboratorium di dalam healthcare: Detail Lab bertingkat pada Jasa, Paket Lab, Parameter Lab (kebijakan tagihan
-- dinamis), referensi jenis spesimen SATUSEHAT (SNOMED CT), serta transaksi order, spesimen, dan hasil pemeriksaan lab
-- yang selaras dengan FHIR R4 SATUSEHAT (ServiceRequest, Specimen, Observation, DiagnosticReport).
-- Juga memperbarui label navigasi Tindakan -> Jasa dengan kata kunci pencarian `tindakan`.

-- 1. Katalog izin Laboratorium ---------------------------------------------------------------------------------------

INSERT INTO public.app_entry_points (code, app_id, name, type, created_at, updated_at)
VALUES ('healthcare.laboratory.form', 'healthcare', 'Layar laboratorium', 'form',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
VALUES ('healthcare.laboratory.read', 'healthcare', 'healthcare.laboratory.form', 'read', 'Lihat laboratorium',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.laboratory.manage', 'healthcare', 'healthcare.laboratory.form', 'update',
        'Kelola pemeriksaan dan hasil laboratorium', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.laboratory.view', 'healthcare', 'Melihat antrean dan hasil laboratorium',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.laboratory.perform', 'healthcare', 'Memproses sampel dan hasil laboratorium',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('healthcare.laboratory.view', 'healthcare.laboratory.read'),
       ('healthcare.laboratory.perform', 'healthcare.laboratory.read'),
       ('healthcare.laboratory.perform', 'healthcare.laboratory.manage')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_duties (code, app_id, name, created_at, updated_at)
VALUES ('healthcare.laboratory.inquire', 'healthcare', 'Lihat laboratorium',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('healthcare.laboratory.manage', 'healthcare', 'Kelola laboratorium',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('healthcare.laboratory.inquire', 'healthcare.laboratory.view'),
       ('healthcare.laboratory.manage', 'healthcare.laboratory.perform')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_role_duties (role_id, duty_code)
SELECT r.id, d.code
FROM public.roles r
CROSS JOIN (VALUES ('healthcare.laboratory.inquire'), ('healthcare.laboratory.manage')) AS d(code)
WHERE r.is_owner AND r.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM public.core_module_installations i
              WHERE i.tenant_id = r.tenant_id AND i.module_id = 'healthcare' AND i.status = 'installed')
ON CONFLICT DO NOTHING;

UPDATE public.app_data_policies
SET protected_permissions = (
        SELECT json_agg(code ORDER BY code)
        FROM (SELECT jsonb_array_elements_text(protected_permissions::jsonb) AS code
              UNION
              SELECT unnest(ARRAY['healthcare.laboratory.read', 'healthcare.laboratory.manage'])) codes),
    updated_at = now() AT TIME ZONE 'utc'
WHERE code = 'healthcare.patient-unit';

-- 2. Kode LOINC pada master Jasa (ServiceRequest.code & DiagnosticReport.code) ---------------------------------------

ALTER TABLE public.sim_m_tindakan
    ADD COLUMN IF NOT EXISTS kode_loinc character varying(40);

-- 3. Detail Lab pada master Jasa (pohon parameter bertingkat hingga 3 level) -----------------------------------------

CREATE TABLE public.sim_m_tindakan_lab_parameter (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    tindakan_id uuid NOT NULL,
    parent_id uuid,
    kode character varying(30) NOT NULL,
    nama character varying(200) NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    level smallint DEFAULT 1 NOT NULL,
    satuan character varying(60),
    kode_ucum character varying(60),
    nilai_rujukan character varying(200),
    rujukan_bawah numeric(18,4),
    rujukan_atas numeric(18,4),
    tipe_hasil character varying(20) DEFAULT 'teks' NOT NULL,
    kode_loinc character varying(40),
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_tindakan_lab_parameter_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_tindakan_lab_parameter_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_tindakan_lab_parameter_level_check CHECK (level BETWEEN 1 AND 3),
    CONSTRAINT sim_m_tindakan_lab_parameter_tipe_check CHECK (tipe_hasil IN ('numerik', 'teks')),
    CONSTRAINT sim_m_tindakan_lab_parameter_tindakan_foreign
        FOREIGN KEY (tenant_id, tindakan_id) REFERENCES public.sim_m_tindakan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_m_tindakan_lab_parameter_parent_foreign
        FOREIGN KEY (tenant_id, parent_id) REFERENCES public.sim_m_tindakan_lab_parameter(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_m_tindakan_lab_parameter_kode_unique
    ON public.sim_m_tindakan_lab_parameter USING btree (tenant_id, tindakan_id, lower((kode)::text))
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_m_tindakan_lab_parameter_tindakan_index
    ON public.sim_m_tindakan_lab_parameter USING btree (tenant_id, tindakan_id, urutan, id)
    WHERE (deleted_at IS NULL);

-- 4. Paket Pemeriksaan Laboratorium ----------------------------------------------------------------------------------

CREATE TABLE public.sim_m_paket_lab (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    kode character varying(40) NOT NULL,
    nama character varying(150) NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_paket_lab_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_paket_lab_tenant_id_id_unique UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX sim_m_paket_lab_kode_unique
    ON public.sim_m_paket_lab USING btree (tenant_id, lower((kode)::text)) WHERE (deleted_at IS NULL);

CREATE TABLE public.sim_m_paket_lab_detail (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    paket_lab_id uuid NOT NULL,
    tindakan_id uuid NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_paket_lab_detail_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_paket_lab_detail_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_m_paket_lab_detail_paket_foreign
        FOREIGN KEY (tenant_id, paket_lab_id) REFERENCES public.sim_m_paket_lab(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_m_paket_lab_detail_tindakan_foreign
        FOREIGN KEY (tenant_id, tindakan_id) REFERENCES public.sim_m_tindakan(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_m_paket_lab_detail_unique
    ON public.sim_m_paket_lab_detail USING btree (tenant_id, paket_lab_id, tindakan_id) WHERE (deleted_at IS NULL);

-- 5. Parameter Laboratorium (kebijakan kasir per tenant, dapat diubah on/off kapan saja) -----------------------------

CREATE TABLE public.sim_m_parameter_lab (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    waktu_tagih_lab character varying(20) DEFAULT 'saat_order' NOT NULL,
    tahan_kasir_saat_lab_berjalan boolean DEFAULT false NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_parameter_lab_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_parameter_lab_tenant_unique UNIQUE (tenant_id),
    CONSTRAINT sim_m_parameter_lab_waktu_check CHECK (waktu_tagih_lab IN ('saat_order', 'saat_selesai'))
);

-- 6. Referensi Jenis Spesimen SATUSEHAT (SNOMED CT) ------------------------------------------------------------------

CREATE TABLE public.sim_m_lab_jenis_spesimen (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    kode character varying(30) NOT NULL,
    nama character varying(150) NOT NULL,
    kode_snomed character varying(40) NOT NULL,
    nama_snomed character varying(200) NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    aktif boolean DEFAULT true NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_m_lab_jenis_spesimen_pkey PRIMARY KEY (id),
    CONSTRAINT sim_m_lab_jenis_spesimen_tenant_id_id_unique UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX sim_m_lab_jenis_spesimen_kode_unique
    ON public.sim_m_lab_jenis_spesimen USING btree (tenant_id, lower((kode)::text)) WHERE (deleted_at IS NULL);

CREATE OR REPLACE FUNCTION public.sim_isi_acuan_lab_tenant(target_tenant uuid) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sim_m_lab_jenis_spesimen WHERE tenant_id = target_tenant) THEN
        INSERT INTO public.sim_m_lab_jenis_spesimen
            (id, tenant_id, kode, nama, kode_snomed, nama_snomed, urutan, aktif, created_at, updated_at)
        VALUES
            (gen_random_uuid(), target_tenant, 'DARAH_VENA', 'Darah vena', '122555007', 'Venous blood specimen', 1, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'DARAH_KAPILER', 'Darah kapiler', '122554006', 'Capillary blood specimen', 2, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'DARAH_LENGKAP', 'Darah lengkap (Whole blood)', '258580003', 'Whole blood sample', 3, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'SERUM', 'Serum', '119364003', 'Serum specimen', 4, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'PLASMA', 'Plasma', '119361006', 'Plasma specimen', 5, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'URIN', 'Urin', '122575003', 'Urine specimen', 6, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'FESES', 'Feses', '119339001', 'Stool specimen', 7, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'SPUTUM', 'Sputum / Dahak', '119334006', 'Sputum specimen', 8, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'SWAB_NASOFARING', 'Swab nasofaring', '258500001', 'Nasopharyngeal swab', 9, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'SWAB_TENGGOROK', 'Swab tenggorok / orofaring', '258529004', 'Throat swab', 10, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
            (gen_random_uuid(), target_tenant, 'CAIRAN_TUBUH', 'Cairan tubuh lainnya', '309051001', 'Body fluid sample', 11, true, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc');
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sim_isi_acuan_lab() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.module_id = 'healthcare' AND NEW.status = 'installed' THEN
        PERFORM public.sim_isi_acuan_lab_tenant(NEW.tenant_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sim_isi_acuan_lab ON public.core_module_installations;
CREATE TRIGGER sim_isi_acuan_lab
    AFTER INSERT OR UPDATE OF status ON public.core_module_installations
    FOR EACH ROW EXECUTE FUNCTION public.sim_isi_acuan_lab();

DO $$
DECLARE
    rec record;
BEGIN
    FOR rec IN SELECT DISTINCT tenant_id FROM public.core_module_installations
               WHERE module_id = 'healthcare' AND status = 'installed'
    LOOP
        PERFORM public.sim_isi_acuan_lab_tenant(rec.tenant_id);
    END LOOP;
END;
$$;

-- 7. Transaksi Order Lab (ServiceRequest + DiagnosticReport) ---------------------------------------------------------

CREATE TABLE public.sim_tr_lab_order (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    operating_unit_id uuid NOT NULL,
    registrasi_id uuid NOT NULL,
    tujuan_id uuid,
    asal_tujuan_id uuid,
    section_id uuid NOT NULL,
    sumber character varying(20) NOT NULL,
    no_order character varying(60) NOT NULL,
    tanggal date NOT NULL,
    dipesan_pada timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    peminta_nakes_id uuid,
    status character varying(20) DEFAULT 'menunggu' NOT NULL,
    prioritas character varying(20) DEFAULT 'routine' NOT NULL,
    hasil_kritis boolean DEFAULT false NOT NULL,
    catatan_klinis text,
    kesimpulan text,
    pemeriksa_nakes_id uuid,
    penanggung_jawab_nakes_id uuid,
    dirujuk_eksternal boolean DEFAULT false NOT NULL,
    vendor_rujukan_nama character varying(200),
    catatan_rujukan text,
    mulai_pada timestamp(0) without time zone,
    selesai_pada timestamp(0) without time zone,
    batal_pada timestamp(0) without time zone,
    batal_oleh_user_id uuid,
    alasan_batal text,
    tagihan_dikirim_pada timestamp(0) without time zone,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_lab_order_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_lab_order_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_lab_order_sumber_check CHECK (sumber IN ('registrasi', 'poli')),
    CONSTRAINT sim_tr_lab_order_status_check CHECK (status IN ('menunggu', 'diproses', 'selesai', 'batal')),
    CONSTRAINT sim_tr_lab_order_prioritas_check CHECK (prioritas IN ('routine', 'stat')),
    CONSTRAINT sim_tr_lab_order_registrasi_foreign
        FOREIGN KEY (tenant_id, registrasi_id) REFERENCES public.sim_tr_registrasi(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_tujuan_foreign
        FOREIGN KEY (tenant_id, tujuan_id) REFERENCES public.sim_tr_registrasi_tujuan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_asal_tujuan_foreign
        FOREIGN KEY (tenant_id, asal_tujuan_id) REFERENCES public.sim_tr_registrasi_tujuan(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_section_foreign
        FOREIGN KEY (tenant_id, section_id) REFERENCES public.sim_m_section(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_peminta_foreign
        FOREIGN KEY (tenant_id, peminta_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_pemeriksa_foreign
        FOREIGN KEY (tenant_id, pemeriksa_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_pj_foreign
        FOREIGN KEY (tenant_id, penanggung_jawab_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_lab_order_no_order_unique
    ON public.sim_tr_lab_order USING btree (tenant_id, no_order) WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_lab_order_queue_index
    ON public.sim_tr_lab_order USING btree (tenant_id, legal_entity_id, tanggal, section_id, status)
    WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_lab_order_registrasi_index
    ON public.sim_tr_lab_order USING btree (tenant_id, registrasi_id) WHERE (deleted_at IS NULL);

-- 8. Item Jasa Lab pada Order + Komponen Tarif -----------------------------------------------------------------------

CREATE TABLE public.sim_tr_lab_order_item (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    lab_order_id uuid NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    tindakan_id uuid NOT NULL,
    tarif numeric(18,2) DEFAULT 0 NOT NULL,
    jenis_tarif character varying(30) DEFAULT 'none' NOT NULL,
    kelompok_harga_id uuid,
    tindakan_harga_id uuid,
    status character varying(20) DEFAULT 'aktif' NOT NULL,
    batal_pada timestamp(0) without time zone,
    alasan_batal text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_lab_order_item_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_lab_order_item_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_lab_order_item_status_check CHECK (status IN ('aktif', 'batal')),
    CONSTRAINT sim_tr_lab_order_item_order_foreign
        FOREIGN KEY (tenant_id, lab_order_id) REFERENCES public.sim_tr_lab_order(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_order_item_tindakan_foreign
        FOREIGN KEY (tenant_id, tindakan_id) REFERENCES public.sim_m_tindakan(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_lab_order_item_unique
    ON public.sim_tr_lab_order_item USING btree (tenant_id, lab_order_id, tindakan_id) WHERE (deleted_at IS NULL);

CREATE TABLE public.sim_tr_lab_order_item_komponen (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    lab_order_item_id uuid NOT NULL,
    komponen_biaya_id uuid NOT NULL,
    qty numeric(18,4) DEFAULT 1 NOT NULL,
    harga_awal numeric(18,2) DEFAULT 0 NOT NULL,
    persen_pajak_titipan numeric(9,4) DEFAULT 0 NOT NULL,
    persen_insentif numeric(9,4) DEFAULT 0 NOT NULL,
    include_insentif boolean DEFAULT false NOT NULL,
    harga numeric(18,2) DEFAULT 0 NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_lab_order_item_komponen_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_lab_order_item_komponen_item_foreign
        FOREIGN KEY (tenant_id, lab_order_item_id) REFERENCES public.sim_tr_lab_order_item(tenant_id, id) ON DELETE RESTRICT
);

-- 9. Pengambilan dan Penerimaan Spesimen (SATUSEHAT FHIR R4 Specimen) ------------------------------------------------

CREATE TABLE public.sim_tr_lab_sampel (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    lab_order_id uuid NOT NULL,
    no_sampel character varying(60) NOT NULL,
    nomor_spesimen_nasional character varying(80),
    status character varying(24) DEFAULT 'available' NOT NULL,
    jenis_spesimen_id uuid,
    jenis_spesimen_nama character varying(150) NOT NULL,
    kode_snomed character varying(40),
    jumlah numeric(18,4),
    satuan_takaran character varying(40),
    kode_ucum character varying(40),
    diambil_pada timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    diambil_oleh_nakes_id uuid,
    metode_pengambilan character varying(150),
    kode_metode_snomed character varying(40),
    lokasi_tubuh character varying(150),
    kode_lokasi_snomed character varying(40),
    status_puasa character varying(10),
    durasi_puasa_jam numeric(5,1),
    dikirim_pada timestamp(0) without time zone,
    diterima_pada timestamp(0) without time zone,
    diterima_oleh_nakes_id uuid,
    kondisi_spesimen character varying(100),
    batas_waktu_pada timestamp(0) without time zone,
    penanggung_jawab_nakes_id uuid,
    catatan text,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_lab_sampel_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_lab_sampel_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_lab_sampel_status_check
        CHECK (status IN ('available', 'unavailable', 'unsatisfactory', 'entered-in-error')),
    CONSTRAINT sim_tr_lab_sampel_puasa_check
        CHECK (status_puasa IS NULL OR status_puasa IN ('F', 'NF', 'FNA')),
    CONSTRAINT sim_tr_lab_sampel_order_foreign
        FOREIGN KEY (tenant_id, lab_order_id) REFERENCES public.sim_tr_lab_order(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_sampel_jenis_foreign
        FOREIGN KEY (tenant_id, jenis_spesimen_id) REFERENCES public.sim_m_lab_jenis_spesimen(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_sampel_diambil_oleh_foreign
        FOREIGN KEY (tenant_id, diambil_oleh_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_sampel_diterima_oleh_foreign
        FOREIGN KEY (tenant_id, diterima_oleh_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_sampel_pj_foreign
        FOREIGN KEY (tenant_id, penanggung_jawab_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX sim_tr_lab_sampel_no_sampel_unique
    ON public.sim_tr_lab_sampel USING btree (tenant_id, no_sampel) WHERE (deleted_at IS NULL);
CREATE INDEX sim_tr_lab_sampel_order_index
    ON public.sim_tr_lab_sampel USING btree (tenant_id, lab_order_id, diambil_pada DESC) WHERE (deleted_at IS NULL);

-- 10. Hasil Parameter Pemeriksaan Lab (SATUSEHAT FHIR R4 Observation) ------------------------------------------------

CREATE TABLE public.sim_tr_lab_hasil (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    lab_order_id uuid NOT NULL,
    lab_order_item_id uuid NOT NULL,
    parameter_id uuid,
    parent_hasil_id uuid,
    lab_sampel_id uuid,
    kode character varying(30) NOT NULL,
    nama character varying(200) NOT NULL,
    urutan integer DEFAULT 0 NOT NULL,
    level smallint DEFAULT 1 NOT NULL,
    induk boolean DEFAULT false NOT NULL,
    satuan character varying(60),
    kode_ucum character varying(60),
    nilai_rujukan character varying(200),
    rujukan_bawah numeric(18,4),
    rujukan_atas numeric(18,4),
    tipe_hasil character varying(20) DEFAULT 'teks' NOT NULL,
    kode_loinc character varying(40),
    hasil text,
    hasil_numerik numeric(18,4),
    interpretasi character varying(20),
    catatan text,
    diperiksa_pada timestamp(0) without time zone,
    diperiksa_oleh_nakes_id uuid,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT sim_tr_lab_hasil_pkey PRIMARY KEY (id),
    CONSTRAINT sim_tr_lab_hasil_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT sim_tr_lab_hasil_level_check CHECK (level BETWEEN 1 AND 3),
    CONSTRAINT sim_tr_lab_hasil_tipe_check CHECK (tipe_hasil IN ('numerik', 'teks')),
    CONSTRAINT sim_tr_lab_hasil_interpretasi_check
        CHECK (interpretasi IS NULL OR interpretasi IN ('normal', 'tidak_normal', 'kritis')),
    CONSTRAINT sim_tr_lab_hasil_order_foreign
        FOREIGN KEY (tenant_id, lab_order_id) REFERENCES public.sim_tr_lab_order(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_hasil_item_foreign
        FOREIGN KEY (tenant_id, lab_order_item_id) REFERENCES public.sim_tr_lab_order_item(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_hasil_parent_foreign
        FOREIGN KEY (tenant_id, parent_hasil_id) REFERENCES public.sim_tr_lab_hasil(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_hasil_sampel_foreign
        FOREIGN KEY (tenant_id, lab_sampel_id) REFERENCES public.sim_tr_lab_sampel(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT sim_tr_lab_hasil_pemeriksa_foreign
        FOREIGN KEY (tenant_id, diperiksa_oleh_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX sim_tr_lab_hasil_order_index
    ON public.sim_tr_lab_hasil USING btree (tenant_id, lab_order_id, lab_order_item_id, urutan, id)
    WHERE (deleted_at IS NULL);

-- 11. Number sequence referensi untuk Order Lab dan Sampel Lab -------------------------------------------------------

INSERT INTO public.app_number_sequence_references (id, app_id, code, name, allowed_scopes, default_prefix,
                                                   default_settings, default_per_operating_unit,
                                                   numbers_unique_per_scope, created_at, updated_at)
VALUES ('019a7a10-5c00-7000-8000-000000000004', 'healthcare', 'healthcare.lab-order-number',
        'Nomor order laboratorium (NoOrderLab)', '["operating_unit"]', NULL,
        '{"minimum_number":1,"maximum_number":99999999,"segments":[{"type":"scope"},{"type":"constant","value":"-LAB-"},{"type":"number","length":8}]}',
        true, false, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'),
       ('019a7a10-5c00-7000-8000-000000000005', 'healthcare', 'healthcare.lab-sample-number',
        'Nomor sampel laboratorium (NoSampel)', '["operating_unit"]', NULL,
        '{"minimum_number":1,"maximum_number":99999999,"segments":[{"type":"scope"},{"type":"constant","value":"-SMP-"},{"type":"number","length":8}]}',
        true, false, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

-- 12. Trigger versi, aktor, dan change log ---------------------------------------------------------------------------

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'sim_m_tindakan_lab_parameter',
        'sim_m_paket_lab',
        'sim_m_paket_lab_detail',
        'sim_m_parameter_lab',
        'sim_m_lab_jenis_spesimen',
        'sim_tr_lab_order',
        'sim_tr_lab_order_item',
        'sim_tr_lab_order_item_komponen',
        'sim_tr_lab_sampel',
        'sim_tr_lab_hasil'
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
FROM (VALUES ('sim_m_tindakan_lab_parameter', 'Detail parameter lab jasa'),
             ('sim_m_paket_lab', 'Paket laboratorium'),
             ('sim_m_parameter_lab', 'Parameter laboratorium'),
             ('sim_tr_lab_order', 'Order laboratorium'),
             ('sim_tr_lab_sampel', 'Pengambilan sampel laboratorium'),
             ('sim_tr_lab_hasil', 'Hasil pemeriksaan laboratorium')) AS t(table_name, caption)
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = t.table_name);

-- 13. Menu Shell: ubah label Tindakan -> Jasa (dengan keywords tindakan) dan tambah grup Laboratorium ----------------

UPDATE public.apps a
SET navigation = (
        WITH updated_groups AS (
            SELECT ordinal,
                   CASE WHEN g->>'id' = 'setup' THEN
                       jsonb_set(
                           g,
                           '{items}',
                           (
                               SELECT jsonb_agg(
                                   CASE
                                       WHEN item->>'id' = 'procedures' THEN
                                           item || '{"label":"Jasa","keywords":["tindakan","jasa"]}'::jsonb
                                       WHEN item->>'id' = 'procedure-groups' THEN
                                           item || '{"label":"Kelompok jasa","keywords":["kelompok tindakan","tindakan"]}'::jsonb
                                       WHEN item->>'id' = 'procedure-categories' THEN
                                           item || '{"label":"Kategori jasa","keywords":["kategori tindakan","tindakan"]}'::jsonb
                                       ELSE item
                                   END
                                   ORDER BY item_ord
                               )
                               FROM jsonb_array_elements(coalesce(g->'items', '[]'::jsonb)) WITH ORDINALITY AS it(item, item_ord)
                           ) || coalesce((
                               SELECT jsonb_agg(added_item)
                               FROM jsonb_array_elements('[
                                   {"id":"lab-packages","label":"Paket laboratorium","href":"/healthcare/laboratory/packages","section":"Laboratorium","permission":"healthcare.procedure.read","keywords":["paket lab","laboratorium"]},
                                   {"id":"lab-parameters","label":"Parameter laboratorium","href":"/healthcare/laboratory/parameters","section":"Laboratorium","permission":"healthcare.laboratory.read","keywords":["setelan lab","kasir lab","laboratorium"]}
                               ]'::jsonb) AS added(added_item)
                               WHERE NOT EXISTS (
                                   SELECT 1 FROM jsonb_array_elements(coalesce(g->'items', '[]'::jsonb)) existing
                                   WHERE existing->>'id' = added.added_item->>'id'
                               )
                           ), '[]'::jsonb)
                       )
                   ELSE g END AS g
            FROM jsonb_array_elements(a.navigation) WITH ORDINALITY AS groups(g, ordinal)
        ),
        with_lab AS (
            SELECT ordinal * 10 AS sort_key, g FROM updated_groups
            UNION ALL
            SELECT coalesce((SELECT ordinal * 10 + 5 FROM updated_groups WHERE g->>'id' = 'examination' LIMIT 1), 35) AS sort_key,
                   '{
                       "id":"laboratory",
                       "label":"Laboratorium",
                       "icon":"flask-conical",
                       "items":[
                           {"id":"lab-orders","label":"Antrean laboratorium","href":"/healthcare/laboratory/orders","permission":"healthcare.laboratory.read","keywords":["lab","pemeriksaan lab","penunjang"]}
                       ]
                   }'::jsonb AS g
            WHERE NOT EXISTS (SELECT 1 FROM updated_groups WHERE g->>'id' = 'laboratory')
        )
        SELECT jsonb_agg(g ORDER BY sort_key) FROM with_lab
    ),
    updated_at = now() AT TIME ZONE 'utc'
WHERE a.id = 'healthcare';
