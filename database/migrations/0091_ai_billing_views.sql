CREATE INDEX IF NOT EXISTS kasir_tenant_status_tanggal_idx
    ON kasir (tenant_id, status, tanggal DESC);

CREATE OR REPLACE VIEW v_ai_penjualan_kasir AS
SELECT k.id AS kasir_id,
       k.tenant_id,
       k.no_bukti,
       k.tanggal,
       k.status,
       k.nilai,
       tk.sumber_dokumen_id,
       tk.sumber_nomor AS no_reg,
       tk.pasien_id,
       tk.pasien_nrm,
       tk.pasien_nama,
       tk.tipe_pasien_nama,
       tk.section_nama,
       jb.nama AS metode_bayar
FROM kasir k
JOIN tagihan_kasir tk
  ON tk.tenant_id = k.tenant_id
 AND tk.sumber_dokumen_id = k.sumber_dokumen_id
LEFT JOIN kasir_detail kd
  ON kd.tenant_id = k.tenant_id
 AND kd.kasir_id = k.id
LEFT JOIN jenis_bayar jb
  ON jb.tenant_id = kd.tenant_id
 AND jb.id = kd.jenis_bayar_id;
