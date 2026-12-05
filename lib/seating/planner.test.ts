import { describe, it, expect } from 'vitest';
import {
  initialPlannerState,
  plannerReducer,
  reviewIssues,
  selectedItems,
  summary,
  tableOptions,
  type PlannerAction,
  type PlannerState,
  type SeatItem,
} from './planner';

function item(partial: Partial<SeatItem> & { id: string }): SeatItem {
  return {
    kind: 'invite',
    inviteId: partial.id,
    name: partial.id,
    partyName: partial.id,
    seats: 1,
    tableNumber: null,
    groupName: null,
    ...partial,
  };
}

function loaded(items: SeatItem[], tableCount = 3, capacity = 4): PlannerState {
  return plannerReducer(initialPlannerState, { type: 'LOADED', items, tableCount, capacity });
}

function run(state: PlannerState, ...actions: PlannerAction[]): PlannerState {
  return actions.reduce(plannerReducer, state);
}

const khan = ['k1', 'k2', 'k3'].map((id) =>
  item({ id, kind: 'person', inviteId: 'khan', name: id, partyName: 'Khan family' }),
);

describe('capacity (F3)', () => {
  it('refuses a move into a full table with a text reason and changes nothing', () => {
    const s0 = loaded([item({ id: 'a', seats: 4, tableNumber: 1 }), item({ id: 'b' })]);
    const s1 = run(s0, { type: 'SELECT', selection: { type: 'item', id: 'b' } }, { type: 'REQUEST_MOVE', requestId: 1, to: 1 });
    expect(s1.moves).toHaveLength(0);
    expect(s1.items.find((i) => i.id === 'b')?.tableNumber).toBeNull();
    expect(s1.notice?.tone).toBe('error');
    expect(s1.notice?.text).toContain('Table 1 is full');
  });

  it('refuses a party bigger than the seats left and says how many are left', () => {
    const s0 = loaded([item({ id: 'a', seats: 2, tableNumber: 2 }), ...khan]);
    const s1 = run(
      s0,
      { type: 'SELECT', selection: { type: 'party', inviteId: 'khan', fromTable: null } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
    );
    expect(s1.moves).toHaveLength(0);
    expect(s1.notice?.text).toContain('Table 2 has 2 seats left; Khan family (3) needs 3');
  });

  it('lists full tables as unavailable with a reason, tables with room first', () => {
    const s0 = loaded([item({ id: 'a', seats: 4, tableNumber: 1 }), item({ id: 'b', seats: 3, tableNumber: 2 }), item({ id: 'c', seats: 2 })]);
    const s1 = run(s0, { type: 'SELECT', selection: { type: 'item', id: 'c' } });
    const options = tableOptions(s1);
    expect(options.map((o) => o.table)).toEqual([3, 2, 1]);
    expect(options[0]).toMatchObject({ table: 3, available: true, seatsLeft: 4 });
    expect(options.find((o) => o.table === 1)).toMatchObject({ available: false, reason: 'Full (4 of 4)' });
    expect(options.find((o) => o.table === 2)).toMatchObject({ available: false, reason: 'Only 1 seat left' });
  });
});

describe('moves and save states (F2)', () => {
  it('seats a whole RSVP party in one move', () => {
    const s0 = loaded(khan);
    const s1 = run(
      s0,
      { type: 'SELECT', selection: { type: 'party', inviteId: 'khan', fromTable: null } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 3 },
    );
    expect(s1.moves).toHaveLength(1);
    expect(s1.moves[0]).toMatchObject({ status: 'saving', label: 'Khan family (3)', itemIds: ['k1', 'k2', 'k3'] });
    expect(s1.items.every((i) => i.tableNumber === 3)).toBe(true);
    expect(s1.selection).toBeNull();
  });

  it('marks a move saved when the server confirms it', () => {
    const s = run(
      loaded([item({ id: 'a' })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_SUCCEEDED', requestId: 1 },
    );
    expect(s.moves[0].status).toBe('saved');
    expect(summary(s).unsavedMoves).toBe(0);
  });

  it('puts guests back and keeps the failure visible when a save fails', () => {
    const s = run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_FAILED', requestId: 1, message: 'Server error.' },
    );
    expect(s.items[0].tableNumber).toBe(1);
    expect(s.moves[0]).toMatchObject({ status: 'failed', message: 'Server error.', resolved: false });
    expect(summary(s).unsavedMoves).toBe(1);
    expect(s.notice?.text).toContain('Not saved');
  });

  it('ignores repeated activation while a move is still saving', () => {
    const s = run(
      loaded([item({ id: 'a' })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 2, to: 3 },
    );
    expect(s.moves).toHaveLength(1);
    expect(s.items[0].tableNumber).toBe(2);
    expect(s.notice?.text).toContain('still saving');
  });

  it('ignores a late response for a move that is no longer pending', () => {
    const s = run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_FAILED', requestId: 1, message: 'Server error.' },
      { type: 'MOVE_SUCCEEDED', requestId: 1 },
    );
    expect(s.moves[0].status).toBe('failed');
    expect(s.items[0].tableNumber).toBe(1);
  });

  it('never lets an older failure undo a newer move of the same guest', () => {
    const s0 = run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_UNCONFIRMED', requestId: 1 },
    );
    // Simulate a newer move having touched the guest since request 1.
    const s1: PlannerState = { ...s0, latestRequestFor: { a: 7 }, items: [{ ...s0.items[0], tableNumber: 3 }] };
    const s2 = plannerReducer(s1, { type: 'MOVE_VERIFIED', requestId: 1, stored: { a: 1 } });
    expect(s2.moves[0].status).toBe('failed');
    expect(s2.items[0].tableNumber).toBe(3);
  });
});

describe('uncertain outcome', () => {
  const pending = () =>
    run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_UNCONFIRMED', requestId: 1 },
    );

  it('shows Not confirmed instead of claiming a save', () => {
    const s = pending();
    expect(s.moves[0].status).toBe('unconfirmed');
    expect(summary(s).unsavedMoves).toBe(1);
  });

  it('becomes saved when the re-read shows the move was stored', () => {
    const s = plannerReducer(pending(), { type: 'MOVE_VERIFIED', requestId: 1, stored: { a: 2 } });
    expect(s.moves[0].status).toBe('saved');
    expect(s.items[0].tableNumber).toBe(2);
  });

  it('becomes failed and shows the stored table when the re-read shows it was not stored', () => {
    const s = plannerReducer(pending(), { type: 'MOVE_VERIFIED', requestId: 1, stored: { a: 1 } });
    expect(s.moves[0].status).toBe('failed');
    expect(s.items[0].tableNumber).toBe(1);
  });

  it('stays unconfirmed and asks to check again when the re-read fails', () => {
    const s = plannerReducer(pending(), { type: 'MOVE_CHECK_FAILED', requestId: 1 });
    expect(s.moves[0].status).toBe('unconfirmed');
    expect(s.moves[0].message).toContain('Check again');
  });
});

