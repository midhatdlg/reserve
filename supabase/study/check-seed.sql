-- Checks for the party seed. Runs the seed twice and fails loudly on any problem.
-- Run from the repo root against a LOCAL database only (it re-seeds the test wedding):
--
--   psql "$DB_URL" -f supabase/study/check-seed.sql
--
-- Checks:
--   1. re-running the seed does not duplicate invites, members or RSVPs
--   2. members come back in order: lead first, positions 1..n with no gaps
--   3. every lead member has the invite's guest_name (what the baseline reads)
--   4. no invite has more named members than max_guests
--   5. unanswered counts match the expected start states
--   6. a non-lead member name finds exactly one invite

\set ON_ERROR_STOP on

\i supabase/seed.sql
CREATE TEMP TABLE first_run AS
SELECT (SELECT COUNT(*) FROM invites) AS invites,
       (SELECT COUNT(*) FROM invite_members) AS members,
       (SELECT COUNT(*) FROM rsvps) AS rsvps;

\i supabase/seed.sql

DO $$
DECLARE
  a RECORD;
  b RECORD;
  bad TEXT;
BEGIN
  -- 1. Idempotent
  SELECT * INTO a FROM first_run;
  SELECT (SELECT COUNT(*) FROM invites) AS invites,
         (SELECT COUNT(*) FROM invite_members) AS members,
         (SELECT COUNT(*) FROM rsvps) AS rsvps INTO b;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'Re-running the seed changed row counts: % -> %', a, b;
  END IF;

  -- 2. Order: lead is position 1, positions are 1..n
  SELECT string_agg(token, ', ') INTO bad FROM (
    SELECT i.token
    FROM invites i JOIN invite_members m ON m.invite_id = i.id
    GROUP BY i.token
    HAVING MIN(m.position) <> 1 OR MAX(m.position) <> COUNT(*)
        OR bool_and(m.is_lead = (m.position = 1)) IS NOT TRUE
  ) x;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Member order wrong for: %', bad; END IF;

  -- 3. Lead name matches invites.guest_name
  SELECT string_agg(i.token, ', ') INTO bad
  FROM invites i JOIN invite_members m ON m.invite_id = i.id AND m.is_lead
  WHERE m.full_name <> i.guest_name;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Lead name differs from guest_name for: %', bad; END IF;

  -- 4. Members within max_guests
  SELECT string_agg(token, ', ') INTO bad FROM (
    SELECT i.token FROM invites i JOIN invite_members m ON m.invite_id = i.id
    GROUP BY i.token, i.max_guests HAVING COUNT(*) > i.max_guests
  ) x;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'More members than max_guests for: %', bad; END IF;

  -- 5. Expected unanswered counts
  SELECT string_agg(e.token || ' expected ' || e.unanswered || ' got ' || COALESCE(s.unanswered::text, 'none'), '; ') INTO bad
  FROM (VALUES ('tok_partial', 2), ('tok_returning', 0), ('tok_declined', 0), ('tok_family', 4), ('tok_large', 9)) AS e(token, unanswered)
  JOIN invites i ON i.token = e.token
  LEFT JOIN invite_member_status s ON s.invite_id = i.id
  WHERE s.unanswered IS DISTINCT FROM e.unanswered;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Unanswered counts wrong: %', bad; END IF;

  -- 6. Non-lead member lookup (same normalisation as lib/invite-lookup.ts)
  IF (SELECT COUNT(DISTINCT invite_id) FROM invite_members
      WHERE wedding_id = '22222222-2222-2222-2222-222222222222'
        AND lower(full_name) = lower('Riley Park')) <> 1 THEN
    RAISE EXCEPTION 'Non-lead lookup for Riley Park did not find exactly one invite';
  END IF;

  RAISE NOTICE 'Seed checks passed: % invites, % members, % rsvps (same after re-run)', b.invites, b.members, b.rsvps;
END $$;
