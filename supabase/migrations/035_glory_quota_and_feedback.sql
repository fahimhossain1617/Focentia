-- 035_glory_quota_and_feedback.sql
-- Glory AI Daily Token Quota (resets 12:00 AM Asia/Dhaka) & Supervisor Feedback Metadata (zero message content)

CREATE TABLE IF NOT EXISTS public.glory_daily_quota (
  subject_key TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'guest')),
  quota_date DATE NOT NULL,
  tokens_used INTEGER NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (subject_key, quota_date)
);

CREATE INDEX IF NOT EXISTS idx_glory_daily_quota_date
  ON public.glory_daily_quota (quota_date);

CREATE TABLE IF NOT EXISTS public.glory_message_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'guest')),
  vote TEXT NOT NULL CHECK (vote IN ('up', 'down')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subject_key, message_id)
);

CREATE INDEX IF NOT EXISTS idx_glory_message_feedback_updated
  ON public.glory_message_feedback (updated_at DESC);

ALTER TABLE public.glory_daily_quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.glory_message_feedback ENABLE ROW LEVEL SECURITY;
