-- Jenis barang, Type pada Item BC: persediaan (Inventory), non_persediaan (Non-Inventory), dan jasa (Service).
-- Barang non persediaan dan jasa boleh dibeli dan dijual, tetapi stoknya tidak dicatat: posting penerimaan tidak
-- menulis kartu gudang untuknya, dan dokumen stok (penyesuaian, amprah, opname, penyerahan) menolaknya. Di BC jenis
-- ini juga tanpa Item Tracking, Physical Counting, dan Inventory Costing, jadi profil pelacakannya wajib kosong.
-- Contoh dari pengadaan: upah tukang (jasa), pekerjaan subkontraktor (jasa), alat tulis yang langsung dipakai habis
-- (non persediaan). Barang yang sudah ada tetap persediaan.

ALTER TABLE public.gd_m_barang
    ADD COLUMN jenis character varying(20) DEFAULT 'persediaan' NOT NULL,
    ADD CONSTRAINT gd_m_barang_jenis_check CHECK (jenis IN ('persediaan', 'non_persediaan', 'jasa')),
    ADD CONSTRAINT gd_m_barang_jenis_pelacakan_check CHECK (jenis = 'persediaan' OR profil_pelacakan_id IS NULL);

COMMENT ON COLUMN public.gd_m_barang.jenis IS
    'Jenis barang (Type pada Item BC): persediaan, non_persediaan, atau jasa. Hanya persediaan yang punya kartu gudang.';
