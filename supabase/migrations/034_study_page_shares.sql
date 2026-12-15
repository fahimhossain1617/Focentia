-- 034_study_page_shares.sql
-- Stores metadata for zero-knowledge E2EE read-only Study Page share links.
-- Encrypted payloads live in Supabase Storage bucket 'study-shares'.
-- Encryption keys exist ONLY in the URL fragment (#<key>) and are NEVER sent to the server.

CREATE TABLE IF NOT EXISTS public.study_page_shares (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL,
  storage_path TEXT NOT NULL,
  page_count INTEGER NOT NULL CHECK (page_count >= 1 AND page_count <= 30),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 1 AND size_bytes <= 26214400),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_page_shares_user_id ON public.study_page_shares (user_id);
CREATE INDEX IF NOT EXISTS idx_study_page_shares_expires_at ON public.study_page_shares (expires_at);

ALTER TABLE public.study_page_shares ENABLE ROW LEVEL SECURITY;

-- Owner can view and delete their own share rows; public reads go through the server API route.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'study_page_shares' AND policyname = 'Users manage own study page shares'
  ) THEN
    CREATE POLICY "Users manage own study page shares"
      ON public.study_page_shares
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
