/**
 * Phase 3: the intervals that drain the bot and Discord queues.
 *
 * `setInterval` alone has two defects here:
 *   1. a slow run overlaps the next one, and two workers then claim the same
 *      queued row;
 *   2. `.catch(() => {})` hides every failure, so a broken worker looks idle.
 *
 * This runner keeps one run in flight per task, logs a failure (throttled to one
 * line a minute per task), counts the failures, and exposes the counters for a
 * log line on shutdown. It adds no dependency and no infrastructure.
 */
export type TaskStats = {
  name: string;
  runs: number;
  failures: number;
  skippedOverlaps: number;
  lastRunAt: number | null;
  lastDurationMs: number | null;
  lastErrorAt: number | null;
  lastErrorMessage: string | null;
};

export type WorkerTask = {
  name: string;
  intervalMs: number;
  run: () => Promise<unknown>;
};

export type StartOptions = {
  tasks: WorkerTask[];
  log?: (message: string) => void;
  warn?: (message: string) => void;
  now?: () => number;
};

export type WorkerHandle = {
  stats: () => TaskStats[];
  stop: () => void;
  /** Test hook: run one task right now, with the same overlap guard. */
  trigger: (name: string) => Promise<void>;
};

export function startBackgroundWorkers(options: StartOptions): WorkerHandle {
  const log = options.log ?? ((message: string) => console.log(message));
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const now = options.now ?? (() => Date.now());
  const inFlight = new Set<string>();
  const lastLogAt = new Map<string, number>();
  const stats = new Map<string, TaskStats>();
  const timers: NodeJS.Timeout[] = [];

  for (const task of options.tasks) {
    stats.set(task.name, {
      name: task.name,
      runs: 0,
      failures: 0,
      skippedOverlaps: 0,
      lastRunAt: null,
      lastDurationMs: null,
      lastErrorAt: null,
      lastErrorMessage: null,
    });
  }

  const trigger = async (name: string): Promise<void> => {
    const task = options.tasks.find((entry) => entry.name === name);
    const entry = stats.get(name);
    if (!task || !entry) throw new Error(`unknown background task: ${name}`);
    if (inFlight.has(name)) {
      entry.skippedOverlaps += 1;
      return;
    }
    inFlight.add(name);
    const startedAt = now();
    try {
      await task.run();
      entry.runs += 1;
      entry.lastRunAt = startedAt;
      entry.lastDurationMs = now() - startedAt;
    } catch (error) {
      entry.runs += 1;
      entry.failures += 1;
      entry.lastRunAt = startedAt;
      entry.lastDurationMs = now() - startedAt;
      entry.lastErrorAt = now();
      entry.lastErrorMessage = error instanceof Error ? error.message : String(error);
      const last = lastLogAt.get(name) ?? 0;
      if (now() - last >= 60_000) {
        lastLogAt.set(name, now());
        warn(`[worker:${name}] run failed: ${entry.lastErrorMessage} (failures=${entry.failures})`);
      }
    } finally {
      inFlight.delete(name);
    }
  };

  for (const task of options.tasks) {
    const timer = setInterval(() => {
      void trigger(task.name);
    }, task.intervalMs);
    timer.unref?.();
    timers.push(timer);
  }

  return {
    stats: () => Array.from(stats.values()).map((entry) => ({ ...entry })),
    trigger,
    stop: () => {
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
      const failed = Array.from(stats.values()).filter((entry) => entry.failures > 0);
      if (failed.length) {
        log(`[worker] stopping with failures: ${failed.map((entry) => `${entry.name}=${entry.failures}`).join(", ")}`);
      }
    },
  };
}
