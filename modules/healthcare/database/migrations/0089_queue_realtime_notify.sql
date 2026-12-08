-- Sinyal invalidasi antrean poli lewat pg_notify setelah transaksi commit, agar daftar antrean tidak bergantung pada polling.

CREATE OR REPLACE FUNCTION public.sim_notify_examination_queue() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_row public.sim_tr_registrasi_tujuan;
    v_legal_entity_id uuid;
    v_operating_unit_id uuid;
    v_tanggal date;
BEGIN
    v_row := COALESCE(NEW, OLD);
    SELECT r.legal_entity_id, r.operating_unit_id, r.tanggal
      INTO v_legal_entity_id, v_operating_unit_id, v_tanggal
      FROM public.sim_tr_registrasi r
     WHERE r.tenant_id = v_row.tenant_id
       AND r.id = v_row.registrasi_id;

    PERFORM pg_notify(
        'runtime_events',
        json_build_object(
            'topic', 'healthcare.examination.queue',
            'tenant_id', v_row.tenant_id,
            'legal_entity_id', v_legal_entity_id,
            'operating_unit_id', v_operating_unit_id,
            'section_id', v_row.section_id,
            'date', CASE WHEN v_tanggal IS NULL THEN NULL ELSE to_char(v_tanggal, 'YYYY-MM-DD') END
        )::text
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS sim_tr_registrasi_tujuan_realtime ON public.sim_tr_registrasi_tujuan;
CREATE TRIGGER sim_tr_registrasi_tujuan_realtime
    AFTER INSERT OR UPDATE OR DELETE ON public.sim_tr_registrasi_tujuan
    FOR EACH ROW EXECUTE FUNCTION public.sim_notify_examination_queue();
