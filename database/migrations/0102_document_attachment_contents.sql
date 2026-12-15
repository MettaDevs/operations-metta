-- Isi berkas lampiran saat lingkungan tidak memakai penyimpanan objek (STORAGE_DRIVER=database atau S3 tidak disetel),
-- misalnya on-prem kecil dan laptop. Kuncinya storage_path yang sama dengan document_attachments, jadi lampiran yang
-- diteruskan ke record lain (penerimaan aset ke aset) tetap menunjuk satu isi tanpa menggandakannya. Isi dipisah dari
-- document_attachments supaya daftar lampiran tidak ikut membaca berkas dan log perubahan tidak menyalin isinya.
CREATE TABLE public.document_attachment_contents (
    tenant_id uuid NOT NULL,
    storage_path character varying(300) NOT NULL,
    isi bytea NOT NULL,
    created_at timestamp(0) without time zone DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
    PRIMARY KEY (tenant_id, storage_path)
);
