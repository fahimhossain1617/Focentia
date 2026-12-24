-- Migration 036: Harden RLS policies on public.shared_notes
-- Do NOT apply without owner review.
-- Ensures only authenticated owners can insert/update/delete their own shared notes,
-- while preserving public read-only access by share link ID.

ALTER TABLE public.shared_notes ENABLE ROW LEVEL SECURITY;

-- 1. SELECT: Public read-only access by share ID (unchanged, needed for /?shared_note=<id> links)
DROP POLICY IF EXISTS "Anyone can view shared notes" ON public.shared_notes;
CREATE POLICY "Anyone can view shared notes"
    ON public.shared_notes FOR SELECT
    USING (true);

-- 2. INSERT: Authenticated users can only insert rows where they are the author
DROP POLICY IF EXISTS "Anyone can insert shared notes" ON public.shared_notes;
CREATE POLICY "Users can insert own shared notes"
    ON public.shared_notes FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = author_id);

-- 3. UPDATE: Only the owner can update their own shared notes
DROP POLICY IF EXISTS "Users can update own shared notes" ON public.shared_notes;
CREATE POLICY "Users can update own shared notes"
    ON public.shared_notes FOR UPDATE
    TO authenticated
    USING (auth.uid() = author_id)
    WITH CHECK (auth.uid() = author_id);

-- 4. DELETE: Only the owner can delete their own shared notes
DROP POLICY IF EXISTS "Users can delete own shared notes" ON public.shared_notes;
CREATE POLICY "Users can delete own shared notes"
    ON public.shared_notes FOR DELETE
    TO authenticated
    USING (auth.uid() = author_id);
