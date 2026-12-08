ALTER TABLE public.sim_m_tipe_pasien
    ADD COLUMN IF NOT EXISTS label_nomor_kartu character varying(40),
    ADD COLUMN IF NOT EXISTS logo bytea,
    ADD COLUMN IF NOT EXISTS logo_mime character varying(64);

ALTER TABLE public.sim_m_tipe_pasien
    DROP CONSTRAINT IF EXISTS sim_m_tipe_pasien_logo_pair_check,
    ADD CONSTRAINT sim_m_tipe_pasien_logo_pair_check CHECK ((logo IS NULL) = (logo_mime IS NULL));

ALTER TABLE public.sim_m_penjamin
    ADD COLUMN IF NOT EXISTS label_nomor_kartu character varying(40),
    ADD COLUMN IF NOT EXISTS logo bytea,
    ADD COLUMN IF NOT EXISTS logo_mime character varying(64);

ALTER TABLE public.sim_m_penjamin
    DROP CONSTRAINT IF EXISTS sim_m_penjamin_logo_pair_check,
    ADD CONSTRAINT sim_m_penjamin_logo_pair_check CHECK ((logo IS NULL) = (logo_mime IS NULL));
