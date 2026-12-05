/**
 * Seating planner state: pure rules, no React, no network.
 *
 * The view sends actions; a controller (use-seating-planner.ts) talks to the
 * service and reports results back as actions. Every rule the study depends on
 * lives here so it can be unit tested:
 *   - capacity is enforced before a move is accepted (F3)
 *   - every move has a visible save status: saving, saved, failed, unconfirmed (F2, F7)
 *   - only one move per guest can be in flight, so repeated activation is ignored (F8)
 *   - a response for an older request never overwrites a newer move (F8)
 *   - tables that still hold guests cannot be removed (F4)
 *   - Finalize is only possible when review finds no problems
 */

export type SeatKind = 'person' | 'invite';

export interface SeatItem {
  id: string;
  /** 'person' = one RSVP'd guest, 'invite' = a whole invite that has not RSVP'd yet. */
  kind: SeatKind;
  inviteId: string;
  /** Guest name for a person, invite name for an invite. */
  name: string;
  /** Name of the invite this item belongs to, used to label parties. */
  partyName: string;
  seats: number;
  tableNumber: number | null;
  groupName: string | null;
}

export type MoveStatus = 'saving' | 'saved' | 'failed' | 'unconfirmed';

export interface Move {
  requestId: number;
  kind: 'move' | 'retry' | 'undo';
  itemIds: string[];
  label: string;
  from: Record<string, number | null>;
  to: Record<string, number | null>;
  status: MoveStatus;
  message?: string;
  /** A failed move stops counting as unsaved once it is retried, undone or dismissed. */
  resolved: boolean;
}

export type Selection =
  | { type: 'party'; inviteId: string; fromTable: number | null }
  | { type: 'item'; id: string }
  | null;

export type Phase = 'loading' | 'load-error' | 'ready' | 'reviewing' | 'finalized';

export interface Notice {
  tone: 'info' | 'error' | 'success';
  text: string;
}

export interface PlannerState {
  phase: Phase;
  loadError?: string;
  items: SeatItem[];
  tableCount: number;
  capacity: number;
  selection: Selection;
  /** Newest first. */
  moves: Move[];
  /** itemId -> requestId of the newest move that changed it. */
  latestRequestFor: Record<string, number>;
  notice: Notice | null;
}

export type PlannerAction =
  | { type: 'LOAD_STARTED' }
  | { type: 'LOAD_FAILED'; message: string }
  | { type: 'LOADED'; items: SeatItem[]; tableCount: number; capacity: number }
  | { type: 'SELECT'; selection: Selection }
  | { type: 'CLEAR_SELECTION' }
  | { type: 'REQUEST_MOVE'; requestId: number; to: number | null }
  | { type: 'RETRY'; requestId: number; of: number }
  | { type: 'UNDO'; requestId: number; of: number }
  | { type: 'DISMISS_MOVE'; of: number }
  | { type: 'MOVE_SUCCEEDED'; requestId: number }
  | { type: 'MOVE_FAILED'; requestId: number; message: string }
  | { type: 'MOVE_UNCONFIRMED'; requestId: number }
  | { type: 'MOVE_VERIFIED'; requestId: number; stored: Record<string, number | null> }
  | { type: 'MOVE_CHECK_FAILED'; requestId: number }
  | { type: 'SET_TABLE_COUNT'; count: number }
  | { type: 'SET_CAPACITY'; capacity: number }
  | { type: 'START_REVIEW' }
  | { type: 'CLOSE_REVIEW' }
  | { type: 'FINALIZE' }
  | { type: 'DISMISS_NOTICE' };

export const initialPlannerState: PlannerState = {
  phase: 'loading',
  items: [],
  tableCount: 0,
  capacity: 8,
  selection: null,
  moves: [],
  latestRequestFor: {},
  notice: null,
};

// ── Selectors ────────────────────────────────────────────────────────────────

export function tableName(n: number | null): string {
  return n == null ? 'Unseated' : `Table ${n}`;
}

