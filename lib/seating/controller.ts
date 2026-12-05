/**
 * Connects the pure planner state to a SeatingService.
 *
 * Framework-free (a tiny store with subscribe/getState) so it can be tested
 * without React; components use it through useSeatingPlanner().
 *
 * Save flow for every move, retry and undo:
 *   1. The reducer validates and applies the move optimistically (status: saving).
 *   2. assign() is sent with a timeout. The network call never blocks the UI thread.
 *   3. Resolved                 -> saved
 *      SaveError (whole write)  -> failed, guests go back to where they were
 *      Timeout or partial write -> unconfirmed, then readTables() decides saved or failed
 *   4. Each response carries its requestId; the reducer ignores responses for
 *      moves that are no longer pending, so a late answer never overwrites newer state.
 */
import {
  initialPlannerState,
  planMove,
  planRetry,
  planUndo,
  plannerReducer,
  type PlannerAction,
  type PlannerState,
  type Selection,
} from './planner';
import { SaveError, withTimeout, type SeatRef, type SeatingService } from './service';

export interface PlannerController {
  getState(): PlannerState;
  subscribe(listener: () => void): () => void;
  dispatch(action: PlannerAction): void;
  load(): Promise<void>;
  select(selection: Selection): void;
  moveTo(table: number | null): Promise<void>;
  retry(requestId: number): Promise<void>;
  undo(requestId: number): Promise<void>;
  recheck(requestId: number): Promise<void>;
}

export interface ControllerOptions {
  /** How long to wait for a save or a re-read before treating it as lost. */
  timeoutMs?: number;
  /** Called after every action, for the study event log. */
  onAction?: (action: PlannerAction, state: PlannerState) => void;
}

export function createPlannerController(service: SeatingService, options: ControllerOptions = {}): PlannerController {
  const timeoutMs = options.timeoutMs ?? 5000;
  let state = initialPlannerState;
  let nextRequestId = 1;
  const listeners = new Set<() => void>();

  function dispatch(action: PlannerAction) {
    state = plannerReducer(state, action);
    options.onAction?.(action, state);
    listeners.forEach((l) => l());
  }

  function refsFor(requestId: number): SeatRef[] {
    const move = state.moves.find((m) => m.requestId === requestId);
    if (!move) return [];
    return move.itemIds.map((id) => ({ id, kind: state.items.find((i) => i.id === id)?.kind ?? 'invite' }));
  }

  async function verify(requestId: number) {
    try {
      const stored = await withTimeout(service.readTables(refsFor(requestId)), timeoutMs);
      dispatch({ type: 'MOVE_VERIFIED', requestId, stored });
    } catch {
      dispatch({ type: 'MOVE_CHECK_FAILED', requestId });
    }
  }

  async function send(requestId: number) {
    const move = state.moves.find((m) => m.requestId === requestId);
    if (!move || move.status !== 'saving') return;
    const kinds = new Map(state.items.map((i) => [i.id, i.kind]));
    const changes = move.itemIds.map((id) => ({
      item: { id, kind: kinds.get(id) ?? 'invite' },
      table: move.to[id],
    }));
    try {
      await withTimeout(service.assign({ requestId, changes }), timeoutMs);
      dispatch({ type: 'MOVE_SUCCEEDED', requestId });
    } catch (error) {
      if (error instanceof SaveError && !error.partial) {
        dispatch({ type: 'MOVE_FAILED', requestId, message: error.message });
        return;
      }
      // Timed out, or some rows may have been written: we don't know, so check.
      dispatch({ type: 'MOVE_UNCONFIRMED', requestId });
      await verify(requestId);
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch,

    async load() {
      dispatch({ type: 'LOAD_STARTED' });
      try {
        const snapshot = await withTimeout(service.load(), timeoutMs * 2);
        dispatch({ type: 'LOADED', ...snapshot });
      } catch (error) {
        dispatch({ type: 'LOAD_FAILED', message: error instanceof Error ? error.message : 'Could not load the guest list.' });
      }
    },

    select(selection) {
      dispatch({ type: 'SELECT', selection });
    },

    async moveTo(table) {
      const requestId = nextRequestId++;
      const plan = planMove(state, state.selection, table);
      dispatch({ type: 'REQUEST_MOVE', requestId, to: table });
      if (plan.ok) await send(requestId);
    },

    async retry(of) {
      const requestId = nextRequestId++;
      const plan = planRetry(state, of);
      dispatch({ type: 'RETRY', requestId, of });
      if (plan.ok) await send(requestId);
    },

    async undo(of) {
      const requestId = nextRequestId++;
      const plan = planUndo(state, of);
      dispatch({ type: 'UNDO', requestId, of });
      if (plan.ok) await send(requestId);
    },

    async recheck(requestId) {
      const move = state.moves.find((m) => m.requestId === requestId);
      if (move?.status === 'unconfirmed') await verify(requestId);
    },
  };
}
