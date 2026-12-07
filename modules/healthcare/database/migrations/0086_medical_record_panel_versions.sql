ALTER TABLE sim_tr_pemeriksaan
    ADD COLUMN IF NOT EXISTS panel_versions jsonb NOT NULL DEFAULT '{}'::jsonb;
