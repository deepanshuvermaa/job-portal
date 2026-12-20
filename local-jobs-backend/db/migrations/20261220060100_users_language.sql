-- migrate:up
-- users.language picks the language of every message a person gets (WhatsApp, push, SMS, inbox).
-- The app now saves it from the language the person uses; only the two shipped languages are valid.
UPDATE public.users SET language = 'en' WHERE language IS NULL OR language NOT IN ('en', 'hi');
ALTER TABLE public.users ALTER COLUMN language SET NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_language_check' AND conrelid = 'public.users'::regclass) THEN
    ALTER TABLE public.users ADD CONSTRAINT users_language_check CHECK (language IN ('en', 'hi'));
  END IF;
END $$;

-- migrate:down
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_language_check;
ALTER TABLE public.users ALTER COLUMN language DROP NOT NULL;
