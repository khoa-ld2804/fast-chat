/* Qwik-agnostic reactive primitives: shallow diff + microtask batcher. */

/** Keys whose presence or `Object.is` value differs between two plain records. */
export function changedKeys<T extends object>(prev: T, next: T): (keyof T)[] {
  const prevRecord = prev as Record<string, unknown>;
  const nextRecord = next as Record<string, unknown>;
  const keys = new Set([
    ...Object.keys(prevRecord),
    ...Object.keys(nextRecord),
  ]);
  const changed: (keyof T)[] = [];
  for (const key of keys) {
    const hadPrev = Object.prototype.hasOwnProperty.call(prevRecord, key);
    const hasNext = Object.prototype.hasOwnProperty.call(nextRecord, key);
    if (hadPrev !== hasNext || !Object.is(prevRecord[key], nextRecord[key])) {
      changed.push(key as keyof T);
    }
  }
  return changed;
}

export interface Batcher {
  /** Queue `run` once on the next scheduled tick; repeated calls coalesce. */
  schedule(): void;
  /** Drop a queued run (including tasks already handed to the scheduler). */
  cancel(): void;
  /** True while a scheduled run has not fired or been cancelled. */
  readonly pending: boolean;
}

export interface BatcherOptions {
  /** Injected scheduler (defaults to `queueMicrotask`). */
  schedule?: (task: () => void) => void;
}

function defaultSchedule(task: () => void): void {
  if (typeof queueMicrotask === "function") queueMicrotask(task);
  else void Promise.resolve().then(task);
}

/**
 * Coalesce bursts of `schedule()` calls into one `run` per tick. A `cancel()`
 * invalidates queued scheduler tasks so a later `schedule()` starts fresh.
 */
export function createBatcher(
  run: () => void,
  options: BatcherOptions = {},
): Batcher {
  const schedule = options.schedule ?? defaultSchedule;
  let pending = false;
  let generation = 0;

  const flush = () => {
    if (!pending) return;
    pending = false;
    run();
  };

  return {
    get pending() {
      return pending;
    },
    schedule() {
      if (pending) return;
      pending = true;
      const token = ++generation;
      schedule(() => {
        if (token !== generation || !pending) return;
        flush();
      });
    },
    cancel() {
      pending = false;
      generation++;
    },
  };
}
