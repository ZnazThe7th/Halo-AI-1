-- Halo: letting a person's own Claude into their account.
-- Run once in Supabase > SQL Editor, BEFORE deploying the version that needs it. Safe to run again.
-- It only adds two empty tables. Nothing that exists is changed, and the version already
-- running ignores them.

BEGIN;

-- One row from the moment a person agrees until they disconnect. Codes and keys are kept as
-- fingerprints only, so a copy of this table opens nothing.
CREATE TABLE IF NOT EXISTS claude_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_email TEXT NOT NULL REFERENCES user_data(email) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,       -- Exchanged for the first keys, once
  code_challenge TEXT NOT NULL,
  code_expires_at TIMESTAMPTZ NOT NULL,
  code_used BOOLEAN NOT NULL DEFAULT FALSE,
  access_hash TEXT UNIQUE,              -- Lasts an hour
  access_expires_at TIMESTAMPTZ,
  refresh_hash TEXT UNIQUE,             -- Renews it, and changes each time
  refresh_expires_at TIMESTAMPTZ,
  old_refresh_hash TEXT UNIQUE,         -- If this one is used again, someone else has it
  renewed_at TIMESTAMPTZ,
  shows_cards BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_claude_connections_user ON claude_connections(user_email);

-- A change waiting for the person's tap. Halo saves what is written here, never what Claude sends.
CREATE TABLE IF NOT EXISTS claude_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL REFERENCES claude_connections(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL,
  card JSONB NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'confirmed', 'left')),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_claude_cards_connection ON claude_cards(connection_id);

-- Closed to everyone except Halo's server, like every other table.
ALTER TABLE claude_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE claude_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON claude_connections, claude_cards FROM anon, authenticated;
GRANT ALL ON claude_connections, claude_cards TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
