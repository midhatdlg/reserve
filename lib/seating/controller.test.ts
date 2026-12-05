import { describe, it, expect } from 'vitest';
import { createPlannerController } from './controller';
import { createMockStore, type UpdateOutcome } from './mock-store';
import { createSupabaseSeatingService } from './service';
import { freshFixture } from './fixtures';

function setup(script: Record<number, UpdateOutcome> = {}, timeoutMs = 60) {
  const store = createMockStore(freshFixture('task3'), { latencyMs: 1, script });
  const service = createSupabaseSeatingService(store.client, 'mock-wedding', { tableCount: 6 });
  const controller = createPlannerController(service, { timeoutMs });
  return { store, controller };
}

const tableOf = (store: ReturnType<typeof createMockStore>, id: string) => {
  const snap = store.snapshot();
  return [...snap.rsvps, ...snap.invites].find((r) => r.id === id)?.table_number ?? null;
};

describe('planner controller with the mock store', () => {
  it('loads the fixture and starts ready', async () => {
    const { controller } = setup();
    await controller.load();
    const s = controller.getState();
    expect(s.phase).toBe('ready');
    expect(s.tableCount).toBe(6);
    expect(s.capacity).toBe(8);
  });

  it('saves a move and the store holds it', async () => {
    const { store, controller } = setup();
    await controller.load();
    controller.select({ type: 'item', id: 'rsvp-rahman-1' });
    await controller.moveTo(6);
    expect(controller.getState().moves[0].status).toBe('saved');
    expect(tableOf(store, 'rsvp-rahman-1')).toBe(6);
  });

  it('Task 3: the 2nd save fails, the guest goes back, and Retry stores it', async () => {
    const { store, controller } = setup({ 2: 'fail' });
    await controller.load();
    controller.select({ type: 'item', id: 'rsvp-rahman-1' });
    await controller.moveTo(6);
    controller.select({ type: 'item', id: 'inv-park' });
    await controller.moveTo(6);

    let s = controller.getState();
    expect(s.moves[0]).toMatchObject({ status: 'failed', label: 'Dana Park' });
    expect(s.items.find((i) => i.id === 'inv-park')?.tableNumber).toBeNull();
    expect(tableOf(store, 'inv-park')).toBeNull();

    await controller.retry(s.moves[0].requestId);
    s = controller.getState();
    expect(s.moves[0]).toMatchObject({ kind: 'retry', status: 'saved' });
    expect(tableOf(store, 'inv-park')).toBe(6);
  });

  it('a lost response becomes Not confirmed, then saved after the re-read', async () => {
    const { store, controller } = setup({ 1: 'lost' });
    await controller.load();
    controller.select({ type: 'item', id: 'inv-fox' });
    await controller.moveTo(3);
    expect(tableOf(store, 'inv-fox')).toBe(3);
    expect(controller.getState().moves[0].status).toBe('saved');
  });

  it('a hung save becomes Not confirmed, then failed after the re-read', async () => {
    const { store, controller } = setup({ 1: 'hang' });
    await controller.load();
    controller.select({ type: 'item', id: 'inv-fox' });
    await controller.moveTo(3);
    const s = controller.getState();
    expect(s.moves[0].status).toBe('failed');
    expect(s.items.find((i) => i.id === 'inv-fox')?.tableNumber).toBeNull();
    expect(tableOf(store, 'inv-fox')).toBeNull();
  });

  it('records the Not confirmed step in order', async () => {
    const seen: string[] = [];
    const store = createMockStore(freshFixture('task3'), { latencyMs: 1, script: { 1: 'lost' } });
    const controller = createPlannerController(createSupabaseSeatingService(store.client, 'mock-wedding', { tableCount: 6 }), {
      timeoutMs: 60,
      onAction: (a) => seen.push(a.type),
    });
    await controller.load();
    controller.select({ type: 'item', id: 'inv-fox' });
    await controller.moveTo(3);
    expect(seen).toEqual(['LOAD_STARTED', 'LOADED', 'SELECT', 'REQUEST_MOVE', 'MOVE_UNCONFIRMED', 'MOVE_VERIFIED']);
  });

  it('seats a 4-person RSVP party with one update call', async () => {
    const store = createMockStore(freshFixture('task1'), { latencyMs: 1 });
    const controller = createPlannerController(createSupabaseSeatingService(store.client, 'mock-wedding', { tableCount: 6 }), { timeoutMs: 60 });
    await controller.load();
    controller.select({ type: 'party', inviteId: 'inv-khan', fromTable: null });
    await controller.moveTo(6);
    expect(store.updateCount()).toBe(1);
    for (let i = 1; i <= 4; i++) expect(tableOf(store, `rsvp-khan-${i}`)).toBe(6);
  });

  it('refuses the Khan family at Table 4 (1 seat left) without calling the server', async () => {
    const store = createMockStore(freshFixture('task1'), { latencyMs: 1 });
    const controller = createPlannerController(createSupabaseSeatingService(store.client, 'mock-wedding', { tableCount: 6 }), { timeoutMs: 60 });
    await controller.load();
    controller.select({ type: 'party', inviteId: 'inv-khan', fromTable: null });
    await controller.moveTo(4);
    expect(store.updateCount()).toBe(0);
    expect(controller.getState().notice?.text).toContain('Table 4 has 1 seat left');
  });
});

describe('mock store as the baseline sees it', () => {
  it('supports the baseline call shape update().eq() and reports scripted errors', async () => {
    const store = createMockStore(freshFixture('task3'), { latencyMs: 1, script: { 2: 'fail' } });
    const first = await store.client.from('invites').update({ table_number: 2 }).eq('id', 'inv-park');
    const second = await store.client.from('invites').update({ table_number: 3 }).eq('id', 'inv-fox');
    expect(first.error).toBeNull();
    expect(second.error).not.toBeNull();
    expect(tableOf(store, 'inv-park')).toBe(2);
    expect(tableOf(store, 'inv-fox')).toBeNull();
  });
});
