-- migrate:up
-- W2-A: per-user delivery preferences, FCM tokens, and the in-app write marker on the outbox.

-- No row means defaults: whatsapp follows users.whatsapp_opt_in, push and sms_fallback are on.
-- Quiet hours are IST wall-clock times and may wrap midnight (21:00 -> 08:00).
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id      text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  whatsapp     boolean NOT NULL DEFAULT true,
  push         boolean NOT NULL DEFAULT true,
  sms_fallback boolean NOT NULL DEFAULT true,
  quiet_start  time NOT NULL DEFAULT '21:00',
  quiet_end    time NOT NULL DEFAULT '08:00',
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- FCM registration tokens (web push through firebase/messaging). One token belongs to one device,
-- so a token registered by a new user on a shared phone moves to that user.
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token        text NOT NULL UNIQUE,
  platform     text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'ios')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user ON public.push_tokens (user_id);

-- Set when the dispatcher has written the in-app row, so a retried delivery never writes it twice.
ALTER TABLE public.notification_outbox ADD COLUMN IF NOT EXISTS in_app_at timestamptz;

-- migrate:down
ALTER TABLE public.notification_outbox DROP COLUMN IF EXISTS in_app_at;
DROP TABLE IF EXISTS public.push_tokens;
DROP TABLE IF EXISTS public.notification_preferences;
