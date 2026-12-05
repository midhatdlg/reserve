/**
 * In-memory stand-in for the two Supabase tables the seating pages use.
 *
 * It implements only the query shapes the seating code calls:
 *   from(t).select(cols).eq(col, v).in(col, vs).order(col)   (await -> { data, error })
 *   from(t).update(values).eq(col, v) | .in(col, vs)         (await -> { error })
 *
 * Both the baseline SeatingChart (through its `client` prop) and the new
 * planner (through createSupabaseSeatingService) run on the same store, so
 * scripted failures hit both interfaces identically. The baseline simply
 * ignores them, which is finding F2.
 *
 * Script outcomes, keyed by the 1-based number of the update call:
 *   ok    stored, response arrives after the latency
 *   fail  not stored, response is an error
 *   hang  not stored, no response ever arrives
 *   lost  stored, but the response never arrives (the planner must re-read to find out)
 */
import type { InviteRow, RsvpRow, SupabaseLike } from './service';

export type UpdateOutcome = 'ok' | 'fail' | 'hang' | 'lost';

export interface MockStoreOptions {
  latencyMs?: number;
  script?: Record<number, UpdateOutcome>;
  /** Called on every update call, for the study event log. */
  onUpdate?: (info: { call: number; table: string; values: Record<string, unknown>; outcome: UpdateOutcome }) => void;
}

export interface MockData {
  weddingId: string;
  capacity: number;
  tableCount: number;
  invites: InviteRow[];
  rsvps: RsvpRow[];
}

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export interface MockStore {
  client: SupabaseLike;
  /** Number of update calls so far. */
  updateCount(): number;
  /** Copy of the stored rows, for tests and the study log. */
  snapshot(): { invites: InviteRow[]; rsvps: RsvpRow[] };
}

const never = new Promise<never>(() => {});

export function createMockStore(data: MockData, options: MockStoreOptions = {}): MockStore {
  const latency = options.latencyMs ?? 400;
  const script = options.script ?? {};
  const tables: Record<string, Row[]> = {
    invites: data.invites.map((r) => ({ ...r, wedding_id: data.weddingId })),
    rsvps: data.rsvps.map((r) => ({ ...r, wedding_id: data.weddingId })),
  };
  let updates = 0;

  const wait = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), latency));

  function rowsOf(table: string): Row[] {
    const rows = tables[table];
    if (!rows) throw new Error(`Mock store has no table "${table}"`);
    return rows;
  }

  function selectQuery(table: string, columns: string[]) {
    const filters: Filter[] = [];
    let orderBy: string | null = null;
    const run = () => {
      let rows = rowsOf(table).filter((r) => filters.every((f) => f(r)));
      if (orderBy) {
        const key = orderBy;
        rows = [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
      }
      const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])));
      return wait({ data, error: null });
    };
    const query = {
      eq(col: string, value: unknown) {
        filters.push((r) => r[col] === value);
        return query;
      },
      in(col: string, values: unknown[]) {
        filters.push((r) => values.includes(r[col]));
        return query;
      },
      order(col: string) {
        orderBy = col;
        return query;
      },
      then<A, B>(resolve: (v: { data: Row[]; error: null }) => A, reject?: (e: unknown) => B) {
        return run().then(resolve, reject);
      },
    };
    return query;
  }

  function updateQuery(table: string, values: Row) {
    let started: Promise<{ error: { message: string } | null }> | null = null;
    const execute = (filter: Filter) => {
      if (started) return started;
      updates += 1;
      const outcome: UpdateOutcome = script[updates] ?? 'ok';
      options.onUpdate?.({ call: updates, table, values, outcome });
      const write = () => {
        for (const row of rowsOf(table)) if (filter(row)) Object.assign(row, values);
      };
      if (outcome === 'ok') {
        write();
        started = wait({ error: null });
      } else if (outcome === 'fail') {
        started = wait({ error: { message: 'Simulated server error.' } });
      } else if (outcome === 'lost') {
        write();
        started = never;
      } else {
        started = never;
      }
      return started;
    };
    const thenable = (filter: Filter) => ({
      then<A, B>(resolve: (v: { error: { message: string } | null }) => A, reject?: (e: unknown) => B) {
        return execute(filter).then(resolve, reject);
      },
    });
    return {
      eq(col: string, value: unknown) {
        return thenable((r) => r[col] === value);
      },
      in(col: string, list: unknown[]) {
        return thenable((r) => list.includes(r[col]));
      },
    };
  }

  const client: SupabaseLike = {
    from(table: string) {
      return {
        select(cols: string) {
          return selectQuery(table, cols.split(',').map((c) => c.trim()));
        },
        update(values: Row) {
          return updateQuery(table, values);
        },
      };
    },
  };

  return {
    client,
    updateCount: () => updates,
    snapshot: () => ({
      invites: rowsOf('invites').map(({ wedding_id: _w, ...r }) => r as unknown as InviteRow),
      rsvps: rowsOf('rsvps').map(({ wedding_id: _w, ...r }) => r as unknown as RsvpRow),
    }),
  };
}
