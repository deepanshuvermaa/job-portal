-- migrate:up
-- The invoice's place of supply is the employer's state, and sign-up only asks for a city. The state is
-- looked up from the cities table when a profile is created or its city changes, so an Indore business
-- is billed from Madhya Pradesh instead of the seller-state default. A state the client sent in the same
-- statement wins; a city we do not know leaves the state as it was.

CREATE OR REPLACE FUNCTION public.set_employer_state_from_city()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_state text;
BEGIN
  IF NEW.city IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.city IS NOT DISTINCT FROM OLD.city OR NEW.state IS DISTINCT FROM OLD.state) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.state IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.state INTO v_state FROM public.cities c
   WHERE lower(c.name) = lower(btrim(NEW.city)) OR c.name_hi = btrim(NEW.city)
   ORDER BY c.population DESC
   LIMIT 1;
  IF v_state IS NOT NULL THEN
    NEW.state := v_state;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS employer_profiles_set_state ON public.employer_profiles;
CREATE TRIGGER employer_profiles_set_state BEFORE INSERT OR UPDATE OF city, state ON public.employer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_employer_state_from_city();

REVOKE EXECUTE ON FUNCTION public.set_employer_state_from_city() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'localjobs_app') THEN
    GRANT EXECUTE ON FUNCTION public.set_employer_state_from_city() TO localjobs_app;
  END IF;
END $$;

UPDATE public.employer_profiles ep
   SET state = (
     SELECT s.state FROM public.cities s
      WHERE lower(s.name) = lower(btrim(ep.city)) OR s.name_hi = btrim(ep.city)
      ORDER BY s.population DESC
      LIMIT 1)
 WHERE ep.state IS NULL AND ep.city IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.cities s WHERE lower(s.name) = lower(btrim(ep.city)) OR s.name_hi = btrim(ep.city));

-- migrate:down
DROP TRIGGER IF EXISTS employer_profiles_set_state ON public.employer_profiles;
DROP FUNCTION IF EXISTS public.set_employer_state_from_city();
