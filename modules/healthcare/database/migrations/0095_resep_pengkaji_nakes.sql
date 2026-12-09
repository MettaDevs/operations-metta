-- Potret nakes pengkaji resep di sim_tr_resep saat pharmacy.prescription.reviewed.v1 diterima, agar SATUSEHAT
-- QuestionnaireResponse menunjuk Practitioner pengkaji saat kejadian walau tautan akun diubah sesudahnya (pola 0046).

ALTER TABLE public.sim_tr_resep
    ADD COLUMN dikaji_pada timestamp(0) without time zone,
    ADD COLUMN pengkaji_nakes_id uuid,
    ADD CONSTRAINT sim_tr_resep_pengkaji_nakes_foreign
        FOREIGN KEY (tenant_id, pengkaji_nakes_id) REFERENCES public.sim_m_nakes(tenant_id, id) ON DELETE RESTRICT;
