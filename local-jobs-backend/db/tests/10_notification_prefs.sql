-- Notification preferences and push tokens: defaults, one token per device, cascade on user delete.
-- Runs as the app role, rolled back.

BEGIN;
SET LOCAL ROLE localjobs_app;

INSERT INTO public.users (id, phone, role) VALUES ('w-n1', '+910000000501', 'worker'), ('w-n2', '+910000000502', 'worker');
INSERT INTO public.notification_preferences (user_id) VALUES ('w-n1');
INSERT INTO public.push_tokens (user_id, token) VALUES ('w-n1', 'tok-1');

DO $$
BEGIN
  ASSERT (SELECT push AND sms_fallback AND whatsapp FROM public.notification_preferences WHERE user_id = 'w-n1'),
    'preference defaults are not all on';
  ASSERT (SELECT quiet_start = time '21:00' AND quiet_end = time '08:00' FROM public.notification_preferences WHERE user_id = 'w-n1'),
    'quiet hours default is not 21:00-08:00';
  ASSERT (SELECT platform FROM public.push_tokens WHERE token = 'tok-1') = 'web', 'platform default is not web';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.push_tokens (user_id, token) VALUES ('w-n2', 'tok-1')$q$, '23505');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.push_tokens (user_id, token, platform) VALUES ('w-n2', 'tok-2', 'fax')$q$, '23514');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.notification_preferences (user_id) VALUES ('w-n1')$q$, '23505');
END $$;

DELETE FROM public.users WHERE id = 'w-n1';
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.push_tokens WHERE user_id = 'w-n1'), 'push token survived its user';
  ASSERT NOT EXISTS (SELECT 1 FROM public.notification_preferences WHERE user_id = 'w-n1'), 'preferences survived their user';
END $$;

ROLLBACK;
