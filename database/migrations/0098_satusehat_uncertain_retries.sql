DROP INDEX public.satusehat_encounters_ready;

CREATE INDEX satusehat_encounters_ready ON public.satusehat_encounters (run_at)
    WHERE state IN ('queued', 'retry', 'uncertain');
