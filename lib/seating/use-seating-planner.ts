'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createPlannerController, type ControllerOptions } from './controller';
import type { SeatingService } from './service';

/**
 * React binding for the planner controller. Pass a stable service (useMemo);
 * a new service creates a new controller and reloads.
 */
export function useSeatingPlanner(service: SeatingService, options: ControllerOptions = {}) {
  const { timeoutMs, onAction } = options;
  const controller = useMemo(
    () => createPlannerController(service, { timeoutMs, onAction }),
    // onAction is read once per controller on purpose; changing it should not reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [service, timeoutMs],
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);

  useEffect(() => {
    void controller.load();
  }, [controller]);

  return { state, controller };
}
