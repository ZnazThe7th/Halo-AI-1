-- Halo: secure sign-in, safe saving, public booking and ratings.
-- Run once in Supabase > SQL Editor. Safe to run again. Deletes no customer data.
--
-- BEFORE running it, add SUPABASE_SERVICE_ROLE_KEY to Vercel and have the new version ready to
-- deploy: this closes the database to the old anon key, so the old version stops working.
-- Everyone has to sign in again afterwards.

BEGIN;

ALTER TABLE user_data ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE user_data ADD COLUMN IF NOT EXISTS booking_slug TEXT;
-- Each sign-in's own background color and design.
ALTER TABLE user_data ADD COLUMN IF NOT EXISTS look JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_data_booking_slug ON user_data(booking_slug);

-- Only a hash of each session is stored, so a leaked table can't be used to sign in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_email TEXT NOT NULL REFERENCES user_data(email) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_email);

CREATE TABLE IF NOT EXISTS password_resets (
  user_email TEXT PRIMARY KEY REFERENCES user_data(email) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS rating_requests (
  token_hash TEXT PRIMARY KEY,
  user_email TEXT NOT NULL REFERENCES user_data(email) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  window_start TIMESTAMPTZ NOT NULL
);

-- Counts one attempt and returns whether it is allowed.
CREATE OR REPLACE FUNCTION hit_rate_limit(p_key TEXT, p_max INTEGER, p_window_seconds INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_hits INTEGER;
BEGIN
  IF random() < 0.01 THEN
    DELETE FROM rate_limits WHERE window_start < NOW() - INTERVAL '2 days';
  END IF;
  INSERT INTO rate_limits AS r (key, hits, window_start) VALUES (p_key, 1, NOW())
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN r.window_start < NOW() - make_interval(secs => p_window_seconds) THEN 1 ELSE r.hits + 1 END,
    window_start = CASE WHEN r.window_start < NOW() - make_interval(secs => p_window_seconds) THEN NOW() ELSE r.window_start END
  RETURNING hits INTO v_hits;
  RETURN v_hits <= p_max;
END $$;

-- Close the database to everyone except Halo's server.
DROP POLICY IF EXISTS "Users can read their own data" ON user_data;
DROP POLICY IF EXISTS "Users can update their own data" ON user_data;
DROP POLICY IF EXISTS "Users can insert their own data" ON user_data;
DROP POLICY IF EXISTS "Devices full access" ON devices;
DROP POLICY IF EXISTS "Savepoints full access" ON savepoints;

ALTER TABLE user_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE savepoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE rating_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON user_data, devices, savepoints, sessions, password_resets, rating_requests, rate_limits FROM anon, authenticated;
REVOKE ALL ON FUNCTION hit_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT ALL ON user_data, devices, savepoints, sessions, password_resets, rating_requests, rate_limits TO service_role;
GRANT EXECUTE ON FUNCTION hit_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

COMMIT;
