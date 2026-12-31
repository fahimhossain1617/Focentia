-- Migration 037: Backend & Database Audit Fixes (Schema Parity + RLS Hardening + Signup DOB Sync)
-- Additive and idempotent only. Never modifies historical migrations or deletes user data.

-- ============================================================================
-- 1. Notification System Schema Parity (completes unapplied 023 objects)
-- ============================================================================
ALTER TABLE public.user_notification_settings
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS quiet_hours_start TEXT DEFAULT '22:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_end TEXT DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS orb_reactions_mode TEXT DEFAULT 'on',
  ADD COLUMN IF NOT EXISTS daily_limit INT DEFAULT 5,
  ADD COLUMN IF NOT EXISTS skill_reminders BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS inactivity_reminders BOOLEAN DEFAULT true;

ALTER TABLE public.user_notification_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own notification settings" ON public.user_notification_settings;
CREATE POLICY "Users can manage own notification settings"
  ON public.user_notification_settings
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL DEFAULT 'system',
  category TEXT NOT NULL DEFAULT 'system',
  template_id TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  orb_mood TEXT NOT NULL DEFAULT 'attentive',
  action_route TEXT,
  read BOOLEAN NOT NULL DEFAULT false,
  task_id BIGINT,
  skill_id TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_id ON public.user_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_user_notifications_created_at ON public.user_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_read ON public.user_notifications(user_id, read);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own notifications" ON public.user_notifications;
CREATE POLICY "Users can manage own notifications"
  ON public.user_notifications
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_notification_rotation (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  category TEXT NOT NULL,
  bag JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_used_id TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, category)
);

CREATE INDEX IF NOT EXISTS idx_user_notif_rot_user ON public.user_notification_rotation(user_id);

ALTER TABLE public.user_notification_rotation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own notification rotation" ON public.user_notification_rotation;
CREATE POLICY "Users can manage own notification rotation"
  ON public.user_notification_rotation
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 2. Profiles & Pre-Signup Schema Parity (language, onboarding, signup DOB)
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS product_tour_completed BOOLEAN DEFAULT false;

ALTER TABLE public.pending_signups
  ADD COLUMN IF NOT EXISTS date_of_birth TEXT;

-- ============================================================================
-- 3. Lock Down Server-Only / Unprotected Tables & Views (Fix RLS Exposure)
-- ============================================================================

-- 3a. pending_signups: drop world-readable policy, keep server-only
ALTER TABLE public.pending_signups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow pending_signups operations" ON public.pending_signups;
REVOKE ALL ON public.pending_signups FROM anon, authenticated;

-- 3b. pending_password_resets: enable RLS and revoke client access (server-only)
ALTER TABLE public.pending_password_resets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pending_password_resets FROM anon, authenticated;

-- 3c. study_page_shares: enable RLS and revoke direct client access (served via /api/study-pages/share*)
ALTER TABLE public.study_page_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_page_shares FROM anon, authenticated;

-- 3d. ai_chat_sessions & ai_chat_messages: enable RLS + strict user ownership
ALTER TABLE public.ai_chat_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own ai chat sessions" ON public.ai_chat_sessions;
CREATE POLICY "Users can manage own ai chat sessions"
  ON public.ai_chat_sessions
  FOR ALL
  TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);
REVOKE ALL ON public.ai_chat_sessions FROM anon;

ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own ai chat messages" ON public.ai_chat_messages;
CREATE POLICY "Users can manage own ai chat messages"
  ON public.ai_chat_messages
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.ai_chat_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid()::text
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.ai_chat_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid()::text
    )
  );
REVOKE ALL ON public.ai_chat_messages FROM anon;

-- 3e. user_push_subscriptions view: enforce caller RLS + block anon
ALTER VIEW public.user_push_subscriptions SET (security_invoker = true);
REVOKE ALL ON public.user_push_subscriptions FROM anon;

-- ============================================================================
-- 4. Auth Trigger: Include date_of_birth + Harden search_path
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, auth
AS $function$
DECLARE
    v_display_name TEXT;
    v_full_name TEXT;
    v_provider TEXT;
    v_identifier TEXT;
    v_avatar TEXT;
    v_dob_raw TEXT;
    v_dob DATE;
BEGIN
    v_identifier := COALESCE(NEW.email, NEW.phone, 'user_' || SUBSTRING(NEW.id::text, 1, 8));

    v_provider := COALESCE(
        NEW.raw_app_meta_data->>'provider',
        (NEW.raw_app_meta_data->'providers'->>0),
        CASE WHEN NEW.phone IS NOT NULL THEN 'phone' ELSE 'email' END
    );

    v_full_name := COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        NEW.raw_user_meta_data->>'display_name',
        SPLIT_PART(NEW.email, '@', 1),
        'User'
    );

    v_display_name := COALESCE(
        NEW.raw_user_meta_data->>'display_name',
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        SPLIT_PART(NEW.email, '@', 1),
        'User'
    );

    v_avatar := COALESCE(
        NEW.raw_user_meta_data->>'avatar_url',
        NEW.raw_user_meta_data->>'picture',
        NULL
    );

    v_dob := NULL;
    v_dob_raw := NULLIF(BTRIM(COALESCE(
        NEW.raw_user_meta_data->>'date_of_birth',
        NEW.raw_user_meta_data->>'dob',
        ''
    )), '');
    IF v_dob_raw IS NOT NULL THEN
        BEGIN
            v_dob := v_dob_raw::date;
        EXCEPTION WHEN OTHERS THEN
            v_dob := NULL;
        END;
    END IF;

    INSERT INTO public.profiles (
        id,
        identifier,
        auth_method,
        display_name,
        full_name,
        email,
        provider,
        avatar_url,
        date_of_birth,
        theme,
        email_verified,
        created_at,
        updated_at,
        last_login_at
    )
    VALUES (
        NEW.id,
        v_identifier,
        v_provider,
        v_display_name,
        v_full_name,
        NEW.email,
        v_provider,
        v_avatar,
        v_dob,
        'dark',
        (NEW.email_confirmed_at IS NOT NULL),
        COALESCE(NEW.created_at, NOW()),
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        identifier = COALESCE(NULLIF(public.profiles.identifier, ''), EXCLUDED.identifier),
        auth_method = COALESCE(NULLIF(public.profiles.auth_method, ''), EXCLUDED.auth_method),
        display_name = COALESCE(NULLIF(NULLIF(public.profiles.display_name, ''), 'User'), NULLIF(EXCLUDED.display_name, 'User'), public.profiles.display_name, EXCLUDED.display_name),
        full_name = COALESCE(NULLIF(NULLIF(public.profiles.full_name, ''), 'User'), NULLIF(EXCLUDED.full_name, 'User'), public.profiles.full_name, EXCLUDED.full_name),
        email = COALESCE(NULLIF(public.profiles.email, ''), EXCLUDED.email),
        provider = COALESCE(NULLIF(public.profiles.provider, ''), EXCLUDED.provider),
        avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
        date_of_birth = COALESCE(public.profiles.date_of_birth, EXCLUDED.date_of_birth),
        email_verified = (NEW.email_confirmed_at IS NOT NULL),
        updated_at = NOW(),
        last_login_at = NOW();

    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_auth_user_sync notice: %', SQLERRM;
    RETURN NEW;
END;
$function$;
