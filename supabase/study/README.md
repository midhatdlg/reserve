# Party RSVP study data (DIGT 4103)

Seed data and scripts for comparing the baseline lead-guest RSVP with the party-level RSVP prototype. Everything is fictional; all emails are `@example.com`.

Run these from the repo root against a **local** Supabase (`npm run setup:local`, which needs Docker and the Supabase CLI). The local database URL is:

```bash
export DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

| Task | Command |
|------|---------|
| Reset the whole database and re-seed | `npm run db:reset` |
| Re-seed only (faster, keeps the schema) | `psql "$DB_URL" -f supabase/seed.sql` |
| Reset one invite to "no response" | `psql "$DB_URL" -v token=tok_family -f supabase/study/reset-invite.sql` |
| Print invites, members and start states | `psql "$DB_URL" -f supabase/study/seed-report.sql` |
| Check the seed (re-runs it twice) | `psql "$DB_URL" -f supabase/study/check-seed.sql` |

`reset-invite.sql` clears every answer on that invite. To get back a seeded start state that has answers (`tok_returning`, `tok_partial`, `tok_declined`), re-seed instead.

## Invites on the test wedding (`/invite/ada-and-ben`)

| Token | Lead | Members | Max | Covers | Start state |
|-------|------|---------|-----|--------|-------------|
| `tok_couple` | Dana Lee | Dana Lee | 2 | G1 blank Guest 2 slot | no response, 1 unnamed slot |
| `tok_family` | Frankie Park | Frankie, Jordan, Riley, Sam Park | 4 | Main task, household A | no response |
| `tok_family_b` | Morgan Reyes | Morgan, Casey, Avery, Quinn Reyes | 4 | Main task, household B (counterbalance) | no response |
| `tok_pair` | Hana Ito | Hana Ito, Leo Ortiz | 2 | Couple, both named | no response |
| `tok_unknown` | Sam Okafor | Sam Okafor, Kit Lindqvist | 2 | E2: lead doesn't know Kit's details | no response |
| `tok_large` | Rosa Delgado | 9 named (Delgado, Vargas) | 10 | Large party, per-guest cards | no response, 1 unnamed slot |
| `tok_solo`, `tok_dup` | Chris Smith (both) | Chris Smith | 1 | 2a: same name, needs email | no response |
| `tok_accents` | Zoë Lefèvre | Zoë, Anaïs Lefèvre | 2 | E1 accents | no response |
| `tok_hyphen` | Mary-Jane Okonkwo-Smith | + Tobi Okonkwo-Smith | 2 | E1 hyphenated surname | no response |
| `tok_translit` | Mohammed Al-Rashid | + Aisha Al-Rashid | 2 | E1 transliteration (Muhammad?) | no response |
| `tok_returning` | Nadia Haddad | Nadia, Omar Haddad | 2 | Returning guest, "Update your response" | responded (2/2) |
| `tok_partial` | Owen Carter | Owen, Ella, Max Carter | 3 | Partly answered party | 1/3 answered, 2 unanswered |
| `tok_declined` | Gwen Reed | Gwen Reed | 1 | Declined guest | declined |

Main task for both households: 3 attend with different meals, 1 has a dietary restriction, 1 declines. Meals on the wedding: Beef, Chicken, Vegetarian.

The baseline still reads only `guest_name` and `max_guests` from these invites. Its lookup only accepts the lead name.

On the baseline, `tok_partial` opens straight on "Update your response" listing only Owen, because the baseline builds its form from existing RSVP rows.
