-- Halo: the task clock.
-- Run once in Supabase > SQL Editor, BEFORE deploying the version that needs it. Safe to run again.
-- It only adds an empty list to each account. Nothing is changed or deleted, and the version
-- already running ignores it.

ALTER TABLE user_data ADD COLUMN IF NOT EXISTS time_entries JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Daily copies of each account reuse the savepoints table, which needs no change.

NOTIFY pgrst, 'reload schema';
