import { describe, expect, it, vi } from "vitest";
import { createShutdownHandler, type ClosableServer } from "../server/_core/shutdown";

type FakeState = { idle: number; all: number; closed: boolean };

/**
 * A stand-in for an HTTP server. `closeWaits` keeps the close callback open, the
 * way a long-lived SSE response does, until `closeAllConnections` runs.
 */
function fakeServer(closeWaits: boolean, closeError?: Error) {
  const state: FakeState = { idle: 0, all: 0, closed: false };
  let callback: ((error?: Error) => void) | null = null;
  const server: ClosableServer = {
    close: (cb) => {
      state.closed = true;
      callback = (error?: Error) => cb(closeError ?? error);
      if (!closeWaits) callback();
    },
    closeIdleConnections: () => {
      state.idle += 1;
    },
    closeAllConnections: () => {
      state.all += 1;
      callback?.();
    },
  };
  return { server, state };
}

describe("graceful shutdown (M6)", () => {
  it("closes idle sockets, closes the pool and exits 0", async () => {
    const { server, state } = fakeServer(false);
    const closeDatabase = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const handler = createShutdownHandler({ server, closeDatabase, exit, graceMs: 5_000 });

    handler("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(state).toEqual({ idle: 1, all: 0, closed: true });
    expect(closeDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("ends a long-lived stream after the grace period and still exits 0", async () => {
    const { server, state } = fakeServer(true);
    const closeDatabase = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const warn = vi.fn();
    const handler = createShutdownHandler({ server, closeDatabase, exit, warn, graceMs: 20 });

    handler("SIGTERM");
    expect(state.all).toBe(0);
    expect(exit).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(state.all).toBe(1);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("closing open connections"));
  });

  it("exits 0, not 1, when the grace period forced the close", async () => {
    const { server } = fakeServer(true);
    const exit = vi.fn();
    const handler = createShutdownHandler({
      server,
      closeDatabase: async () => undefined,
      exit,
      graceMs: 10,
    });
    handler("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(exit.mock.calls).toEqual([[0]]);
  });

  it("exits 1 on a second signal and does not close twice", async () => {
    const { server } = fakeServer(true);
    const closeDatabase = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const warn = vi.fn();
    const handler = createShutdownHandler({ server, closeDatabase, exit, warn, graceMs: 1_000 });

    handler("SIGTERM");
    handler("SIGTERM");

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("second SIGTERM"));
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("reports a failed server close", async () => {
    const { server } = fakeServer(false, new Error("close failed"));
    const closeDatabase = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const warn = vi.fn();
    const handler = createShutdownHandler({ server, closeDatabase, exit, warn, graceMs: 10 });

    handler("SIGINT");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("server close failed"));
    expect(closeDatabase).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("reports a failed pool close", async () => {
    const { server } = fakeServer(false);
    const exit = vi.fn();
    const warn = vi.fn();
    const handler = createShutdownHandler({
      server,
      closeDatabase: async () => {
        throw new Error("pool busy");
      },
      exit,
      warn,
      graceMs: 10,
    });

    handler("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("database close failed"));
    expect(exit).toHaveBeenCalledWith(1);
  });
});
