-- Test/dev seed data for the Joy-style invite flow.
-- Applied automatically on `supabase db reset` thanks to
-- [db.seed].sql_paths in supabase/config.toml.
--
-- Fixture layout:
--   couple        test@example.com
--   wedding       slug='ada-and-ben', "Ada and Ben (Test)", Sat 12 June 2027,
--                 Sage, meals Beef / Chicken / Vegetarian, published, strict match ON
--   invites       solo (Chris Smith), Dana Lee (alone, max_guests 2, Guest 2 slot blank),
--                 family of four (Frankie Park, max_guests 4),
--                 duplicate name (Chris Smith #2 w/ email tiebreaker),
--                 declined guest (Gwen Reed)
--                 + DIGT 4103 party study invites (see the block below the invites)
--   members       every invite's people named in invite_members, lead first;
--                 the baseline still reads only guest_name + max_guests
--   events        2 itinerary rows
--   photos        2 photos
--   question      1 public, answered FAQ
--   unpublished   second wedding with slug='unpublished' to test 404

BEGIN;

-- Wipe existing test data so the seed is idempotent. The initial migration
-- defines couples.id as auth.uid() default; seed rows get explicit ids so we
-- can reference them without an auth session.
DELETE FROM couples WHERE email IN ('test@example.com');

INSERT INTO couples (id, email, name_1, name_2, plan_tier)
VALUES ('11111111-1111-1111-1111-111111111111', 'test@example.com', 'Ada', 'Ben', 'standard');

INSERT INTO weddings (id, couple_id, slug, title, wedding_date, venue_name, venue_address, template_id, selected_blocks, is_published, save_the_date_mode, envelope_enabled, envelope_initials, timezone, meal_options, strict_name_match)
VALUES (
  '22222222-2222-2222-2222-222222222222',
  '11111111-1111-1111-1111-111111111111',
  'ada-and-ben',
  'Ada and Ben (Test)',
  '2027-06-12',
  'The Old Barn',
  '1 High Street, Bath, UK',
  'sage',
  ARRAY['countdown','rsvp','table','itinerary','qna','photos','map'],
  true,
  false,
  true,
  'A & B',
    'Europe/London',
    '["Beef","Chicken","Vegetarian"]'::jsonb,
    true
);

INSERT INTO weddings (id, couple_id, slug, title, wedding_date, is_published, strict_name_match, timezone)
VALUES (
  '33333333-3333-3333-3333-333333333333',
  '11111111-1111-1111-1111-111111111111',
  'unpublished',
  'Secret',
  '2027-01-01',
  false,
  true,
  'Europe/London'
);

-- Invites -----------------------------------------------------------------
INSERT INTO invites (id, wedding_id, token, guest_name, max_guests, table_number, table_name, email, status)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'tok_solo',      'Chris Smith',  1, 3,  'Magnolia', 'chris@example.com',    'pending'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'tok_couple',    'Dana Lee',     2, 5,  'Ivy',      'dana@example.com',     'pending'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'tok_family',    'Frankie Park', 4, 7,  'Oak',      'frankie@example.com',  'pending'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', '22222222-2222-2222-2222-222222222222', 'tok_dup',       'Chris Smith',  1, 3,  'Magnolia', 'chris2@example.com',   'pending'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '22222222-2222-2222-2222-222222222222', 'tok_declined',  'Gwen Reed',    1, NULL, NULL,     'gwen@example.com',     'declined');

-- DIGT 4103 party study invites. All names fictional, all emails example.com.
-- Ids are fixed so the seed is deterministic and the study scripts can refer to them.
INSERT INTO invites (id, wedding_id, token, guest_name, max_guests, table_number, table_name, email, status, responded_at)
VALUES
  ('44444444-4444-4444-4444-000000000011', '22222222-2222-2222-2222-222222222222', 'tok_pair',      'Hana Ito',                2,  NULL, NULL, 'hana@example.com',    'pending',   NULL),
  ('44444444-4444-4444-4444-000000000012', '22222222-2222-2222-2222-222222222222', 'tok_family_b',  'Morgan Reyes',            4,  NULL, NULL, 'morgan@example.com',  'pending',   NULL),
  ('44444444-4444-4444-4444-000000000013', '22222222-2222-2222-2222-222222222222', 'tok_unknown',   'Sam Okafor',              2,  NULL, NULL, 'sam@example.com',     'pending',   NULL),
  ('44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'tok_large',     'Rosa Delgado',            10, NULL, NULL, 'rosa@example.com',    'pending',   NULL),
  ('44444444-4444-4444-4444-000000000015', '22222222-2222-2222-2222-222222222222', 'tok_accents',   'Zoë Lefèvre',             2,  NULL, NULL, 'zoe@example.com',     'pending',   NULL),
  ('44444444-4444-4444-4444-000000000016', '22222222-2222-2222-2222-222222222222', 'tok_hyphen',    'Mary-Jane Okonkwo-Smith', 2,  NULL, NULL, 'maryjane@example.com','pending',   NULL),
  ('44444444-4444-4444-4444-000000000017', '22222222-2222-2222-2222-222222222222', 'tok_translit',  'Mohammed Al-Rashid',      2,  NULL, NULL, 'mohammed@example.com','pending',   NULL),
  ('44444444-4444-4444-4444-000000000018', '22222222-2222-2222-2222-222222222222', 'tok_returning', 'Nadia Haddad',            2,  NULL, NULL, 'nadia@example.com',   'responded', '2026-11-20T18:00:00Z'),
  ('44444444-4444-4444-4444-000000000019', '22222222-2222-2222-2222-222222222222', 'tok_partial',   'Owen Carter',             3,  NULL, NULL, 'owen@example.com',    'pending',   NULL);

-- Party members (invite_members) --------------------------------------------
-- Member id = 55555555-...-00000000 + 2-hex invite code + 2-digit position.
-- Lead is position 1 and has the same name as invites.guest_name.
INSERT INTO invite_members (id, invite_id, wedding_id, full_name, position, is_lead)
VALUES
  -- Existing invites
  ('55555555-5555-5555-5555-000000000a01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'Chris Smith',  1, true),
  -- Dana Lee is coming alone: max_guests 2 but only one named member (blank Guest 2 slot, G1).
  ('55555555-5555-5555-5555-000000000b01', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'Dana Lee',     1, true),
  -- Household A (main study task).
  ('55555555-5555-5555-5555-000000000c01', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'Frankie Park', 1, true),
  ('55555555-5555-5555-5555-000000000c02', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'Jordan Park',  2, false),
  ('55555555-5555-5555-5555-000000000c03', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'Riley Park',   3, false),
  ('55555555-5555-5555-5555-000000000c04', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'Sam Park',     4, false),
  ('55555555-5555-5555-5555-000000000d01', 'dddddddd-dddd-dddd-dddd-dddddddddddd', '22222222-2222-2222-2222-222222222222', 'Chris Smith',  1, true),
  ('55555555-5555-5555-5555-000000000e01', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '22222222-2222-2222-2222-222222222222', 'Gwen Reed',    1, true),
  -- Couple, both named.
  ('55555555-5555-5555-5555-000000001101', '44444444-4444-4444-4444-000000000011', '22222222-2222-2222-2222-222222222222', 'Hana Ito',     1, true),
  ('55555555-5555-5555-5555-000000001102', '44444444-4444-4444-4444-000000000011', '22222222-2222-2222-2222-222222222222', 'Leo Ortiz',    2, false),
  -- Household B: same shape as household A, different names (counterbalancing).
  ('55555555-5555-5555-5555-000000001201', '44444444-4444-4444-4444-000000000012', '22222222-2222-2222-2222-222222222222', 'Morgan Reyes', 1, true),
  ('55555555-5555-5555-5555-000000001202', '44444444-4444-4444-4444-000000000012', '22222222-2222-2222-2222-222222222222', 'Casey Reyes',  2, false),
  ('55555555-5555-5555-5555-000000001203', '44444444-4444-4444-4444-000000000012', '22222222-2222-2222-2222-222222222222', 'Avery Reyes',  3, false),
  ('55555555-5555-5555-5555-000000001204', '44444444-4444-4444-4444-000000000012', '22222222-2222-2222-2222-222222222222', 'Quinn Reyes',  4, false),
  -- E2: the lead does not know Kit's meal or dietary needs (the task prompt says so).
  ('55555555-5555-5555-5555-000000001301', '44444444-4444-4444-4444-000000000013', '22222222-2222-2222-2222-222222222222', 'Sam Okafor',   1, true),
  ('55555555-5555-5555-5555-000000001302', '44444444-4444-4444-4444-000000000013', '22222222-2222-2222-2222-222222222222', 'Kit Lindqvist',2, false),
  -- Large party (9 of max 10) to stress the per-guest cards.
  ('55555555-5555-5555-5555-000000001401', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Rosa Delgado',  1, true),
  ('55555555-5555-5555-5555-000000001402', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Luis Delgado',  2, false),
  ('55555555-5555-5555-5555-000000001403', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Marta Delgado', 3, false),
  ('55555555-5555-5555-5555-000000001404', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Pablo Delgado', 4, false),
  ('55555555-5555-5555-5555-000000001405', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Inés Delgado',  5, false),
  ('55555555-5555-5555-5555-000000001406', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Teo Delgado',   6, false),
  ('55555555-5555-5555-5555-000000001407', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Lucía Delgado', 7, false),
  ('55555555-5555-5555-5555-000000001408', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Mateo Vargas',  8, false),
  ('55555555-5555-5555-5555-000000001409', '44444444-4444-4444-4444-000000000014', '22222222-2222-2222-2222-222222222222', 'Elena Vargas',  9, false),
  -- E1: accents, hyphenated surnames, a transliterated name ("Mohammed" may be typed "Muhammad").
  ('55555555-5555-5555-5555-000000001501', '44444444-4444-4444-4444-000000000015', '22222222-2222-2222-2222-222222222222', 'Zoë Lefèvre',             1, true),
  ('55555555-5555-5555-5555-000000001502', '44444444-4444-4444-4444-000000000015', '22222222-2222-2222-2222-222222222222', 'Anaïs Lefèvre',           2, false),
  ('55555555-5555-5555-5555-000000001601', '44444444-4444-4444-4444-000000000016', '22222222-2222-2222-2222-222222222222', 'Mary-Jane Okonkwo-Smith', 1, true),
  ('55555555-5555-5555-5555-000000001602', '44444444-4444-4444-4444-000000000016', '22222222-2222-2222-2222-222222222222', 'Tobi Okonkwo-Smith',      2, false),
  ('55555555-5555-5555-5555-000000001701', '44444444-4444-4444-4444-000000000017', '22222222-2222-2222-2222-222222222222', 'Mohammed Al-Rashid',      1, true),
  ('55555555-5555-5555-5555-000000001702', '44444444-4444-4444-4444-000000000017', '22222222-2222-2222-2222-222222222222', 'Aisha Al-Rashid',         2, false),
  -- Returning guest: whole party already answered ("Update your response").
  ('55555555-5555-5555-5555-000000001801', '44444444-4444-4444-4444-000000000018', '22222222-2222-2222-2222-222222222222', 'Nadia Haddad', 1, true),
  ('55555555-5555-5555-5555-000000001802', '44444444-4444-4444-4444-000000000018', '22222222-2222-2222-2222-222222222222', 'Omar Haddad',  2, false),
  -- Partly answered: Owen replied for himself only; Ella and Max are unanswered.
  ('55555555-5555-5555-5555-000000001901', '44444444-4444-4444-4444-000000000019', '22222222-2222-2222-2222-222222222222', 'Owen Carter',  1, true),
  ('55555555-5555-5555-5555-000000001902', '44444444-4444-4444-4444-000000000019', '22222222-2222-2222-2222-222222222222', 'Ella Carter',  2, false),
  ('55555555-5555-5555-5555-000000001903', '44444444-4444-4444-4444-000000000019', '22222222-2222-2222-2222-222222222222', 'Max Carter',   3, false);

-- RSVPs: only for people who have answered. A member without a row is unanswered.
INSERT INTO rsvps (invite_id, wedding_id, member_id, person_name, attending, meal_preference, dietary_notes)
VALUES
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-000000000e01', 'Gwen Reed',    false, NULL,         NULL),
  ('44444444-4444-4444-4444-000000000018', '22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-000000001801', 'Nadia Haddad', true,  'Chicken',    NULL),
  ('44444444-4444-4444-4444-000000000018', '22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-000000001802', 'Omar Haddad',  true,  'Vegetarian', 'Tree nut allergy'),
  ('44444444-4444-4444-4444-000000000019', '22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-000000001901', 'Owen Carter',  true,  'Beef',       NULL);

-- Events ------------------------------------------------------------------
INSERT INTO events (wedding_id, name, event_type, start_time, end_time, location, sort_order)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'Ceremony', 'ceremony', '2026-09-12T14:00:00+01:00', '2026-09-12T15:00:00+01:00', 'Chapel', 1),
  ('22222222-2222-2222-2222-222222222222', 'Reception', 'reception', '2026-09-12T17:00:00+01:00', '2026-09-12T23:00:00+01:00', 'The Old Barn', 2);

-- Photos ------------------------------------------------------------------
INSERT INTO photos (wedding_id, image_url, caption, sort_order)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'https://placehold.co/600x400.jpg?text=1', 'Engagement', 1),
  ('22222222-2222-2222-2222-222222222222', 'https://placehold.co/600x400.jpg?text=2', 'Proposal', 2);

-- Questions ---------------------------------------------------------------
INSERT INTO questions (wedding_id, question_text, answer_text, is_pinned, is_public)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'Is there parking at the venue?', 'Yes, free on-site parking is available.', true, true);

COMMIT;
