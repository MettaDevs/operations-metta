-- Pengkajian resep (Kemenkes SATUSEHAT Questionnaire Q0007): satu pengkajian aktif per resep di farmasi.
--
-- 1. Izin dan hak: pharmacy.prescription.review pada form penyerahan obat, melekat ke duty asisten apoteker
--    (pharmacy.dispensing.prepare) dan apoteker (pharmacy.dispensing.manage).
-- 2. Tabel public.far_tr_pengkajian_resep: 9 butir kesesuaian ('sesuai' | 'tidak_sesuai'), 4 penapisan klinis
--    boolean (duplikasi, alergi/ROTD, kontraindikasi, interaksi), catatan opsional, dan jejak pengkaji.
-- 3. Trigger versi, aktor, dan log perubahan (didaftarkan mati, pola 0016).

-- 1. Izin ------------------------------------------------------------------------------------------------------------

INSERT INTO public.permissions (code, app_id, entry_point_code, access_level, name, created_at, updated_at)
VALUES ('pharmacy.prescription.review', 'pharmacy', 'pharmacy.dispensing.form', 'update',
        'Kaji resep', now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privileges (code, app_id, name, created_at, updated_at)
VALUES ('pharmacy.prescription.review', 'pharmacy', 'Mengkaji kelengkapan administrasi, farmasetik, dan klinis resep',
        now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.security_privilege_permissions (privilege_code, permission_code)
VALUES ('pharmacy.prescription.review', 'pharmacy.prescription.read'),
       ('pharmacy.prescription.review', 'pharmacy.prescription.review')
ON CONFLICT DO NOTHING;

INSERT INTO public.security_duty_privileges (duty_code, privilege_code)
VALUES ('pharmacy.dispensing.prepare', 'pharmacy.prescription.review'),
       ('pharmacy.dispensing.manage', 'pharmacy.prescription.review')
ON CONFLICT DO NOTHING;

-- 2. Pengkajian resep ------------------------------------------------------------------------------------------------

CREATE TABLE public.far_tr_pengkajian_resep (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    operating_unit_id uuid NOT NULL,
    resep_id uuid NOT NULL,
    pengkaji_user_id uuid NOT NULL,
    dikaji_pada timestamp(0) without time zone NOT NULL,
    status character varying(20) DEFAULT 'completed' NOT NULL,
    admin_identitas_pasien character varying(15) NOT NULL,
    admin_identitas_dokter character varying(15) NOT NULL,
    admin_tanggal_resep character varying(15) NOT NULL,
    admin_unit_asal character varying(15) NOT NULL,
    farmasetik_sediaan character varying(15) NOT NULL,
    farmasetik_dosis_jumlah character varying(15) NOT NULL,
    farmasetik_stabilitas character varying(15) NOT NULL,
    farmasetik_aturan_pakai character varying(15) NOT NULL,
    klinis_tepat_indikasi character varying(15) NOT NULL,
    klinis_duplikasi boolean DEFAULT false NOT NULL,
    klinis_alergi boolean DEFAULT false NOT NULL,
    klinis_kontraindikasi boolean DEFAULT false NOT NULL,
    klinis_interaksi boolean DEFAULT false NOT NULL,
    catatan character varying(500),
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT far_tr_pengkajian_resep_pkey PRIMARY KEY (id),
    CONSTRAINT far_tr_pengkajian_resep_scope_unique UNIQUE (tenant_id, legal_entity_id, id),
    CONSTRAINT far_tr_pengkajian_resep_status_check CHECK (status = 'completed'),
    CONSTRAINT far_tr_pengkajian_resep_admin_identitas_pasien_check
        CHECK (admin_identitas_pasien IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_admin_identitas_dokter_check
        CHECK (admin_identitas_dokter IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_admin_tanggal_resep_check
        CHECK (admin_tanggal_resep IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_admin_unit_asal_check
        CHECK (admin_unit_asal IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_farmasetik_sediaan_check
        CHECK (farmasetik_sediaan IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_farmasetik_dosis_jumlah_check
        CHECK (farmasetik_dosis_jumlah IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_farmasetik_stabilitas_check
        CHECK (farmasetik_stabilitas IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_farmasetik_aturan_pakai_check
        CHECK (farmasetik_aturan_pakai IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_klinis_tepat_indikasi_check
        CHECK (klinis_tepat_indikasi IN ('sesuai', 'tidak_sesuai')),
    CONSTRAINT far_tr_pengkajian_resep_resep_foreign
        FOREIGN KEY (tenant_id, legal_entity_id, resep_id)
        REFERENCES public.far_tr_resep(tenant_id, legal_entity_id, id) ON DELETE RESTRICT,
    CONSTRAINT far_tr_pengkajian_resep_operating_unit_foreign
        FOREIGN KEY (tenant_id, operating_unit_id)
        REFERENCES public.organizations(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT far_tr_pengkajian_resep_pengkaji_foreign
        FOREIGN KEY (pengkaji_user_id) REFERENCES public.users(id)
);

CREATE UNIQUE INDEX far_tr_pengkajian_resep_resep_unique
    ON public.far_tr_pengkajian_resep USING btree (tenant_id, resep_id) WHERE (deleted_at IS NULL);

-- 3. Trigger dan log perubahan ---------------------------------------------------------------------------------------

CREATE TRIGGER bump_row_version BEFORE UPDATE ON public.far_tr_pengkajian_resep
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_bump_row_version();
CREATE TRIGGER stamp_audit_actor BEFORE INSERT OR UPDATE ON public.far_tr_pengkajian_resep
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_stamp_audit_actor();
CREATE TRIGGER log_change AFTER INSERT OR DELETE OR UPDATE ON public.far_tr_pengkajian_resep
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_log_change();

INSERT INTO public.change_log_setup_tables (id, tenant_id, table_name, table_caption, log_insertion, log_modification,
                                            log_deletion, created_at, updated_at)
SELECT gen_random_uuid(), NULL, 'far_tr_pengkajian_resep', 'Pengkajian resep', 'none', 'none', 'none',
       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = 'far_tr_pengkajian_resep');
