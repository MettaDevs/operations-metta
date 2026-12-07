ALTER TABLE public.sim_m_section
    ADD COLUMN IF NOT EXISTS memakai_ruangan boolean NOT NULL DEFAULT true;
