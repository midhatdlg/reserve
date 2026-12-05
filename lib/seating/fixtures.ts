/**
 * Fictional seed data for the study tasks (guest set X). All names are made up.
 * Every fixture has 6 tables of 8 seats.
 *
 *   task1  Seat a party: Khan family (4, RSVP'd) and two singles are unseated;
 *          Tables 1 and 2 are full, Table 4 has only 1 seat left.
 *   task2  Fix an over-full table: Table 3 holds 10 guests, including the Chen couple.
 *   task3  Recover and finish: 3 singles unseated; the study page fails the 2nd save.
 *
 * TODO (Parsa): add guest set Y with the same structure and different names.
 */
import type { InviteRow, RsvpRow } from './service';
import type { MockData, UpdateOutcome } from './mock-store';

interface InviteSpec {
  key: string;
  name: string;
  seats: number;
  group: string | null;
  table: number | null;
  /** Names of attending guests. Omit for an invite that has not RSVP'd yet. */
  rsvp?: string[];
}

function build(specs: InviteSpec[]): MockData {
  const invites: InviteRow[] = [];
  const rsvps: RsvpRow[] = [];
  for (const s of specs) {
    invites.push({
      id: `inv-${s.key}`,
      guest_name: s.name,
      max_guests: s.seats,
      table_number: s.rsvp ? null : s.table,
      group_name: s.group,
      status: s.rsvp ? 'attending' : 'pending',
    });
    s.rsvp?.forEach((person, i) => {
      rsvps.push({
        id: `rsvp-${s.key}-${i + 1}`,
        invite_id: `inv-${s.key}`,
        person_name: person,
        attending: true,
        table_number: s.table,
      });
    });
  }
  return { weddingId: 'mock-wedding', capacity: 8, tableCount: 6, invites, rsvps };
}

const smith: InviteSpec = { key: 'smith', name: 'Smith family', seats: 3, group: 'Family', table: 1, rsvp: ['James Smith', 'Mary Smith', 'Leo Smith'] };
const lee: InviteSpec = { key: 'lee', name: 'Lee family', seats: 5, group: 'Family', table: 1 };
const patel: InviteSpec = { key: 'patel', name: 'Patel family', seats: 4, group: 'Friends', table: 2, rsvp: ['Ravi Patel', 'Anita Patel', 'Dev Patel', 'Mira Patel'] };
const wong: InviteSpec = { key: 'wong', name: 'Wong family', seats: 4, group: 'Friends', table: 2 };
const brown: InviteSpec = { key: 'brown', name: 'Brown family', seats: 6, group: 'Work', table: 4 };
const kim: InviteSpec = { key: 'kim', name: 'Jae Kim', seats: 1, group: 'Work', table: 4, rsvp: ['Jae Kim'] };

export const FIXTURES = {
  task1: build([
    smith, lee, patel, wong, brown, kim,
    { key: 'ortiz', name: 'Ortiz family', seats: 4, group: 'Family', table: 3 },
    { key: 'nair', name: 'Nair family', seats: 2, group: 'Friends', table: 5, rsvp: ['Priya Nair', 'Arun Nair'] },
    { key: 'khan', name: 'Khan family', seats: 4, group: 'Family', table: null, rsvp: ['Aisha Khan', 'Omar Khan', 'Sara Khan', 'Yusuf Khan'] },
    { key: 'rahman', name: 'Ali Rahman', seats: 1, group: 'College', table: null, rsvp: ['Ali Rahman'] },
    { key: 'park', name: 'Dana Park', seats: 1, group: 'College', table: null },
  ]),
  task2: build([
    smith, lee, patel, wong, brown, kim,
    { key: 'ortiz', name: 'Ortiz family', seats: 4, group: 'Family', table: 3 },
    { key: 'chen', name: 'Chen couple', seats: 2, group: 'Family', table: 3, rsvp: ['Mei Chen', 'Wei Chen'] },
    { key: 'garcia', name: 'Garcia family', seats: 4, group: 'Family', table: 3 },
    { key: 'nair', name: 'Nair family', seats: 2, group: 'Friends', table: 5, rsvp: ['Priya Nair', 'Arun Nair'] },
    { key: 'park', name: 'Dana Park', seats: 1, group: 'College', table: 5 },
    { key: 'rahman', name: 'Ali Rahman', seats: 1, group: 'College', table: 6, rsvp: ['Ali Rahman'] },
    { key: 'fox', name: 'Tom Fox', seats: 1, group: 'College', table: 6 },
  ]),
  task3: build([
    smith, lee, patel, wong, brown, kim,
    { key: 'ortiz', name: 'Ortiz family', seats: 4, group: 'Family', table: 3 },
    { key: 'chen', name: 'Chen couple', seats: 2, group: 'Family', table: 3, rsvp: ['Mei Chen', 'Wei Chen'] },
    { key: 'nair', name: 'Nair family', seats: 2, group: 'Friends', table: 5, rsvp: ['Priya Nair', 'Arun Nair'] },
    { key: 'khan', name: 'Khan family', seats: 4, group: 'Family', table: 5, rsvp: ['Aisha Khan', 'Omar Khan', 'Sara Khan', 'Yusuf Khan'] },
    { key: 'garcia', name: 'Garcia family', seats: 4, group: 'Family', table: 6 },
    { key: 'rahman', name: 'Ali Rahman', seats: 1, group: 'College', table: null, rsvp: ['Ali Rahman'] },
    { key: 'park', name: 'Dana Park', seats: 1, group: 'College', table: null },
    { key: 'fox', name: 'Tom Fox', seats: 1, group: 'College', table: null },
  ]),
} satisfies Record<string, MockData>;

export type FixtureName = keyof typeof FIXTURES;

/** Default failure script per task: Task 3 fails the 2nd save. */
export const DEFAULT_SCRIPTS: Record<FixtureName, Record<number, UpdateOutcome>> = {
  task1: {},
  task2: {},
  task3: { 2: 'fail' },
};

export function isFixtureName(value: string | null | undefined): value is FixtureName {
  return value != null && value in FIXTURES;
}

/** Deep copy so each page load starts from the same state. */
export function freshFixture(name: FixtureName): MockData {
  return JSON.parse(JSON.stringify(FIXTURES[name])) as MockData;
}