describe('retry and undo', () => {
  const failed = () =>
    run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_FAILED', requestId: 1, message: 'Server error.' },
    );

  it('retry sends the same move again and resolves the failed one', () => {
    const s = plannerReducer(failed(), { type: 'RETRY', requestId: 2, of: 1 });
    expect(s.moves[0]).toMatchObject({ requestId: 2, kind: 'retry', status: 'saving' });
    expect(s.moves[1]).toMatchObject({ requestId: 1, resolved: true });
    expect(s.items[0].tableNumber).toBe(2);
  });

  it('dismissing a failed move stops it counting as unsaved', () => {
    const s = plannerReducer(failed(), { type: 'DISMISS_MOVE', of: 1 });
    expect(summary(s).unsavedMoves).toBe(0);
  });

  it('undo moves a saved guest back where they were', () => {
    const s = run(
      loaded([item({ id: 'a', tableNumber: 1 })]),
      { type: 'SELECT', selection: { type: 'item', id: 'a' } },
      { type: 'REQUEST_MOVE', requestId: 1, to: 2 },
      { type: 'MOVE_SUCCEEDED', requestId: 1 },
      { type: 'UNDO', requestId: 2, of: 1 },
    );
    expect(s.moves[0]).toMatchObject({ kind: 'undo', status: 'saving' });
    expect(s.items[0].tableNumber).toBe(1);
  });
});

describe('tables and settings (F4)', () => {
  it('refuses to remove a table that still has guests', () => {
    const s = run(loaded([item({ id: 'a', tableNumber: 3 })]), { type: 'SET_TABLE_COUNT', count: 2 });
    expect(s.tableCount).toBe(3);
    expect(s.notice?.text).toContain('Table 3 still has guests');
  });

  it('removes an empty table', () => {
    const s = run(loaded([item({ id: 'a', tableNumber: 1 })]), { type: 'SET_TABLE_COUNT', count: 2 });
    expect(s.tableCount).toBe(2);
  });

  it('refuses seats per table below what a table already holds', () => {
    const s = run(loaded([item({ id: 'a', seats: 3, tableNumber: 1 })]), { type: 'SET_CAPACITY', capacity: 2 });
    expect(s.capacity).toBe(4);
    expect(s.notice?.tone).toBe('error');
  });
});

describe('review and finalize', () => {
  it('lists unseated guests, over-full tables and unsaved moves', () => {
    const s0 = loaded([item({ id: 'a', seats: 5, tableNumber: 1 }), item({ id: 'b' })]);
    const issues = reviewIssues(s0);
    expect(issues).toEqual(['Table 1 has 5 guests for 4 seats.', '1 guest is not seated.']);
  });

  it('blocks Finalize while problems remain', () => {
    const s = run(loaded([item({ id: 'a' })]), { type: 'START_REVIEW' }, { type: 'FINALIZE' });
    expect(s.phase).toBe('reviewing');
    expect(s.notice?.text).toContain("Can't finalize");
  });

  it('finalizes when everything is seated and saved', () => {
    const s = run(loaded([item({ id: 'a', tableNumber: 1 })]), { type: 'START_REVIEW' }, { type: 'FINALIZE' });
    expect(s.phase).toBe('finalized');
  });

  it('selects only the part of a party at the chosen table', () => {
    const s = loaded([{ ...khan[0], tableNumber: 1 }, khan[1], khan[2]]);
    const items = selectedItems(s, { type: 'party', inviteId: 'khan', fromTable: null });
    expect(items.map((i) => i.id)).toEqual(['k2', 'k3']);
  });
});
