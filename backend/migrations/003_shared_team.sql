-- Halo: a team shared by several people.
-- Run once in Supabase > SQL Editor, BEFORE deploying the version that needs it. Safe to run again.
-- It only adds three empty tables. Nothing that exists is changed, and the version already
-- running ignores them.

BEGIN;

CREATE TABLE IF NOT EXISTS teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_email TEXT NOT NULL UNIQUE REFERENCES user_data(email) ON DELETE CASCADE,
  rates JSONB NOT NULL,              -- Every list of tasks and rates the team has had, oldest first
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Everyone who is or was in the team, including its owner.
CREATE TABLE IF NOT EXISTS team_members (
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL REFERENCES user_data(email) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  kept JSONB,                        -- The team work of someone who left, as it was then
  PRIMARY KEY (team_id, user_email)
);
-- One team per person.
CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_active ON team_members(user_email) WHERE active;

-- Only a hash of each link is stored, so a leaked table can't be used to join.
CREATE TABLE IF NOT EXISTS team_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email TEXT,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_team_invites_team ON team_invites(team_id);

-- Closed to everyone except Halo's server, like every other table.
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON teams, team_members, team_invites FROM anon, authenticated;
GRANT ALL ON teams, team_members, team_invites TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
