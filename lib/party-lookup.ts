/**
 * Party-level lookup for the pre-named RSVP prototype (DIGT 4103).
 *
 * Unlike resolveInviteMatch (lib/invite-lookup.ts, used by the baseline), a
 * visitor can be found by the name of ANY member of the party, not only the
 * lead guest. The baseline route keeps using resolveInviteMatch, so its
 * behaviour is unchanged.
 *
 * Same normalisation as the baseline (trim, lower-case, collapse spaces, no
 * accent stripping), so "Zoe" still does not match "Zoë" (finding E1).
 */
import { normaliseName, type InviteForLookup, type LookupResult } from './invite-lookup';

export interface InviteMember {
  id: string;
  invite_id: string;
  full_name: string;
  position: number;
  is_lead: boolean;
}

export interface MemberRsvp {
  member_id: string | null;
  attending: boolean;
}

export type PartyLookupResult =
  | { kind: 'matched'; invite: InviteForLookup; member: InviteMember | null }
  | Exclude<LookupResult, { kind: 'matched' }>;

/** The members of one invite, lead first then by position. */
export function membersInOrder(members: readonly InviteMember[], inviteId: string): InviteMember[] {
  return members
    .filter((m) => m.invite_id === inviteId)
    .sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || a.position - b.position);
}

/**
 * Match a typed name against every named member (and each invite's lead
 * guest_name, so invites with no member rows still match as before).
 * Several invites with the name -> email tiebreaker on invites.email, exactly
 * like the baseline.
 */
export function resolvePartyMatch(
  invites: readonly InviteForLookup[],
  members: readonly InviteMember[],
  name: string,
  email?: string | null,
): PartyLookupResult {
  const needle = normaliseName(name);
  if (!needle) return { kind: 'unmatched' };

  const matchedMember = new Map<string, InviteMember | null>();
  for (const m of members) {
    if (normaliseName(m.full_name) === needle && !matchedMember.has(m.invite_id)) {
      matchedMember.set(m.invite_id, m);
    }
  }
  for (const inv of invites) {
    if (normaliseName(inv.guest_name) === needle && !matchedMember.has(inv.id)) {
      matchedMember.set(inv.id, null);
    }
  }

  const candidates = invites.filter((i) => matchedMember.has(i.id));
  const matched = (invite: InviteForLookup): PartyLookupResult => ({
    kind: 'matched',
    invite,
    member: matchedMember.get(invite.id) ?? null,
  });

  if (candidates.length === 0) return { kind: 'unmatched' };
  if (candidates.length === 1) return matched(candidates[0]);

  const emailNeedle = (email ?? '').trim().toLowerCase();
  if (emailNeedle) {
    const byEmail = candidates.filter((i) => (i.email ?? '').trim().toLowerCase() === emailNeedle);
    if (byEmail.length === 1) return matched(byEmail[0]);
    if (byEmail.length === 0) return { kind: 'unmatched' };
    return { kind: 'ambiguous', count: byEmail.length };
  }
  return { kind: 'ambiguous', count: candidates.length };
}

export interface PartyStatus {
  members: number;
  answered: number;
  unanswered: number;
  /** Members with no RSVP row, in party order. */
  unansweredMembers: InviteMember[];
}

/** A member with no RSVP row is unanswered. Mirrors the invite_member_status view. */
export function partyStatus(
  members: readonly InviteMember[],
  rsvps: readonly MemberRsvp[],
  inviteId: string,
): PartyStatus {
  const party = membersInOrder(members, inviteId);
  const answeredIds = new Set(rsvps.map((r) => r.member_id).filter((id): id is string => id != null));
  const unansweredMembers = party.filter((m) => !answeredIds.has(m.id));
  return {
    members: party.length,
    answered: party.length - unansweredMembers.length,
    unanswered: unansweredMembers.length,
    unansweredMembers,
  };
}
