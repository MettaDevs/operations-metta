CREATE OR REPLACE VIEW v_ai_pelayanan_pasien AS
SELECT r.tenant_id,
       r.id AS registrasi_id,
       r.no_reg,
       r.tanggal,
       sp.id AS pasien_id,
       sp.nrm,
       p.name AS pasien_nama,
       p.gender AS jenis_kelamin,
       r.umur_tahun,
       sec.nama AS poli,
       dp.name AS dokter,
       tp.nama AS tipe_pasien,
       r.jenis_kunjungan,
       r.status AS status_periksa,
       pr.id AS pemeriksaan_id,
       pr.keluhan_utama,
       pr.keluhan_tambahan,
       (
           SELECT STRING_AGG(DISTINCT i.kode || ' - ' || i.nama, '; ')
           FROM sim_tr_pemeriksaan_diagnosa d
           JOIN sim_m_icd10 i ON i.tenant_id = d.tenant_id AND i.id = d.icd10_id
           WHERE d.tenant_id = r.tenant_id AND d.pemeriksaan_id = pr.id AND d.deleted_at IS NULL
       ) AS diagnosa_icd10,
       (
           SELECT STRING_AGG(DISTINCT t.nama, ', ')
           FROM sim_tr_pemeriksaan_tindakan pt
           JOIN sim_m_tindakan t ON t.tenant_id = pt.tenant_id AND t.id = pt.tindakan_id
           WHERE pt.tenant_id = r.tenant_id AND pt.pemeriksaan_id = pr.id AND pt.deleted_at IS NULL
       ) AS tindakan,
       (
           SELECT STRING_AGG(DISTINCT COALESCE(rd.nama_obat_diserahkan, 'Obat') || COALESCE(' (' || rd.signa || ')', ''), ', ')
           FROM sim_tr_resep rs
           JOIN sim_tr_resep_detail rd ON rd.tenant_id = rs.tenant_id AND rd.resep_id = rs.id
           WHERE rs.tenant_id = r.tenant_id AND rs.pemeriksaan_id = pr.id AND rs.deleted_at IS NULL AND rd.deleted_at IS NULL
       ) AS obat_resep
FROM sim_tr_registrasi r
JOIN sim_m_pasien sp ON sp.tenant_id = r.tenant_id AND sp.id = r.pasien_id
JOIN parties p ON p.tenant_id = sp.tenant_id AND p.id = sp.party_id
LEFT JOIN sim_m_tipe_pasien tp ON tp.tenant_id = r.tenant_id AND tp.id = r.tipe_pasien_id
LEFT JOIN sim_tr_registrasi_tujuan rt ON rt.tenant_id = r.tenant_id AND rt.registrasi_id = r.id AND rt.urutan = 1 AND rt.deleted_at IS NULL
LEFT JOIN sim_m_section sec ON sec.tenant_id = rt.tenant_id AND sec.id = rt.section_id
LEFT JOIN sim_m_nakes nk ON nk.tenant_id = rt.tenant_id AND nk.id = rt.nakes_id
LEFT JOIN parties dp ON dp.tenant_id = nk.tenant_id AND dp.id = nk.party_id
LEFT JOIN sim_tr_pemeriksaan pr ON pr.tenant_id = r.tenant_id AND pr.registrasi_id = r.id AND pr.deleted_at IS NULL
WHERE r.deleted_at IS NULL
  AND sp.deleted_at IS NULL;

CREATE OR REPLACE VIEW v_ai_diagnosa_pasien AS
SELECT d.tenant_id,
       d.pemeriksaan_id,
       i.kode,
       i.nama,
       p.name AS pasien_nama,
       sp.nrm,
       r.no_reg,
       r.tanggal
FROM sim_tr_pemeriksaan_diagnosa d
JOIN sim_m_icd10 i ON i.tenant_id = d.tenant_id AND i.id = d.icd10_id
JOIN sim_tr_pemeriksaan pr ON pr.tenant_id = d.tenant_id AND pr.id = d.pemeriksaan_id
JOIN sim_tr_registrasi r ON r.tenant_id = pr.tenant_id AND r.id = pr.registrasi_id
JOIN sim_m_pasien sp ON sp.tenant_id = pr.tenant_id AND sp.id = pr.pasien_id
JOIN parties p ON p.tenant_id = sp.tenant_id AND p.id = sp.party_id
WHERE d.deleted_at IS NULL
  AND pr.deleted_at IS NULL
  AND r.deleted_at IS NULL
  AND sp.deleted_at IS NULL;
