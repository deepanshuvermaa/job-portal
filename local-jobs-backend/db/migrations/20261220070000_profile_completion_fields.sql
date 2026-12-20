-- migrate:up
-- Profile completion fields (W2-E1). Experience is a band because `experience_years` defaults to 0,
-- which cannot tell "fresher" from "never answered"; the API keeps the two in step.
ALTER TABLE public.worker_profiles
  ADD COLUMN IF NOT EXISTS experience_band text CHECK (experience_band IN ('fresher', 'under_1', '1_3', '3_5', '5_plus')),
  ADD COLUMN IF NOT EXISTS shift text CHECK (shift IN ('day', 'night', 'any')),
  ADD COLUMN IF NOT EXISTS languages text[] CHECK (languages <@ ARRAY['hi', 'en', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'pa', 'or', 'ml', 'ur']::text[]),
  ADD COLUMN IF NOT EXISTS locality text CHECK (char_length(locality) <= 100),
  -- A public media URL (a 30 s clip), like photo_url.
  ADD COLUMN IF NOT EXISTS voice_intro_url text;

ALTER TABLE public.employer_profiles
  ADD COLUMN IF NOT EXISTS locality text CHECK (char_length(locality) <= 100);

UPDATE public.worker_profiles
SET experience_band = CASE
  WHEN experience_years >= 5 THEN '5_plus'
  WHEN experience_years >= 3 THEN '3_5'
  ELSE '1_3'
END
WHERE experience_band IS NULL AND experience_years >= 1;

-- migrate:down
ALTER TABLE public.employer_profiles DROP COLUMN IF EXISTS locality;
ALTER TABLE public.worker_profiles
  DROP COLUMN IF EXISTS voice_intro_url,
  DROP COLUMN IF EXISTS locality,
  DROP COLUMN IF EXISTS languages,
  DROP COLUMN IF EXISTS shift,
  DROP COLUMN IF EXISTS experience_band;