export function seatsAt(state: PlannerState, table: number, excludeIds: string[] = []): number {
  const skip = new Set(excludeIds);
  return state.items
    .filter((i) => i.tableNumber === table && !skip.has(i.id))
    .reduce((sum, i) => sum + i.seats, 0);
}

export function selectedItems(state: PlannerState, selection: Selection = state.selection): SeatItem[] {
  if (!selection) return [];
  if (selection.type === 'item') {
    const item = state.items.find((i) => i.id === selection.id);
    return item ? [item] : [];
  }
  return state.items.filter(
    (i) => i.inviteId === selection.inviteId && i.tableNumber === selection.fromTable,
  );
}

export function labelFor(items: SeatItem[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) {
    const only = items[0];
    return only.seats > 1 ? `${only.name} (${only.seats})` : only.name;
  }
  const seats = items.reduce((sum, i) => sum + i.seats, 0);
  return `${items[0].partyName} (${seats})`;
}

export interface PartyRow {
  inviteId: string;
  fromTable: number | null;
  label: string;
  seats: number;
  itemIds: string[];
}

/** Parties grouped by invite and current table, sorted by name. */
export function partiesAt(state: PlannerState, table: number | null): PartyRow[] {
  const rows = new Map<string, SeatItem[]>();
  for (const item of state.items) {
    if (item.tableNumber !== table) continue;
    const list = rows.get(item.inviteId) ?? [];
    list.push(item);
    rows.set(item.inviteId, list);
  }
  return [...rows.entries()]
    .map(([inviteId, items]) => ({
      inviteId,
      fromTable: table,
      label: labelFor(items),
      seats: items.reduce((sum, i) => sum + i.seats, 0),
      itemIds: items.map((i) => i.id),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface TableOption {
  table: number;
  seatsUsed: number;
  seatsLeft: number;
  available: boolean;
  /** Plain-text reason when not available, shown next to the option (not colour alone). */
  reason?: string;
}

export function tableOptions(state: PlannerState): TableOption[] {
  const moving = selectedItems(state);
  const movingIds = moving.map((i) => i.id);
  const need = moving.reduce((sum, i) => sum + i.seats, 0);
  const current = moving.length > 0 && moving.every((i) => i.tableNumber === moving[0].tableNumber)
    ? moving[0].tableNumber
    : undefined;

  const options: TableOption[] = [];
  for (let t = 1; t <= state.tableCount; t++) {
    const used = seatsAt(state, t, movingIds);
    const left = state.capacity - used;
    let reason: string | undefined;
    if (current === t) reason = 'Already here';
    else if (left <= 0) reason = `Full (${state.capacity} of ${state.capacity})`;
    else if (need > left) reason = `Only ${left} seat${left === 1 ? '' : 's'} left`;
    options.push({ table: t, seatsUsed: used, seatsLeft: Math.max(0, left), available: !reason, reason });
  }
  // Tables with room first, most room first; unavailable ones stay listed with their reason.
  return options.sort((a, b) => Number(b.available) - Number(a.available) || b.seatsLeft - a.seatsLeft || a.table - b.table);
}

export function isPending(move: Move): boolean {
  return move.status === 'saving' || move.status === 'unconfirmed';
}

export function isUnsaved(move: Move): boolean {
  return isPending(move) || (move.status === 'failed' && !move.resolved);
}

export interface Summary {
  unseatedGuests: number;
  overCapacityTables: number[];
  unsavedMoves: number;
}

export function summary(state: PlannerState): Summary {
  const unseatedGuests = state.items.filter((i) => i.tableNumber == null).reduce((s, i) => s + i.seats, 0);
  const overCapacityTables: number[] = [];
  for (let t = 1; t <= state.tableCount; t++) {
    if (seatsAt(state, t) > state.capacity) overCapacityTables.push(t);
  }
  const unsavedMoves = state.moves.filter(isUnsaved).length;
  return { unseatedGuests, overCapacityTables, unsavedMoves };
}

export function reviewIssues(state: PlannerState): string[] {
  const s = summary(state);
  const issues: string[] = [];
  if (s.unsavedMoves > 0) {
    issues.push(`${s.unsavedMoves} move${s.unsavedMoves === 1 ? ' is' : 's are'} not saved yet. Retry or undo ${s.unsavedMoves === 1 ? 'it' : 'them'} first.`);
  }
  for (const t of s.overCapacityTables) {
    issues.push(`Table ${t} has ${seatsAt(state, t)} guests for ${state.capacity} seats.`);
  }
  if (s.unseatedGuests > 0) {
    issues.push(`${s.unseatedGuests} guest${s.unseatedGuests === 1 ? ' is' : 's are'} not seated.`);
  }
  return issues;
}

// ── Move validation (shared by the reducer and the controller) ──────────────

export type MovePlan =
  | { ok: true; itemIds: string[]; label: string; from: Record<string, number | null>; to: Record<string, number | null> }
  | { ok: false; reason: string; ignored?: boolean };

function pendingFor(state: PlannerState, itemIds: string[]): boolean {
  const ids = new Set(itemIds);
  return state.moves.some((m) => isPending(m) && m.itemIds.some((id) => ids.has(id)));
}

/**
 * Check a move of `items` to the per-item targets in `to`.
 * Capacity is checked per destination table, counting everything that
 * stays there plus everything arriving.
 */
export function planTargets(state: PlannerState, items: SeatItem[], to: Record<string, number | null>): MovePlan {
  if (items.length === 0) return { ok: false, reason: 'Choose a guest first.' };
  const itemIds = items.map((i) => i.id);
  const label = labelFor(items);

  if (pendingFor(state, itemIds)) {
    return { ok: false, ignored: true, reason: `${label} is still saving. Wait for it to finish.` };
  }
  if (items.every((i) => i.tableNumber === to[i.id])) {
    return { ok: false, ignored: true, reason: `${label} is already at ${tableName(to[itemIds[0]])}.` };
  }

  const arriving = new Map<number, number>();
  for (const item of items) {
    const target = to[item.id];
    if (target == null) continue;
    if (target < 1 || target > state.tableCount) {
      return { ok: false, reason: `${tableName(target)} does not exist.` };
    }
    arriving.set(target, (arriving.get(target) ?? 0) + item.seats);
  }
  for (const [table, seats] of arriving) {
    const left = state.capacity - seatsAt(state, table, itemIds);
    if (seats > left) {
      return {
        ok: false,
        reason: left <= 0
          ? `${tableName(table)} is full (${state.capacity} of ${state.capacity}). Choose another table.`
          : `${tableName(table)} has ${left} seat${left === 1 ? '' : 's'} left; ${label} needs ${seats}. Choose another table.`,
      };
    }
  }

  const from: Record<string, number | null> = {};
  for (const item of items) from[item.id] = item.tableNumber;
  return { ok: true, itemIds, label, from, to };
}

export function planMove(state: PlannerState, selection: Selection, table: number | null): MovePlan {
  const items = selectedItems(state, selection);
  const to: Record<string, number | null> = {};
  for (const item of items) to[item.id] = table;
  return planTargets(state, items, to);
}

export function planRetry(state: PlannerState, of: number): MovePlan {
  const move = state.moves.find((m) => m.requestId === of);
  if (!move || move.status !== 'failed' || move.resolved) return { ok: false, ignored: true, reason: 'Nothing to retry.' };
  const items = state.items.filter((i) => move.itemIds.includes(i.id));
  return planTargets(state, items, move.to);
}

export function planUndo(state: PlannerState, of: number): MovePlan {
  const move = state.moves.find((m) => m.requestId === of);
  if (!move || move.status !== 'saved') return { ok: false, ignored: true, reason: 'Only saved moves can be undone.' };
  const items = state.items.filter((i) => move.itemIds.includes(i.id));
  // Undo only if nothing has moved these guests since.
  if (items.some((i) => state.latestRequestFor[i.id] !== move.requestId)) {
    return { ok: false, reason: `${move.label} has moved again since. Undo the newer move instead.` };
  }
  return planTargets(state, items, move.from);
}

// ── Reducer ──────────────────────────────────────────────────────────────────

function applyPositions(items: SeatItem[], positions: Record<string, number | null>, onlyIds?: Set<string>): SeatItem[] {
  return items.map((i) =>
    i.id in positions && (!onlyIds || onlyIds.has(i.id)) ? { ...i, tableNumber: positions[i.id] } : i,
  );
}

function startMove(state: PlannerState, plan: MovePlan, requestId: number, kind: Move['kind']): PlannerState {
  if (!plan.ok) {
    return { ...state, notice: { tone: plan.ignored ? 'info' : 'error', text: plan.reason } };
  }
  if (state.moves.some((m) => m.requestId === requestId)) return state; // duplicate dispatch
  const latest = { ...state.latestRequestFor };
  for (const id of plan.itemIds) latest[id] = requestId;
  const move: Move = {
    requestId,
    kind,
    itemIds: plan.itemIds,
    label: plan.label,
    from: plan.from,
    to: plan.to,
    status: 'saving',
    resolved: false,
  };
  const dest = plan.to[plan.itemIds[0]];
  return {
    ...state,
    items: applyPositions(state.items, plan.to),
    moves: [move, ...state.moves],
    latestRequestFor: latest,
    selection: null,
    notice: { tone: 'info', text: `Saving ${plan.label} to ${tableName(dest)}…` },
  };
}

function updateMove(state: PlannerState, requestId: number, patch: Partial<Move>): PlannerState {
  return { ...state, moves: state.moves.map((m) => (m.requestId === requestId ? { ...m, ...patch } : m)) };
}

/** Ids in this move that no newer move has touched since. */
function stillLatest(state: PlannerState, move: Move): Set<string> {
  return new Set(move.itemIds.filter((id) => state.latestRequestFor[id] === move.requestId));
}

export function plannerReducer(state: PlannerState, action: PlannerAction): PlannerState {
  switch (action.type) {
    case 'LOAD_STARTED':
      return { ...initialPlannerState, phase: 'loading' };

    case 'LOAD_FAILED':
      return { ...state, phase: 'load-error', loadError: action.message };

    case 'LOADED':
      return {
        ...initialPlannerState,
        phase: 'ready',
        items: action.items,
        tableCount: Math.max(1, action.tableCount),
        capacity: Math.max(1, action.capacity),
      };

    case 'SELECT':
      if (state.phase !== 'ready') return state;
      return { ...state, selection: action.selection, notice: null };

    case 'CLEAR_SELECTION':
      return { ...state, selection: null };

    case 'REQUEST_MOVE':
      if (state.phase !== 'ready') return state;
      return startMove(state, planMove(state, state.selection, action.to), action.requestId, 'move');

    case 'RETRY': {
      const plan = planRetry(state, action.of);
      const next = startMove(state, plan, action.requestId, 'retry');
      return plan.ok ? updateMove(next, action.of, { resolved: true }) : next;
    }

    case 'UNDO':
      return startMove(state, planUndo(state, action.of), action.requestId, 'undo');

    case 'DISMISS_MOVE': {
      const move = state.moves.find((m) => m.requestId === action.of);
      if (!move || move.status !== 'failed') return state;
      return updateMove(state, action.of, { resolved: true });
    }

    case 'MOVE_SUCCEEDED': {
      const move = state.moves.find((m) => m.requestId === action.requestId);
      if (!move || !isPending(move)) return state; // late or duplicate response
      const next = updateMove(state, action.requestId, { status: 'saved', message: undefined });
      return { ...next, notice: { tone: 'success', text: `Saved: ${move.label} at ${tableName(move.to[move.itemIds[0]])}.` } };
    }

    case 'MOVE_FAILED': {
      const move = state.moves.find((m) => m.requestId === action.requestId);
      if (!move || !isPending(move)) return state;
      const revert = stillLatest(state, move);
      const next = updateMove(state, action.requestId, { status: 'failed', message: action.message });
      return {
        ...next,
        items: applyPositions(next.items, move.from, revert),
        notice: {
          tone: 'error',
          text: `Not saved: ${move.label} was not moved to ${tableName(move.to[move.itemIds[0]])}. ${action.message} Use Retry or Undo.`,
        },
      };
    }

    case 'MOVE_UNCONFIRMED': {
      const move = state.moves.find((m) => m.requestId === action.requestId);
      if (!move || move.status !== 'saving') return state;
      const next = updateMove(state, action.requestId, {
        status: 'unconfirmed',
        message: 'No response from the server. Checking whether it was stored…',
      });
      return { ...next, notice: { tone: 'info', text: `Not confirmed yet: checking whether ${move.label} was stored.` } };
    }

    case 'MOVE_VERIFIED': {
      const move = state.moves.find((m) => m.requestId === action.requestId);
      if (!move || !isPending(move)) return state;
      const stored = move.itemIds.every((id) => action.stored[id] === move.to[id]);
      if (stored) {
        const next = updateMove(state, action.requestId, { status: 'saved', message: undefined });
        return { ...next, notice: { tone: 'success', text: `Confirmed: ${move.label} is stored at ${tableName(move.to[move.itemIds[0]])}.` } };
      }
      // Show what the server actually holds, for guests no newer move has touched.
      const keep = stillLatest(state, move);
      const next = updateMove(state, action.requestId, {
        status: 'failed',
        message: 'The server did not store this move.',
      });
      return {
        ...next,
        items: applyPositions(next.items, action.stored, keep),
        notice: { tone: 'error', text: `Not saved: ${move.label} was not stored. Use Retry or Undo.` },
      };
    }

    case 'MOVE_CHECK_FAILED': {
      const move = state.moves.find((m) => m.requestId === action.requestId);
      if (!move || move.status !== 'unconfirmed') return state;
      return updateMove(state, action.requestId, {
        message: "Couldn't reach the server to check. Use Check again before changing these guests.",
      });
    }

    case 'SET_TABLE_COUNT': {
      const count = Math.max(1, Math.floor(action.count));
      const stranded = state.items.filter((i) => i.tableNumber != null && i.tableNumber > count);
      if (stranded.length > 0) {
        const tables = [...new Set(stranded.map((i) => i.tableNumber as number))].sort((a, b) => a - b);
        return {
          ...state,
          notice: {
            tone: 'error',
            text: `${tables.map((t) => tableName(t)).join(', ')} still ${tables.length === 1 ? 'has' : 'have'} guests. Move them before removing ${tables.length === 1 ? 'the table' : 'those tables'}.`,
          },
        };
      }
      return { ...state, tableCount: count, notice: null };
    }

    case 'SET_CAPACITY': {
      const capacity = Math.max(1, Math.floor(action.capacity));
      for (let t = 1; t <= state.tableCount; t++) {
        const used = seatsAt(state, t);
        if (used > capacity) {
          return { ...state, notice: { tone: 'error', text: `Table ${t} already has ${used} guests, so seats per table can't go below ${used}.` } };
        }
      }
      return { ...state, capacity, notice: null };
    }

    case 'START_REVIEW':
      if (state.phase !== 'ready') return state;
      return { ...state, phase: 'reviewing', selection: null, notice: null };

    case 'CLOSE_REVIEW':
      return state.phase === 'reviewing' ? { ...state, phase: 'ready' } : state;

    case 'FINALIZE': {
      if (state.phase !== 'reviewing') return state;
      const issues = reviewIssues(state);
      if (issues.length > 0) {
        return { ...state, notice: { tone: 'error', text: `Can't finalize yet. ${issues.join(' ')}` } };
      }
      return { ...state, phase: 'finalized', notice: { tone: 'success', text: 'Seating finalized.' } };
    }

    case 'DISMISS_NOTICE':
      return { ...state, notice: null };

    default:
      return state;
  }
}
