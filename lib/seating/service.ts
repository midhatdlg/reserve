/**
 * Seating data access. The planner never talks to Supabase directly; it calls
 * a SeatingService. Two implementations:
 *   - createSupabaseSeatingService: the real database
 *   - createMockSeatingService: in-memory store for the study and for markers,
 *     with scripted failures (see mock-store.ts)
 *
 * What the app can verify about a save: a resolved assign() means the database
 * accepted the update; a rejected SaveError means it did not. A timeout means
 * we do not know, so the controller re-reads the rows (readTables) before it
 * tells the user anything.
 */
import type { SeatItem } from './planner';

export interface SeatingSnapshot {
  items: SeatItem[];
  tableCount: number;
  capacity: number;
}

export interface SeatRef {
  id: string;
  kind: SeatItem['kind'];
}

export interface AssignRequest {
  requestId: number;
  changes: { item: SeatRef; table: number | null }[];
}

export interface SeatingService {
  load(): Promise<SeatingSnapshot>;
  /** Resolves when stored; rejects with SaveError when the server refused. May hang. */
  assign(request: AssignRequest): Promise<void>;
  /** Current stored table for each item, read fresh from the server. */
  readTables(items: SeatRef[]): Promise<Record<string, number | null>>;
}

export class SaveError extends Error {
  /** True when some rows may have been written before the failure. */
  partial: boolean;
  constructor(message: string, partial = false) {
    super(message);
    this.name = 'SaveError';
    this.partial = partial;
  }
}

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No response after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// ── Row shapes shared by Supabase and the mock store ─────────────────────────

export interface InviteRow {
  id: string;
  guest_name: string;
  max_guests: number;
  table_number: number | null;
  group_name: string | null;
  status: string;
}

export interface RsvpRow {
  id: string;
  invite_id: string;
  person_name: string;
  attending: boolean;
  table_number: number | null;
}

/**
 * Same rule as the baseline SeatingChart: an invite with attending RSVPs is
 * seated person by person; an invite with none is one item of max_guests seats.
 */
export function itemsFromRows(invites: InviteRow[], rsvps: RsvpRow[]): SeatItem[] {
  const byInvite = new Map<string, RsvpRow[]>();
  for (const r of rsvps) {
    if (!r.attending) continue;
    const list = byInvite.get(r.invite_id) ?? [];
    list.push(r);
    byInvite.set(r.invite_id, list);
  }
  const items: SeatItem[] = [];
  for (const inv of invites) {
    const attending = byInvite.get(inv.id);
    if (attending && attending.length > 0) {
      for (const r of attending) {
        items.push({
          id: r.id,
          kind: 'person',
          inviteId: inv.id,
          name: r.person_name,
          partyName: inv.guest_name,
          seats: 1,
          tableNumber: r.table_number,
          groupName: inv.group_name,
        });
      }
    } else {
      items.push({
        id: inv.id,
        kind: 'invite',
        inviteId: inv.id,
        name: inv.guest_name,
        partyName: inv.guest_name,
        seats: inv.max_guests,
        tableNumber: inv.table_number,
        groupName: inv.group_name,
      });
    }
  }
  return items;
}

export function tableCountFor(items: SeatItem[], minimum = 1): number {
  return Math.max(minimum, ...items.map((i) => i.tableNumber ?? 0));
}

// ── Supabase implementation ──────────────────────────────────────────────────

/** The small slice of the Supabase client this service uses. */
export interface SupabaseLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
}

export function createSupabaseSeatingService(
  supabase: SupabaseLike,
  weddingId: string,
  options: { capacity?: number; tableCount?: number } = {},
): SeatingService {
  return {
    async load() {
      const [invitesRes, rsvpsRes] = await Promise.all([
        supabase
          .from('invites')
          .select('id, guest_name, max_guests, table_number, group_name, status')
          .eq('wedding_id', weddingId)
          .order('guest_name'),
        supabase
          .from('rsvps')
          .select('id, invite_id, person_name, attending, table_number')
          .eq('wedding_id', weddingId),
      ]);
      if (invitesRes.error) throw new Error(invitesRes.error.message);
      if (rsvpsRes.error) throw new Error(rsvpsRes.error.message);
      const items = itemsFromRows(invitesRes.data ?? [], rsvpsRes.data ?? []);
      // Seats per table and table count are not stored in the schema yet (finding F6),
      // so they come from options, falling back to 8 seats and the highest used table.
      return { items, tableCount: tableCountFor(items, options.tableCount ?? 1), capacity: options.capacity ?? 8 };
    },

    async assign(request) {
      // One UPDATE per (row type, destination table): a party moving to one table is a single statement.
      const groups = new Map<string, { table: 'rsvps' | 'invites'; dest: number | null; ids: string[] }>();
      for (const change of request.changes) {
        const table = change.item.kind === 'person' ? 'rsvps' : 'invites';
        const key = `${table}:${change.table}`;
        const group = groups.get(key) ?? { table, dest: change.table, ids: [] };
        group.ids.push(change.item.id);
        groups.set(key, group);
      }
      let written = 0;
      for (const group of groups.values()) {
        const { error } = await supabase
          .from(group.table)
          .update({ table_number: group.dest })
          .in('id', group.ids);
        if (error) throw new SaveError(error.message ?? 'The server refused the update.', written > 0);
        written++;
      }
    },

    async readTables(items) {
      const persons = items.filter((i) => i.kind === 'person').map((i) => i.id);
      const invites = items.filter((i) => i.kind === 'invite').map((i) => i.id);
      const result: Record<string, number | null> = {};
      if (persons.length > 0) {
        const { data, error } = await supabase.from('rsvps').select('id, table_number').in('id', persons);
        if (error) throw new Error(error.message);
        for (const row of data ?? []) result[row.id] = row.table_number;
      }
      if (invites.length > 0) {
        const { data, error } = await supabase.from('invites').select('id, table_number').in('id', invites);
        if (error) throw new Error(error.message);
        for (const row of data ?? []) result[row.id] = row.table_number;
      }
      return result;
    },
  };
}
