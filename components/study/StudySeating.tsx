'use client';

import { useMemo, useRef, useState } from 'react';
import { SeatingChart } from '@/components/dashboard/SeatingChart';
import { SeatingPlanner } from '@/components/dashboard/SeatingPlanner';
import { DEFAULT_SCRIPTS, freshFixture, isFixtureName } from '@/lib/seating/fixtures';
import { createMockStore, type UpdateOutcome } from '@/lib/seating/mock-store';
import { createSupabaseSeatingService } from '@/lib/seating/service';
import type { PlannerAction } from '@/lib/seating/planner';

interface Props {
  variant: 'baseline' | 'planner';
  task: string;
  /** e.g. "2:fail,3:lost". Empty string = no failures. Missing = the task's default. */
  script?: string;
  latencyMs: number;
  timeoutMs: number;
  participant: string;
  showLog: boolean;
}

interface LogRow {
  time: string;
  participant: string;
  variant: string;
  task: string;
  event: string;
  detail: string;
}

function parseScript(raw: string): Record<number, UpdateOutcome> {
  const script: Record<number, UpdateOutcome> = {};
  for (const part of raw.split(',')) {
    const [n, outcome] = part.split(':').map((s) => s.trim());
    if (n && ['ok', 'fail', 'hang', 'lost'].includes(outcome)) script[Number(n)] = outcome as UpdateOutcome;
  }
  return script;
}

function describeAction(action: PlannerAction): string {
  switch (action.type) {
    case 'SELECT':
      return JSON.stringify(action.selection);
    case 'REQUEST_MOVE':
      return `request ${action.requestId} to ${action.to ?? 'unseated'}`;
    case 'RETRY':
    case 'UNDO':
      return `request ${action.requestId} of ${action.of}`;
    case 'MOVE_SUCCEEDED':
    case 'MOVE_UNCONFIRMED':
    case 'MOVE_CHECK_FAILED':
      return `request ${action.requestId}`;
    case 'MOVE_FAILED':
      return `request ${action.requestId}: ${action.message}`;
    case 'MOVE_VERIFIED':
      return `request ${action.requestId}: ${JSON.stringify(action.stored)}`;
    case 'SET_TABLE_COUNT':
      return String(action.count);
    case 'SET_CAPACITY':
      return String(action.capacity);
    default:
      return '';
  }
}

export function StudySeating({ variant, task, script, latencyMs, timeoutMs, participant, showLog }: Props) {
  const taskName = isFixtureName(task) ? task : 'task1';
  const log = useRef<LogRow[]>([]);
  const [rows, setRows] = useState(0);

  const record = (event: string, detail = '') => {
    log.current.push({ time: new Date().toISOString(), participant, variant, task: taskName, event, detail });
    setRows(log.current.length);
  };

  // A fresh store per page load, so every participant starts from the same data.
  const { store, data, service } = useMemo(() => {
    const data = freshFixture(taskName);
    const store = createMockStore(data, {
      latencyMs,
      script: script === undefined ? DEFAULT_SCRIPTS[taskName] : parseScript(script),
      onUpdate: ({ call, table, values, outcome }) =>
        log.current.push({
          time: new Date().toISOString(), participant, variant, task: taskName,
          event: 'server_update', detail: `call ${call} ${table} ${JSON.stringify(values)} -> ${outcome}`,
        }),
    });
    const service = createSupabaseSeatingService(store.client, data.weddingId, {
      capacity: data.capacity,
      tableCount: data.tableCount,
    });
    return { store, data, service };
  }, [taskName, script, latencyMs, participant, variant]);

  function exportCsv() {
    const header = ['time', 'participant', 'interface', 'task', 'event', 'detail'];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [header.join(','), ...log.current.map((r) =>
      [r.time, r.participant, r.variant, r.task, r.event, r.detail].map(escape).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${participant || 'session'}-${variant}-${taskName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <h1 style={{ fontFamily: 'var(--font-montserrat)', fontSize: 22, fontWeight: 600, margin: '0 0 4px', color: 'var(--text)' }}>
        Seating
      </h1>
      <p style={{ fontFamily: 'var(--font-montserrat)', fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px' }}>
        Assign guests to tables
      </p>

      {showLog && (
        <aside aria-label="Study controls" style={{
          fontFamily: 'var(--font-montserrat)', fontSize: 12, display: 'flex', gap: 8, alignItems: 'center',
          flexWrap: 'wrap', padding: 8, marginBottom: 16, border: '1px dashed var(--border)', borderRadius: 8,
        }}>
          <span>Study: {participant || 'no participant id'} · {variant} · {taskName} · {rows} events</span>
          <button type="button" onClick={() => record('task_start')}>Start task</button>
          <button type="button" onClick={() => record('task_end')}>Done</button>
          <button type="button" onClick={() => record('assistance', window.prompt('Assistance level 1, 2 or 3?') ?? '')}>Log assistance</button>
          <button type="button" onClick={exportCsv}>Export CSV</button>
          <button type="button" onClick={() => record('store_snapshot', JSON.stringify(store.snapshot()))}>Snapshot</button>
        </aside>
      )}

      {variant === 'baseline' ? (
        <SeatingChart
          weddingId={data.weddingId}
          initialInvites={data.invites.map((i) => ({ ...i, table_name: null }))}
          initialRsvps={data.rsvps.map((r) => ({ ...r, table_name: null }))}
          client={store.client}
          initialTableCount={data.tableCount}
        />
      ) : (
        <SeatingPlanner
          service={service}
          timeoutMs={timeoutMs}
          onAction={(action) => record(action.type, describeAction(action))}
        />
      )}
    </>
  );
}
