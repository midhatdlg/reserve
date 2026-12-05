'use client';

/**
 * Seating planner (Alternative B): pick a guest or party, then pick from
 * tables that still have room. View only: every rule lives in
 * lib/seating/planner.ts and every network call in the controller.
 *
 * Keyboard route: Tab to a guest, Enter, Tab to a table, Enter. Esc cancels.
 * Status changes are announced through a polite live region and always
 * written as text, never colour alone.
 */
import { useEffect, useRef } from 'react';
import {
  partiesAt,
  reviewIssues,
  selectedItems,
  summary,
  tableName,
  tableOptions,
  labelFor,
  type Move,
  type PartyRow,
  type PlannerAction,
  type PlannerState,
  type Selection,
} from '@/lib/seating/planner';
import type { SeatingService } from '@/lib/seating/service';
import { useSeatingPlanner } from '@/lib/seating/use-seating-planner';

interface Props {
  service: SeatingService;
  timeoutMs?: number;
  onAction?: (action: PlannerAction, state: PlannerState) => void;
}

const font = 'var(--font-montserrat)';
const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sage)]';

const STATUS_TEXT: Record<Move['status'], string> = {
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Not saved',
  unconfirmed: 'Not confirmed',
};

const STATUS_COLOR: Record<Move['status'], string> = {
  saving: 'var(--text-secondary)',
  saved: 'var(--seat-ok)',
  failed: 'var(--seat-bad)',
  unconfirmed: 'var(--seat-warn)',
};

// Status colours, each at least 4.5:1 on --surface and --surface-alt in both themes.
const palette = (
  <style>{`
    .seating-planner { --seat-ok: #2E7D32; --seat-bad: #C62828; --seat-warn: #8A6100; }
    .dark .seating-planner { --seat-ok: #81C784; --seat-bad: #FF8A80; --seat-warn: #FFB74D; }
  `}</style>
);

function sameSelection(a: Selection, b: Selection): boolean {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'item' && b.type === 'item') return a.id === b.id;
  if (a.type === 'party' && b.type === 'party') return a.inviteId === b.inviteId && a.fromTable === b.fromTable;
  return false;
}

