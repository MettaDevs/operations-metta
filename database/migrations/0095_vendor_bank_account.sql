-- Rekening bank vendor (Vendor Bank Account BC, table 288): rekening milik vendor, tujuan transfer pembayaran. Berbeda
-- dengan rekening_bank, yang rekening milik legal entity sendiri (Bank Account BC). Satu vendor boleh punya banyak
-- rekening; satu di antaranya rekening utama (Preferred Bank Account Code di Vendor), yang terisi sendiri sebagai
-- rekening tujuan di pembayaran baru (Recipient Bank Account di Payment Journal).
--
-- 1. Master rekening bank vendor.
-- 2. Rekening utama di vendor.
-- 3. Rekening tujuan di pembayaran ke vendor.
-- 4. Trigger versi, aktor, dan change log.

-- 1. Rekening bank vendor --------------------------------------------------------------------------------------------

-- kode adalah Code, unik per vendor. atas_nama adalah Name (nama pemilik rekening, yang dicocokkan bank saat transfer).
-- nama_bank tidak ada di BC; di sana nama bank biasanya ikut Name atau Bank Branch No. Mata uang tidak ikut, karena
-- pembayaran ke vendor hanya dalam mata uang lokal.
CREATE TABLE public.rekening_bank_vendor (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    legal_entity_id uuid NOT NULL,
    vendor_id uuid NOT NULL,
    kode character varying(20) NOT NULL,
    nama_bank character varying(100) NOT NULL,
    nomor_rekening character varying(30) NOT NULL,
    atas_nama character varying(150) NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    deleted_at timestamp(0) without time zone,
    created_by_user_id uuid,
    updated_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT rekening_bank_vendor_pkey PRIMARY KEY (id),
    CONSTRAINT rekening_bank_vendor_scope_unique UNIQUE (tenant_id, legal_entity_id, id),
    -- Sasaran foreign key vendor dan pembayaran, supaya rekening yang dirujuk pasti milik vendor yang sama.
    CONSTRAINT rekening_bank_vendor_vendor_unique UNIQUE (tenant_id, vendor_id, id),
    CONSTRAINT rekening_bank_vendor_vendor_foreign
        FOREIGN KEY (tenant_id, legal_entity_id, vendor_id) REFERENCES public.vendors(tenant_id, legal_entity_id, id)
        ON DELETE RESTRICT
);
CREATE UNIQUE INDEX rekening_bank_vendor_kode_unique
    ON public.rekening_bank_vendor USING btree (tenant_id, vendor_id, lower(kode)) WHERE (deleted_at IS NULL);

-- 2. Rekening utama di vendor ----------------------------------------------------------------------------------------

ALTER TABLE public.vendors
    ADD COLUMN rekening_utama_id uuid,
    ADD CONSTRAINT vendors_rekening_utama_foreign
        FOREIGN KEY (tenant_id, id, rekening_utama_id) REFERENCES public.rekening_bank_vendor(tenant_id, vendor_id, id)
        ON DELETE RESTRICT;

-- 3. Rekening tujuan di pembayaran ke vendor -------------------------------------------------------------------------

ALTER TABLE public.ap_tr_pembayaran
    ADD COLUMN rekening_vendor_id uuid,
    ADD CONSTRAINT ap_tr_pembayaran_rekening_vendor_foreign
        FOREIGN KEY (tenant_id, vendor_id, rekening_vendor_id)
        REFERENCES public.rekening_bank_vendor(tenant_id, vendor_id, id) ON DELETE RESTRICT;
CREATE INDEX ap_tr_pembayaran_rekening_vendor_index
    ON public.ap_tr_pembayaran USING btree (tenant_id, rekening_vendor_id)
    WHERE (rekening_vendor_id IS NOT NULL AND deleted_at IS NULL);

-- 4. Trigger versi, aktor, dan change log ----------------------------------------------------------------------------

CREATE TRIGGER bump_row_version BEFORE UPDATE ON public.rekening_bank_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_bump_row_version();
CREATE TRIGGER stamp_audit_actor BEFORE INSERT OR UPDATE ON public.rekening_bank_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_stamp_audit_actor();
CREATE TRIGGER log_change AFTER INSERT OR DELETE OR UPDATE ON public.rekening_bank_vendor
    FOR EACH ROW EXECUTE FUNCTION public.coreerp_log_change();

INSERT INTO public.change_log_setup_tables (id, tenant_id, table_name, table_caption, log_insertion, log_modification,
                                            log_deletion, created_at, updated_at)
SELECT gen_random_uuid(), NULL, 'rekening_bank_vendor', 'Rekening bank vendor', 'none', 'none', 'none',
       now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
WHERE NOT EXISTS (SELECT 1 FROM public.change_log_setup_tables s
                  WHERE s.tenant_id IS NULL AND s.table_name = 'rekening_bank_vendor');
