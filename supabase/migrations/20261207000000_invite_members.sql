-- Pre-named party members for the party-level RSVP prototype (DIGT 4103).
--
-- Additive only: invites keeps its lead guest (guest_name) and max_guests, and
-- replace_rsvps() is untouched, so the baseline lead-guest RSVP flow reads and
-- writes exactly as before. Baseline RSVP rows simply have member_id = NULL.
--
-- Changes:
--   1. invite_members: the named people on an invite, in order, one marked lead.
--   2. rsvps.member_id: links a person's RSVP to their member row. A member with
--      no RSVP row is unanswered; no placeholder rows are created.
--   3. invite_member_status view: answered / unanswered counts per invite.
--
-- Not enforced here: member count <= invites.max_guests (checked by the seed
-- check script and the prototype instead of a trigger).

BEGIN;

-- 1: members ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invite_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id UUID REFERENCES invites(id) ON DELETE CASCADE NOT NULL,
  wedding_id UUID REFERENCES weddings(id) ON DELETE CASCADE NOT NULL,
  full_name TEXT NOT NULL CHECK (btrim(full_name) <> ''),
  position INT NOT NULL CHECK (position >= 1),
  is_lead BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (invite_id, position),
  -- Target for the composite FK below, so an RSVP can only point at a member
  -- of its own invite.
  UNIQUE (id, invite_id)
);

-- At most one lead per invite.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invite_members_one_lead
  ON invite_members (invite_id) WHERE is_lead;

-- Name lookup across every member of a wedding (mirrors idx_invites_wedding_guest_ci).
CREATE INDEX IF NOT EXISTS idx_invite_members_wedding_name_ci
  ON invite_members (wedding_id, lower(full_name));

-- 2: link RSVPs to members ----------------------------------------------------
ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS member_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rsvps_member_fk') THEN
    ALTER TABLE rsvps
      ADD CONSTRAINT rsvps_member_fk
      FOREIGN KEY (member_id, invite_id)
      REFERENCES invite_members (id, invite_id)
      ON DELETE CASCADE;
  END IF;
END $$;

-- One RSVP per member. NULL (baseline rows) is not constrained.
CREATE UNIQUE INDEX IF NOT EXISTS idx_rsvps_member_id
  ON rsvps (member_id) WHERE member_id IS NOT NULL;

-- RLS: same shape as invites ("Couple manages invites"). No anon access; guests
-- only reach members through API routes running under the service-role key.
ALTER TABLE invite_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Couple manages invite members" ON invite_members;
CREATE POLICY "Couple manages invite members" ON invite_members FOR ALL TO authenticated
  USING (wedding_id IN (
    SELECT id FROM weddings WHERE couple_id = (SELECT auth.uid())
  ));

-- 3: unanswered count per invite ---------------------------------------------
-- security_invoker so the view applies the caller's RLS, not the owner's.
CREATE OR REPLACE VIEW invite_member_status
  WITH (security_invoker = true) AS
SELECT
  m.invite_id,
  m.wedding_id,
  COUNT(*)::int AS members,
  COUNT(r.id)::int AS answered,
  (COUNT(*) - COUNT(r.id))::int AS unanswered
FROM invite_members m
LEFT JOIN rsvps r ON r.member_id = m.id
GROUP BY m.invite_id, m.wedding_id;

COMMIT;