export function SeatingPlanner({ service, timeoutMs, onAction }: Props) {
  const { state, controller } = useSeatingPlanner(service, { timeoutMs, onAction });
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const unseatedHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  const s = summary(state);
  const unseated = partiesAt(state, null);
  const moving = selectedItems(state);
  const options = tableOptions(state);
  const recent = state.moves.slice(0, 6);

  // Move focus to where the next step happens.
  useEffect(() => {
    if (state.selection) panelHeading.current?.focus();
  }, [state.selection]);
  useEffect(() => {
    if (state.phase === 'reviewing' || state.phase === 'finalized') reviewHeading.current?.focus();
  }, [state.phase]);

  async function seat(table: number | null) {
    await controller.moveTo(table);
    unseatedHeading.current?.focus();
  }

  if (state.phase === 'loading') {
    return <p role="status" style={{ fontFamily: font, color: 'var(--text-secondary)' }}>Loading the guest list…</p>;
  }
  if (state.phase === 'load-error') {
    return (
      <div role="alert" className="seating-planner" style={{ fontFamily: font }}>
        {palette}
        <p style={{ color: 'var(--seat-bad)', margin: '0 0 8px' }}>Couldn&apos;t load the guest list: {state.loadError}</p>
        <button type="button" className={focusRing} style={buttonStyle('primary')} onClick={() => void controller.load()}>
          Try again
        </button>
      </div>
    );
  }

  const busy = state.phase !== 'ready';

  return (
    <div className="seating-planner" style={{ fontFamily: font, color: 'var(--text)' }} onKeyDown={(e) => {
      if (e.key === 'Escape' && state.selection) controller.dispatch({ type: 'CLEAR_SELECTION' });
    }}>
      {palette}
      {/* Announcements for screen readers; the same text is shown visibly below. */}
      <div role="status" aria-live="polite" className="sr-only">{state.notice?.text ?? ''}</div>

      {/* Summary bar */}
      <section aria-label="Seating summary" style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface-alt)' }}>
        <p style={{ margin: 0, fontSize: 14 }}>
          <strong>{s.unseatedGuests}</strong> unseated · <strong>{s.overCapacityTables.length}</strong> over capacity ·{' '}
          <strong>{s.unsavedMoves}</strong> {s.unsavedMoves === 1 ? 'move' : 'moves'} not saved
        </p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Stepper label="Tables" value={state.tableCount} disabled={busy}
            onChange={(n) => controller.dispatch({ type: 'SET_TABLE_COUNT', count: n })} />
          <Stepper label="Seats per table" value={state.capacity} disabled={busy}
            onChange={(n) => controller.dispatch({ type: 'SET_CAPACITY', capacity: n })} />
          <button type="button" className={focusRing} style={buttonStyle('primary')} disabled={busy}
            onClick={() => controller.dispatch({ type: 'START_REVIEW' })}>
            Review
          </button>
        </div>
      </section>

      {state.notice && (
        <p style={{ ...card, margin: '12px 0 0', fontSize: 13, borderColor: noticeColor(state.notice.tone), color: 'var(--text)' }}>
          <strong style={{ color: noticeColor(state.notice.tone) }}>{noticeLabel(state.notice.tone)}: </strong>
          {state.notice.text}
        </p>
      )}

      {(state.phase === 'reviewing' || state.phase === 'finalized') && (
        <ReviewPanel state={state} headingRef={reviewHeading}
          onBack={() => controller.dispatch({ type: 'CLOSE_REVIEW' })}
          onFinalize={() => controller.dispatch({ type: 'FINALIZE' })} />
      )}

      <div className="grid gap-4 min-[600px]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]" style={{ marginTop: 16 }}>
        {/* Unseated guests */}
        <section aria-labelledby="unseated-heading" style={card}>
          <h2 id="unseated-heading" ref={unseatedHeading} tabIndex={-1} style={h2}>Unseated guests</h2>
          {unseated.length === 0 ? (
            <p style={muted}>Everyone is seated. Open Review to finalize.</p>
          ) : (
            <ul style={list}>
              {unseated.map((p) => (
                <PartyButton key={p.inviteId} party={p} disabled={busy}
                  selected={sameSelection(state.selection, { type: 'party', inviteId: p.inviteId, fromTable: null })}
                  onSelect={(sel) => controller.select(sel)} />
              ))}
            </ul>
          )}
        </section>

        {/* Assign panel */}
        <section aria-labelledby="assign-heading" style={card}>
          <h2 id="assign-heading" ref={panelHeading} tabIndex={-1} style={h2}>
            {moving.length > 0 ? `Seat ${labelFor(moving)} at:` : 'Choose a guest'}
          </h2>
          {moving.length === 0 ? (
            <p style={muted}>Pick a guest or party from Unseated guests or from a table below to see where they fit.</p>
          ) : (
            <>
              <ul style={list}>
                {options.map((o) => (
                  <li key={o.table} style={row}>
                    <span style={{ color: o.available ? 'var(--text)' : 'var(--text-secondary)' }}>
                      {tableName(o.table)} · {o.available ? `${o.seatsLeft} ${o.seatsLeft === 1 ? 'seat' : 'seats'} left` : o.reason}
                    </span>
                    {o.available && (
                      <button type="button" className={focusRing} style={buttonStyle('primary')} disabled={busy}
                        aria-label={`Seat ${labelFor(moving)} at ${tableName(o.table)}`}
                        onClick={() => void seat(o.table)}>
                        Seat here
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                {moving.some((i) => i.tableNumber != null) && (
                  <button type="button" className={focusRing} style={buttonStyle()} disabled={busy} onClick={() => void seat(null)}>
                    Move to Unseated
                  </button>
                )}
                <button type="button" className={focusRing} style={buttonStyle()} onClick={() => controller.dispatch({ type: 'CLEAR_SELECTION' })}>
                  Cancel (Esc)
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Recent moves */}
      <section aria-labelledby="moves-heading" style={{ ...card, marginTop: 16 }}>
        <h2 id="moves-heading" style={h2}>Recent moves</h2>
        {recent.length === 0 ? (
          <p style={muted}>No moves yet.</p>
        ) : (
          <ul style={list}>
            {recent.map((m) => (
              <MoveRow key={m.requestId} move={m}
                onRetry={() => void controller.retry(m.requestId)}
                onUndo={() => void controller.undo(m.requestId)}
                onDismiss={() => controller.dispatch({ type: 'DISMISS_MOVE', of: m.requestId })}
                onRecheck={() => void controller.recheck(m.requestId)} />
            ))}
          </ul>
        )}
      </section>

      {/* Tables overview: also how you pick a guest who is already seated. */}
      <section aria-labelledby="tables-heading" style={{ marginTop: 16 }}>
        <h2 id="tables-heading" style={h2}>Tables</h2>
        <div className="grid gap-3 grid-cols-1 min-[600px]:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: state.tableCount }, (_, i) => i + 1).map((t) => {
            const parties = partiesAt(state, t);
            const used = parties.reduce((sum, p) => sum + p.seats, 0);
            const over = used > state.capacity;
            const full = used === state.capacity;
            return (
              <section key={t} aria-labelledby={`table-${t}`} style={{ ...card, borderColor: over ? 'var(--seat-bad)' : 'var(--border)' }}>
                <h3 id={`table-${t}`} style={{ ...h2, fontSize: 14, display: 'flex', justifyContent: 'space-between' }}>
                  <span>{tableName(t)}</span>
                  <span style={{ fontWeight: 500, color: over ? 'var(--seat-bad)' : 'var(--text-secondary)' }}>
                    {used} of {state.capacity}{over ? ` · ${used - state.capacity} over` : full ? ' · Full' : ''}
                  </span>
                </h3>
                {parties.length === 0 ? (
                  <p style={muted}>Empty</p>
                ) : (
                  <ul style={list}>
                    {parties.map((p) => (
                      <PartyButton key={p.inviteId} party={p} disabled={busy} compact
                        selected={sameSelection(state.selection, { type: 'party', inviteId: p.inviteId, fromTable: t })}
                        onSelect={(sel) => controller.select(sel)} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function PartyButton({ party, selected, disabled, compact, onSelect }: {
  party: PartyRow;
  selected: boolean;
  disabled: boolean;
  compact?: boolean;
  onSelect: (selection: Selection) => void;
}) {
  return (
    <li style={{ marginBottom: compact ? 4 : 6 }}>
      <button type="button" className={focusRing} aria-pressed={selected} disabled={disabled}
        onClick={() => onSelect(selected ? null : { type: 'party', inviteId: party.inviteId, fromTable: party.fromTable })}
        style={{
          ...buttonStyle(),
          width: '100%',
          textAlign: 'left',
          display: 'flex',
          justifyContent: 'space-between',
          padding: compact ? '6px 10px' : '9px 12px',
          background: selected ? 'var(--sage-dim)' : 'var(--surface)',
          borderColor: selected ? 'var(--sage)' : 'var(--border)',
          borderWidth: selected ? 2 : 1,
          fontWeight: selected ? 600 : 400,
        }}>
        <span>{party.label}</span>
        {selected && <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>selected</span>}
      </button>
    </li>
  );
}

function MoveRow({ move, onRetry, onUndo, onDismiss, onRecheck }: {
  move: Move;
  onRetry: () => void;
  onUndo: () => void;
  onDismiss: () => void;
  onRecheck: () => void;
}) {
  const dest = tableName(move.to[move.itemIds[0]]);
  const verb = move.kind === 'undo' ? 'Undo:' : move.kind === 'retry' ? 'Retry:' : '';
  return (
    <li style={{ ...row, flexWrap: 'wrap' }}>
      <span>{verb} {move.label} to {dest}</span>
      <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 12, fontWeight: 600, padding: '2px 10px', borderRadius: 99,
          border: `1.5px solid ${STATUS_COLOR[move.status]}`, color: STATUS_COLOR[move.status],
        }}>
          {move.status === 'failed' && move.resolved ? 'Not saved (handled)' : STATUS_TEXT[move.status]}
        </span>
        {move.status === 'failed' && !move.resolved && (
          <>
            <button type="button" className={focusRing} style={buttonStyle('small')} onClick={onRetry}
              aria-label={`Retry moving ${move.label} to ${dest}`}>Retry</button>
            <button type="button" className={focusRing} style={buttonStyle('small')} onClick={onDismiss}
              aria-label={`Undo moving ${move.label} to ${dest}`}>Undo</button>
          </>
        )}
        {move.status === 'saved' && (
          <button type="button" className={focusRing} style={buttonStyle('small')} onClick={onUndo}
            aria-label={`Undo moving ${move.label} to ${dest}`}>Undo</button>
        )}
        {move.status === 'unconfirmed' && move.message?.includes('Check again') && (
          <button type="button" className={focusRing} style={buttonStyle('small')} onClick={onRecheck}>Check again</button>
        )}
      </span>
      {move.message && move.status !== 'saved' && !move.resolved && (
        <span style={{ flexBasis: '100%', fontSize: 12, color: 'var(--text-secondary)' }}>{move.message}</span>
      )}
    </li>
  );
}

function ReviewPanel({ state, headingRef, onBack, onFinalize }: {
  state: PlannerState;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onFinalize: () => void;
}) {
  const issues = reviewIssues(state);
  if (state.phase === 'finalized') {
    return (
      <section aria-labelledby="review-heading" style={{ ...card, marginTop: 16, borderColor: 'var(--seat-ok)' }}>
        <h2 id="review-heading" ref={headingRef} tabIndex={-1} style={h2}>Seating finalized</h2>
        <p style={muted}>Every guest is seated and every move is saved.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="review-heading" style={{ ...card, marginTop: 16, borderColor: 'var(--sage)', borderWidth: 2 }}>
      <h2 id="review-heading" ref={headingRef} tabIndex={-1} style={h2}>Review before finalizing</h2>
      {issues.length === 0 ? (
        <p style={muted}>No problems found: everyone is seated, no table is over capacity, and every move is saved.</p>
      ) : (
        <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 14 }}>
          {issues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className={focusRing} style={buttonStyle('primary')} onClick={onFinalize} aria-disabled={issues.length > 0}>
          Finalize seating
        </button>
        <button type="button" className={focusRing} style={buttonStyle()} onClick={onBack}>Back to seating</button>
      </div>
    </section>
  );
}

function Stepper({ label, value, disabled, onChange }: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <span role="group" aria-label={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
      <span>{label}</span>
      <button type="button" className={focusRing} style={buttonStyle('small')} disabled={disabled}
        aria-label={`Fewer ${label.toLowerCase()}`} onClick={() => onChange(value - 1)}>−</button>
      <output aria-live="off" style={{ minWidth: 18, textAlign: 'center', fontWeight: 600 }}>{value}</output>
      <button type="button" className={focusRing} style={buttonStyle('small')} disabled={disabled}
        aria-label={`More ${label.toLowerCase()}`} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const card: React.CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 10,
  padding: 14,
  background: 'var(--surface)',
};
const h2: React.CSSProperties = { fontSize: 15, fontWeight: 600, margin: '0 0 10px', color: 'var(--text)' };
const muted: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', margin: 0 };
const list: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0 };
const row: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
  padding: '8px 10px', marginBottom: 6, border: '1px solid var(--border)', borderRadius: 8, fontSize: 14,
};

function buttonStyle(kind: 'primary' | 'small' | 'default' = 'default'): React.CSSProperties {
  return {
    fontFamily: font,
    fontSize: kind === 'small' ? 12 : 13,
    padding: kind === 'small' ? '3px 10px' : '7px 14px',
    borderRadius: 8,
    border: `1px solid ${kind === 'primary' ? 'var(--sage)' : 'var(--border)'}`,
    background: kind === 'primary' ? 'var(--sage)' : 'var(--surface)',
    color: kind === 'primary' ? 'var(--bg, #fff)' : 'var(--text)',
    cursor: 'pointer',
  };
}

function noticeColor(tone: 'info' | 'error' | 'success'): string {
  return tone === 'error' ? 'var(--seat-bad)' : tone === 'success' ? 'var(--seat-ok)' : 'var(--text-secondary)';
}

function noticeLabel(tone: 'info' | 'error' | 'success'): string {
  return tone === 'error' ? 'Problem' : tone === 'success' ? 'Done' : 'Note';
}
