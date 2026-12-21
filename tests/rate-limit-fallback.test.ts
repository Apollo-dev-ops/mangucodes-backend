import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRateLimitStats,
  recordAttempt,
  resetRateLimitStateForTests,
  restoreRateLimitDbProvider,
  setRateLimitDbProviderForTests,
} from "../server/_core/rateLimit";

const uniqueKey = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function failingDb(code?: string) {
  const error = Object.assign(new Error("connection terminated due to connection timeout"), code ? { code } : {});
  return { execute: vi.fn().mockRejectedValue(error) };
}

function workingDb(count = 1) {
  return { execute: vi.fn().mockResolvedValue({ rows: [{ count }] }) };
}

beforeEach(() => {
  resetRateLimitStateForTests();
});

afterEach(() => {
  restoreRateLimitDbProvider();
  resetRateLimitStateForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("rate limiter fallback (H4)", () => {
  it("keeps a local limit on a database timeout and records the fallback", async () => {
    setRateLimitDbProviderForTests(async () => failingDb());
    const key = uniqueKey("timeout");

    const first = await recordAttempt(key, 1, 60_000);
    const second = await recordAttempt(key, 1, 60_000);

    expect(first.ok).toBe(true);
    expect(first.degraded).toBe(true);
    expect(second.ok).toBe(false);
    const stats = getRateLimitStats();
    expect(stats.fallbacks).toBe(2);
    expect(stats.lastReason).toBe("database-error");
    expect(stats.lastFailureAt).toBeGreaterThan(0);
  });

  it("reports a missing table separately from a transient failure", async () => {
    setRateLimitDbProviderForTests(async () => failingDb("42P01"));
    const result = await recordAttempt(uniqueKey("missing"), 5, 60_000);
    expect(result.ok).toBe(true);
    expect(getRateLimitStats().lastReason).toBe("missing-table");
  });

  it("fails closed for auth in production when the shared counter is down", async () => {
    vi.stubEnv("NODE_ENV", "production");
    setRateLimitDbProviderForTests(async () => failingDb());
    const key = uniqueKey("closed");

    const first = await recordAttempt(key, 5, 60_000, { failClosed: true });
    const second = await recordAttempt(key, 5, 60_000, { failClosed: true });

    expect(first.ok).toBe(false);
    expect(first.retryAfterMs).toBeGreaterThan(0);
    expect(first.degraded).toBe(true);
    expect(second.ok).toBe(false);
    expect(getRateLimitStats().failClosed).toBe(2);
  });

  it("keeps local development usable when the database is down", async () => {
    vi.stubEnv("NODE_ENV", "development");
    setRateLimitDbProviderForTests(async () => failingDb());
    const result = await recordAttempt(uniqueKey("dev"), 5, 60_000, { failClosed: true });
    expect(result.ok).toBe(true);
    expect(getRateLimitStats().failClosed).toBe(0);
  });

  it("fails closed when no database handle exists at all", async () => {
    vi.stubEnv("NODE_ENV", "production");
    setRateLimitDbProviderForTests(async () => null);
    const result = await recordAttempt(uniqueKey("nodb"), 5, 60_000, { failClosed: true });
    expect(result.ok).toBe(false);
    expect(getRateLimitStats().lastReason).toBe("no-database");
  });

  it("returns to the shared counter after a recovery", async () => {
    setRateLimitDbProviderForTests(async () => failingDb());
    const key = uniqueKey("recovery");
    expect((await recordAttempt(key, 2, 60_000)).degraded).toBe(true);

    setRateLimitDbProviderForTests(async () => workingDb(1));
    const recovered = await recordAttempt(key, 2, 60_000);
    expect(recovered.degraded).toBeUndefined();
    expect(recovered.ok).toBe(true);
    expect(getRateLimitStats().attempts).toBe(2);
  });

  it("uses the shared count when the table answers", async () => {
    setRateLimitDbProviderForTests(async () => workingDb(3));
    const blocked = await recordAttempt(uniqueKey("shared"), 2, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.degraded).toBeUndefined();
    expect(getRateLimitStats().fallbacks).toBe(0);
  });

  it("logs a fallback no more than once a minute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setRateLimitDbProviderForTests(async () => failingDb());
    for (let index = 0; index < 4; index += 1) {
      await recordAttempt(uniqueKey("log"), 5, 60_000);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getRateLimitStats().fallbacks).toBe(4);
  });
});
