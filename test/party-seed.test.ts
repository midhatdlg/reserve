import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { membersInOrder, partyStatus, resolvePartyMatch, type InviteMember } from '@/lib/party-lookup';
import type { InviteForLookup } from '@/lib/invite-lookup';

// Static checks on supabase/seed.sql, so CI covers the party seed without a database.
// supabase/study/check-seed.sql runs the database-level checks (including re-running the seed).

const seed = readFileSync(join(process.cwd(), 'supabase', 'seed.sql'), 'utf8');
const WEDDING = '22222222-2222-2222-2222-222222222222';

const invites: (InviteForLookup & { token: string; status: string })[] = [];
for (const m of seed.matchAll(
  /\('([0-9a-f-]{36})', '22222222-[^']+', '(tok_\w+)',\s+'([^']+)',\s+(\d+),\s+(?:\d+|NULL),\s+(?:'[^']*'|NULL),\s+'([^']+)',\s*'(\w+)'/g,
)) {
  invites.push({
    id: m[1], wedding_id: WEDDING, token: m[2], guest_name: m[3], max_guests: Number(m[4]),
    email: m[5], status: m[6], table_number: null, table_name: null,
  });
}

const members: InviteMember[] = [...seed.matchAll(
  /\('(55555555-[^']+)', '([^']+)', '22222222-[^']+', '([^']+)',\s*(\d+), (true|false)\)/g,
)].map((m) => ({ id: m[1], invite_id: m[2], full_name: m[3], position: Number(m[4]), is_lead: m[5] === 'true' }));

const rsvps = [...seed.matchAll(/\('([^']+)', '22222222-[^']+', '(55555555-[^']+)', '([^']+)',\s+(true|false)/g)]
  .map((m) => ({ invite_id: m[1], member_id: m[2], person_name: m[3], attending: m[4] === 'true' }));

const byToken = (token: string) => {
  const inv = invites.find((i) => i.token === token);
  if (!inv) throw new Error(`no invite ${token}`);
  return inv;
};

describe('party seed', () => {
  it('parses every invite and member', () => {
    expect(invites).toHaveLength(14);
    expect(members).toHaveLength(36);
    expect(rsvps).toHaveLength(4);
  });

  it('keeps the Phase 2 test wedding values', () => {
    expect(seed).toMatch(/'Ada and Ben \(Test\)',\s*'2027-06-12'/);
    expect(seed).toMatch(/'\["Beef","Chicken","Vegetarian"\]'::jsonb/);
    expect(byToken('tok_couple')).toMatchObject({ guest_name: 'Dana Lee', max_guests: 2 });
    expect(seed).toMatch(/'Dana Lee',\s+2,\s+5,\s+'Ivy'/);
  });

  it('uses unique, fixed ids and example.com emails only', () => {
    expect(new Set(members.map((m) => m.id)).size).toBe(members.length);
    expect(new Set(invites.map((i) => i.id)).size).toBe(invites.length);
    expect(invites.every((i) => i.email?.endsWith('@example.com'))).toBe(true);
  });

  it('names every invite\'s people, lead first, positions 1..n, within max_guests', () => {
    for (const inv of invites) {
      const party = membersInOrder(members, inv.id);
      expect(party.length, inv.token).toBeGreaterThan(0);
      expect(party[0], inv.token).toMatchObject({ is_lead: true, position: 1, full_name: inv.guest_name });
      expect(party.map((m) => m.position), inv.token).toEqual(party.map((_, i) => i + 1));
      expect(party.length, inv.token).toBeLessThanOrEqual(inv.max_guests);
    }
  });

  it('links every RSVP to a member of the same invite', () => {
    for (const r of rsvps) {
      const member = members.find((m) => m.id === r.member_id);
      expect(member?.invite_id, r.person_name).toBe(r.invite_id);
      expect(member?.full_name).toBe(r.person_name);
    }
  });

  it('has the expected start states', () => {
    const unanswered = (token: string) => partyStatus(members, rsvps, byToken(token).id).unanswered;
    expect(unanswered('tok_partial')).toBe(2);
    expect(partyStatus(members, rsvps, byToken('tok_partial').id).unansweredMembers.map((m) => m.full_name))
      .toEqual(['Ella Carter', 'Max Carter']);
    expect(unanswered('tok_returning')).toBe(0);
    expect(byToken('tok_returning').status).toBe('responded');
    expect(unanswered('tok_family')).toBe(4);
    expect(unanswered('tok_family_b')).toBe(4);
    expect(membersInOrder(members, byToken('tok_large').id).length).toBeGreaterThanOrEqual(8);
    expect(membersInOrder(members, byToken('tok_couple').id)).toHaveLength(1); // blank Guest 2 slot
  });

  it('finds a party by a non-lead member, and needs an email for the shared lead name', () => {
    const r = resolvePartyMatch(invites, members, 'Riley Park');
    expect(r.kind === 'matched' && r.invite.id).toBe(byToken('tok_family').id);
    expect(resolvePartyMatch(invites, members, 'Chris Smith').kind).toBe('ambiguous');
  });

  it('only uses meals the wedding offers', () => {
    const meals = [...seed.matchAll(/'55555555-[^']+', '[^']+',\s+(?:true|false),\s+'(\w+)'/g)].map((m) => m[1]);
    expect(meals.length).toBeGreaterThan(0);
    for (const meal of meals) expect(['Beef', 'Chicken', 'Vegetarian']).toContain(meal);
  });
});

describe('invite_members migration', () => {
  const file = readdirSync(join(process.cwd(), 'supabase', 'migrations')).find((f) => f.endsWith('_invite_members.sql'));
  const sql = file ? readFileSync(join(process.cwd(), 'supabase', 'migrations', file), 'utf8') : '';

  it('exists and is additive (does not touch replace_rsvps or drop anything on invites/rsvps)', () => {
    expect(file).toBeDefined();
    expect(sql).not.toMatch(/(CREATE OR REPLACE|DROP) FUNCTION\s+replace_rsvps/i);
    expect(sql).not.toMatch(/DROP (TABLE|COLUMN)/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS member_id UUID;/);
  });

  it('enables RLS with the same couple-owns-wedding policy as invites', () => {
    expect(sql).toMatch(/ALTER TABLE invite_members ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/ON invite_members FOR ALL TO authenticated\s+USING \(wedding_id IN \(\s+SELECT id FROM weddings WHERE couple_id = \(SELECT auth\.uid\(\)\)/);
    expect(sql).not.toMatch(/TO anon/i);
  });
});
