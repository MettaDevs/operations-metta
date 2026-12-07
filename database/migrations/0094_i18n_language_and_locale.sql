ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS language varchar(10);

ALTER TABLE public.legal_entities
    ADD COLUMN IF NOT EXISTS language varchar(10) NOT NULL DEFAULT 'id',
    ADD COLUMN IF NOT EXISTS format_region varchar(16) NOT NULL DEFAULT 'id-ID';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'users_language_check'
    ) THEN
        ALTER TABLE public.users
            ADD CONSTRAINT users_language_check
            CHECK (language IS NULL OR language IN ('id', 'en'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'legal_entities_language_check'
    ) THEN
        ALTER TABLE public.legal_entities
            ADD CONSTRAINT legal_entities_language_check
            CHECK (language IN ('id', 'en'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'legal_entities_format_region_check'
    ) THEN
        ALTER TABLE public.legal_entities
            ADD CONSTRAINT legal_entities_format_region_check
            CHECK (format_region IN ('id-ID', 'en-US', 'en-GB'));
    END IF;
END $$;
