-- idx_jobs_flagged_queue (20261220240100): the "Jobs to check" queue and its count read the partial index, not the whole
-- jobs table. The query text is the one in admin/queues.repository.ts. Runs rolled back; seqscan is disabled so a tiny
-- table still shows which index the planner can use.

BEGIN;

INSERT INTO public.users (id, phone, role, is_verified) VALUES ('fq-emp', '+910000005401', 'employer', true);
INSERT INTO public.jobs (id, employer_id, title, description, job_type, employment_type, location, city, state, status,
                         required_skills, salary_min, salary_max, salary_type, vacancies, moderation_reasons)
  VALUES ('fq-open-clean',   'fq-emp', 'A', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open',  ARRAY['driving'], 1, 2, 'monthly', 1, '{}'),
         ('fq-open-flagged', 'fq-emp', 'B', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'open',  ARRAY['driving'], 1, 2, 'monthly', 1, ARRAY['risky_phrase']),
         ('fq-draft',        'fq-emp', 'C', 'd', 'driver', 'full-time', 'Indore', 'Indore', 'Madhya Pradesh', 'draft', ARRAY['driving'], 1, 2, 'monthly', 1, '{}');
ANALYZE public.jobs;
SET LOCAL enable_seqscan = off;

DO $$
DECLARE
  v_line text;
  v_plan text := '';
  v_valid boolean;
BEGIN
  SELECT i.indisvalid INTO v_valid FROM pg_index i WHERE i.indexrelid = 'public.idx_jobs_flagged_queue'::regclass;
  ASSERT v_valid, 'idx_jobs_flagged_queue must exist and be valid';

  FOR v_line IN EXECUTE $q$
    EXPLAIN SELECT j.id FROM public.jobs j
     WHERE (j.status = 'draft' or (j.status = 'open' and cardinality(j.moderation_reasons) > 0)) AND j.deleted_at IS NULL
     ORDER BY ('risky_phrase' = any(j.moderation_reasons)) DESC, j.created_at LIMIT 20 OFFSET 0
  $q$ LOOP v_plan := v_plan || v_line || E'\n'; END LOOP;
  ASSERT v_plan LIKE '%idx_jobs_flagged_queue%', 'the queue page does not use the partial index: ' || v_plan;

  v_plan := '';
  FOR v_line IN EXECUTE $q$
    EXPLAIN SELECT count(*), min(created_at) FROM public.jobs
     WHERE (status = 'draft' or (status = 'open' and cardinality(moderation_reasons) > 0)) AND deleted_at IS NULL
  $q$ LOOP v_plan := v_plan || v_line || E'\n'; END LOOP;
  ASSERT v_plan LIKE '%idx_jobs_flagged_queue%', 'the queue count does not use the partial index: ' || v_plan;

  -- The index holds exactly the flagged rows.
  ASSERT (SELECT count(*) FROM public.jobs WHERE (status = 'draft' or (status = 'open' and cardinality(moderation_reasons) > 0)) AND deleted_at IS NULL AND id LIKE 'fq-%') = 2,
    'only the flagged open job and the draft are in the queue';
END $$;

ROLLBACK;
