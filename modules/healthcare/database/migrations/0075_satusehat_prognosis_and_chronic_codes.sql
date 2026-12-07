-- 0075_satusehat_prognosis_and_chronic_codes.sql
-- Kode SNOMED CT terverifikasi (0 orphan terhadap operations_terminology) untuk:
-- 1) sim_m_prognosa -> ClinicalImpression.prognosisCodeableConcept SATUSEHAT
-- 2) sim_m_penyakit_kronis -> Condition / penanda penyakit kronis pasien SATUSEHAT

ALTER TABLE public.sim_m_prognosa
    ADD COLUMN IF NOT EXISTS kode_snomed character varying(30),
    ADD COLUMN IF NOT EXISTS nama_snomed character varying(200);

COMMENT ON COLUMN public.sim_m_prognosa.kode_snomed IS
    'Kode SNOMED CT untuk ClinicalImpression.prognosisCodeableConcept SATUSEHAT.';

UPDATE public.sim_m_prognosa
SET kode_snomed = '170968001', nama_snomed = 'Prognosis good'
WHERE kode IN ('01', '02') AND kode_snomed IS NULL;

UPDATE public.sim_m_prognosa
SET kode_snomed = '170969009', nama_snomed = 'Prognosis bad'
WHERE kode = '03' AND kode_snomed IS NULL;

UPDATE public.sim_m_prognosa
SET kode_snomed = '65872000', nama_snomed = 'Fair prognosis'
WHERE kode = '04' AND kode_snomed IS NULL;

UPDATE public.sim_m_prognosa
SET kode_snomed = '67334001', nama_snomed = 'Guarded prognosis'
WHERE kode = '05' AND kode_snomed IS NULL;

ALTER TABLE public.sim_m_penyakit_kronis
    ADD COLUMN IF NOT EXISTS kode_snomed character varying(30),
    ADD COLUMN IF NOT EXISTS nama_snomed character varying(200);

COMMENT ON COLUMN public.sim_m_penyakit_kronis.kode_snomed IS
    'Kode SNOMED CT untuk penanda penyakit kronis pasien (Condition SATUSEHAT).';

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '73211009', nama_snomed = 'Diabetes mellitus'
WHERE kode = 'DiabetusMilitus' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '84757009', nama_snomed = 'Epilepsy'
WHERE kode = 'Epilepsi' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '38341003', nama_snomed = 'High blood pressure'
WHERE kode = 'Hipertensi' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '85828009', nama_snomed = 'Autoimmune disease'
WHERE kode = 'PenyakitAutoImun' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '56265001', nama_snomed = 'Heart disease'
WHERE kode = 'PenyakitJantungKronis' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '230690007', nama_snomed = 'CVA - Cerebrovascular accident'
WHERE kode = 'Stroke' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '370992007', nama_snomed = 'Dyslipidemia'
WHERE kode = 'Dislipidemia' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '74732009', nama_snomed = 'Mental disorder'
WHERE kode = 'GangguanJiwaKronis' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '363346000', nama_snomed = 'Malignant neoplastic disease'
WHERE kode = 'Kanker' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '709044004', nama_snomed = 'Chronic kidney disease'
WHERE kode = 'PenyakitGinjalKronis' AND kode_snomed IS NULL;

UPDATE public.sim_m_penyakit_kronis
SET kode_snomed = '413839001', nama_snomed = 'Chronic lung disease'
WHERE kode = 'PenyakitParuKronis' AND kode_snomed IS NULL;
