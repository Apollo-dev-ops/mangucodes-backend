import { describe, expect, it } from "vitest";

import { recordAttempt } from "../server/_core/rateLimit";

const uniqueKey = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describe("shared rate limiter", () => {
  it("allows the limit and blocks the next attempt in the same window", async () => {
    const key = uniqueKey("limit");
    expect((await recordAttempt(key, 2, 60_000)).ok).toBe(true);
    expect((await recordAttempt(key, 2, 60_000)).ok).toBe(true);
    const blocked = await recordAttempt(key, 2, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("keeps a separate count for each key", async () => {
    const first = uniqueKey("first");
    const second = uniqueKey("second");
    await recordAttempt(first, 1, 60_000);
    await recordAttempt(first, 1, 60_000);
    expect((await recordAttempt(second, 1, 60_000)).ok).toBe(true);
  });

  it("counts again in a new window", async () => {
    const key = uniqueKey("window");
    // A 1 ms window closes at once, so the next attempt starts a fresh row.
    await recordAttempt(key, 1, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await recordAttempt(key, 1, 1)).ok).toBe(true);
  });
});
