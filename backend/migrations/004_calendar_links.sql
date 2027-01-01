-- Halo: links between Halo and a person's other calendars.
-- Run once in Supabase > SQL Editor, BEFORE deploying the version that needs it. Safe to run again.
-- It only adds two empty tables. Nothing that exists is changed, and the version already
-- running ignores them.

BEGIN;

-- The private link that shows Halo in another calendar. It is kept as it is, so the person can copy it
-- again. All it opens is in this same database.
CREATE TABLE IF NOT EXISTS calendar_feeds (
  user_email TEXT PRIMARY KEY REFERENCES user_data(email) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The calendars a person pasted in, and when they are busy. Titles, places and guests are never stored.
CREATE TABLE IF NOT EXISTS calendar_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_email TEXT NOT NULL REFERENCES user_data(email) ON DELETE CASCADE,
  slot SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 3),  -- At most three for each person
  url TEXT NOT NULL,                                    -- Opens that calendar, so treat it like a password
  company TEXT NOT NULL,
  busy JSONB NOT NULL,                                  -- [[start, end], ...] in milliseconds
  read_at TIMESTAMPTZ NOT NULL,                         -- The last time it worked
  tried_at TIMESTAMPTZ NOT NULL,
  failing_since TIMESTAMPTZ,
  UNIQUE (user_email, slot)
);

-- Closed to everyone except Halo's server, like every other table.
ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calendar_feeds, calendar_sources FROM anon, authenticated;
GRANT ALL ON calendar_feeds, calendar_sources TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
