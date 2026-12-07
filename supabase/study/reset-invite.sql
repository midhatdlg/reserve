-- Reset one test-wedding invite to "no response" so a participant session starts clean.
-- Removes every RSVP row for the invite (linked to members or not) and sets it back to pending.
-- Members, the invite itself and every other invite are untouched.
--
--   psql "$DB_URL" -v token=tok_family -f supabase/study/reset-invite.sql
--
-- To restore an invite's seeded start state instead (e.g. tok_returning, tok_partial),
-- re-run the whole seed: psql "$DB_URL" -f supabase/seed.sql

\set ON_ERROR_STOP on

-- psql variables are not visible inside DO blocks, so pass the token through a setting.
SELECT set_config('study.token', :'token', false);

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM invites
    WHERE token = current_setting('study.token')
      AND wedding_id = '22222222-2222-2222-2222-222222222222'
  ) THEN
    RAISE EXCEPTION 'No test-wedding invite with token %', current_setting('study.token');
  END IF;
END $$;

DELETE FROM rsvps
WHERE invite_id = (SELECT id FROM invites WHERE token = current_setting('study.token'));

UPDATE invites
SET status = 'pending', responded_at = NULL
WHERE token = current_setting('study.token');

COMMIT;

SELECT i.token, i.guest_name AS lead, i.status,
       COALESCE(s.members, 0) AS members, COALESCE(s.unanswered, 0) AS unanswered
FROM invites i
LEFT JOIN invite_member_status s ON s.invite_id = i.id
WHERE i.token = current_setting('study.token');
