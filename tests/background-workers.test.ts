import { describe, expect, it } from "vitest";
import { startBackgroundWorkers } from "../server/_core/backgroundWorkers";

/** A task whose promise resolves only when the test says so. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("Phase 3 background workers", () => {
  it("does not start a second run while one is in flight", async () => {
    const gate = deferred();
    let concurrent = 0;
    const peak: number[] = [];
    const handle = startBackgroundWorkers({
      tasks: [
        {
          name: "bots",
          intervalMs: 60_000,
          run: async () => {
            concurrent += 1;
            peak.push(concurrent);
            await gate.promise;
            concurrent -= 1;
          },
        },
      ],
    });

    const first = handle.trigger("bots");
    await Promise.resolve();
    await handle.trigger("bots");
    await handle.trigger("bots");
    gate.resolve();
    await first;

    const stats = handle.stats()[0];
    expect(peak).toEqual([1]);
    expect(stats.runs).toBe(1);
    expect(stats.skippedOverlaps).toBe(2);
    handle.stop();
  });

  it("counts a failure and logs it once", async () => {
    const warnings: string[] = [];
    const handle = startBackgroundWorkers({
      warn: (message) => warnings.push(message),
      tasks: [
        {
          name: "discord",
          intervalMs: 60_000,
          run: async () => {
            throw new Error("relay queue is unavailable");
          },
        },
      ],
    });

    await handle.trigger("discord");
    await handle.trigger("discord");

    const stats = handle.stats()[0];
    expect(stats.failures).toBe(2);
    expect(stats.lastErrorMessage).toBe("relay queue is unavailable");
    expect(stats.lastErrorAt).not.toBeNull();
    // One line a minute per task, not one line per failure.
    expect(warnings).toHaveLength(1);
    handle.stop();
  });

  it("keeps running after a failed run", async () => {
    let attempt = 0;
    const handle = startBackgroundWorkers({
      warn: () => {},
      tasks: [
        {
          name: "bots",
          intervalMs: 60_000,
          run: async () => {
            attempt += 1;
            if (attempt === 1) throw new Error("first run fails");
            return "ok";
          },
        },
      ],
    });

    await handle.trigger("bots");
    await handle.trigger("bots");

    const stats = handle.stats()[0];
    expect(stats.runs).toBe(2);
    expect(stats.failures).toBe(1);
    expect(stats.lastDurationMs).not.toBeNull();
    handle.stop();
  });

  it("stop clears the timers and reports failures on the way out", async () => {
    const lines: string[] = [];
    const handle = startBackgroundWorkers({
      log: (message) => lines.push(message),
      warn: () => {},
      tasks: [
        {
          name: "bots",
          intervalMs: 5,
          run: async () => {
            throw new Error("always fails");
          },
        },
      ],
    });

    await handle.trigger("bots");
    handle.stop();
    expect(lines.join("\n")).toContain("bots=1");
    const runsAfterStop = handle.stats()[0].runs;
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(handle.stats()[0].runs).toBe(runsAfterStop);
  });

  it("rejects an unknown task name", async () => {
    const handle = startBackgroundWorkers({ tasks: [] });
    await expect(handle.trigger("nope")).rejects.toThrow(/unknown background task/);
    handle.stop();
  });
});
