import { describe, it, expect } from 'vitest';
import { resolveInviteMatch, type InviteForLookup } from './invite-lookup';
import { membersInOrder, partyStatus, resolvePartyMatch, type InviteMember } from './party-lookup';

function invite(id: string, guest_name: string, email: string | null = null, max_guests = 4): InviteForLookup {
  return { id, wedding_id: 'w', guest_name, email, max_guests, table_number: null, table_name: null };
}

function member(invite_id: string, position: number, full_name: string, is_lead = position === 1): InviteMember {
  return { id: `${invite_id}-m${position}`, invite_id, full_name, position, is_lead };
}

const park = invite('park', 'Frankie Park', 'frankie@example.com');
const chris1 = invite('chris1', 'Chris Smith', 'chris@example.com', 1);
const chris2 = invite('chris2', 'Chris Smith', 'chris2@example.com', 1);
const zoe = invite('zoe', 'Zoë Lefèvre', null, 2);
const invites = [park, chris1, chris2, zoe];

const members: InviteMember[] = [
  // Deliberately out of order to check sorting.
  member('park', 3, 'Riley Park'),
  member('park', 1, 'Frankie Park'),
  member('park', 4, 'Sam Park'),
  member('park', 2, 'Jordan Park'),
  member('chris1', 1, 'Chris Smith'),
  member('chris2', 1, 'Chris Smith'),
  member('zoe', 1, 'Zoë Lefèvre'),
  member('zoe', 2, 'Anaïs Lefèvre'),
];

describe('membersInOrder', () => {
  it('returns the party lead first, then by position', () => {
    expect(membersInOrder(members, 'park').map((m) => m.full_name)).toEqual([
      'Frankie Park', 'Jordan Park', 'Riley Park', 'Sam Park',
    ]);
  });

  it('puts the lead first even when the lead is not position 1', () => {
    const odd = [member('x', 1, 'A', false), member('x', 2, 'B', true)];
    expect(membersInOrder(odd, 'x').map((m) => m.full_name)).toEqual(['B', 'A']);
  });
});

describe('resolvePartyMatch', () => {
  it('finds the party by a non-lead member and says which member', () => {
    const r = resolvePartyMatch(invites, members, '  riley   PARK ');
    expect(r.kind).toBe('matched');
    if (r.kind === 'matched') {
      expect(r.invite.id).toBe('park');
      expect(r.member?.full_name).toBe('Riley Park');
    }
  });

  it('the baseline lookup does not find a non-lead member (unchanged behaviour)', () => {
    expect(resolveInviteMatch(invites, 'Riley Park').kind).toBe('unmatched');
  });

  it('still matches an invite with no member rows by its lead name', () => {
    const solo = invite('solo', 'Gwen Reed', null, 1);
    const r = resolvePartyMatch([solo], [], 'Gwen Reed');
    expect(r).toMatchObject({ kind: 'matched', member: null });
  });

  it('asks for an email when two invites share a name, and resolves with it', () => {
    expect(resolvePartyMatch(invites, members, 'Chris Smith')).toEqual({ kind: 'ambiguous', count: 2 });
    const r = resolvePartyMatch(invites, members, 'Chris Smith', 'CHRIS2@example.com');
    expect(r.kind === 'matched' && r.invite.id).toBe('chris2');
  });

  it('treats an email that matches neither invite as unmatched', () => {
    expect(resolvePartyMatch(invites, members, 'Chris Smith', 'nobody@example.com').kind).toBe('unmatched');
  });

  it('matches accented names exactly but not without the accents (finding E1)', () => {
    expect(resolvePartyMatch(invites, members, 'Anaïs Lefèvre').kind).toBe('matched');
    expect(resolvePartyMatch(invites, members, 'Anais Lefevre').kind).toBe('unmatched');
  });

  it('does not double-count an invite whose lead is also a member row', () => {
    const r = resolvePartyMatch(invites, members, 'Frankie Park');
    expect(r.kind === 'matched' && r.member?.position).toBe(1);
  });
});

describe('partyStatus', () => {
  it('counts members without an RSVP row as unanswered, in party order', () => {
    const rsvps = [
      { member_id: 'park-m1', attending: true },
      { member_id: 'park-m3', attending: false },
      { member_id: null, attending: true }, // a baseline row: not linked to anyone
    ];
    const s = partyStatus(members, rsvps, 'park');
    expect(s).toMatchObject({ members: 4, answered: 2, unanswered: 2 });
    expect(s.unansweredMembers.map((m) => m.full_name)).toEqual(['Jordan Park', 'Sam Park']);
  });

  it('a declined member counts as answered', () => {
    const s = partyStatus(members, [{ member_id: 'chris1-m1', attending: false }], 'chris1');
    expect(s.unanswered).toBe(0);
  });
});
