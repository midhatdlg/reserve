-- Print the test wedding's invites with their parties and start state.
--
--   psql "$DB_URL" -f supabase/study/seed-report.sql
--
-- "Baseline lookup" is the only name the baseline accepts (the lead).
-- "Party lookup" is every name the prototype accepts (any member).

\pset border 2
\pset format aligned

SELECT
  i.token,
  i.guest_name AS lead,
  string_agg(m.full_name, ', ' ORDER BY m.is_lead DESC, m.position) AS members,
  i.max_guests AS max,
  i.guest_name AS baseline_lookup,
  CASE WHEN dup.n > 1 THEN 'any member + email (' || dup.n || ' invites share the lead name)'
       ELSE 'any member' END AS party_lookup,
  CASE
    WHEN i.status = 'declined' THEN 'declined (' || s.answered || '/' || s.members || ' answered)'
    WHEN s.answered = 0 THEN 'no response'
    WHEN s.unanswered = 0 THEN 'responded (' || s.answered || '/' || s.members || ')'
    ELSE 'partly answered (' || s.answered || '/' || s.members || ', ' || s.unanswered || ' unanswered)'
  END
    || CASE WHEN COUNT(m.id) < i.max_guests THEN ' + ' || (i.max_guests - COUNT(m.id)) || ' unnamed slot(s)' ELSE '' END
    AS start_state
FROM invites i
JOIN invite_members m ON m.invite_id = i.id
JOIN invite_member_status s ON s.invite_id = i.id
JOIN LATERAL (
  SELECT COUNT(*) AS n FROM invites o
  WHERE o.wedding_id = i.wedding_id AND lower(o.guest_name) = lower(i.guest_name)
) dup ON true
WHERE i.wedding_id = '22222222-2222-2222-2222-222222222222'
GROUP BY i.id, i.token, i.guest_name, i.max_guests, i.status, s.answered, s.members, s.unanswered, dup.n
ORDER BY i.token;
