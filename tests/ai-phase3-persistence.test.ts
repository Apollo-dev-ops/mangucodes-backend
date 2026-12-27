import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "../server/db";
import { sql } from "drizzle-orm";

const TEMP_QUOTA = 100 * 1024 * 1024;
import * as usageTracker from "../server/ai/usage/usageTracker";
import * as reservation from "../server/ai/usage/reservation";
import * as quota from "../server/ai/storage/quota";
import * as globalGov from "../server/ai/governor/globalGovernor";
import * as providerGov from "../server/ai/governor/providerGovernor";

async function resetTables() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from ai_daily_usage`);
  await db.execute(sql`delete from ai_reservations`);
  await db.execute(sql`delete from ai_storage_quotas`);
  await db.execute(sql`delete from ai_global_state`);
  await db.execute(sql`delete from ai_provider_state`);
  await usageTracker.resetUsageForTests();
  await quota.resetQuotaForTests();
}

beforeEach(async () => {
  await resetTables();
});

afterEach(async () => {
  await resetTables();
});

describe("usage tracker persistence", () => {
  it("records and reads daily usage", async () => {
    await usageTracker.recordUsage(7, 100, 2);
    const u = await usageTracker.getDailyUsage(7);
    expect(u.tokens).toBe(100);
    expect(u.requests).toBe(2);
  });

  it("persists across re-read", async () => {
    await usageTracker.reserveTokens(7, 50);
    const u = await usageTracker.getDailyUsage(7);
    expect(u.reserved).toBe(50);
  });

  it("reconciles reservation", async () => {
    await usageTracker.reserveTokens(7, 50);
    await usageTracker.reconcileReservation(7, 50, 30);
    const u = await usageTracker.getDailyUsage(7);
    expect(u.reserved).toBe(0);
    expect(u.tokens).toBe(30);
  });

  it("releases reservation", async () => {
    await usageTracker.reserveTokens(7, 50);
    await usageTracker.releaseReservation(7, 50);
    const u = await usageTracker.getDailyUsage(7);
    expect(u.reserved).toBe(0);
  });
});

describe("reservation persistence", () => {
  it("creates and retrieves reservation", async () => {
    const r = await reservation.createReservation(9, 40);
    expect(r).not.toBeNull();
    expect(r!.amount).toBe(40);
    const found = await reservation.getReservation(r!.id);
    expect(found).toBeDefined();
    expect(found?.userId).toBe(9);
  });

  it("commits reservation", async () => {
    const r = await reservation.createReservation(9, 40);
    expect(r).not.toBeNull();
    await reservation.commitReservation(r!, 25);
    const found = await reservation.getReservation(r!.id);
    expect(found).toBeUndefined();
    const u = await usageTracker.getDailyUsage(9);
    expect(u.tokens).toBe(25);
    expect(u.reserved).toBe(0);
  });

  it("cancels reservation", async () => {
    const r = await reservation.createReservation(9, 40);
    expect(r).not.toBeNull();
    await reservation.cancelReservation(r!);
    const found = await reservation.getReservation(r!.id);
    expect(found).toBeUndefined();
    const u = await usageTracker.getDailyUsage(9);
    expect(u.reserved).toBe(0);
  });
});

describe("storage quota persistence", () => {
  it("tracks usage", async () => {
    await quota.reserveUpload(5, 100);
    expect(await quota.getUserUsage(5)).toBe(100);
    await quota.releaseUpload(5, 40);
    expect(await quota.getUserUsage(5)).toBe(60);
  });

  it("canUpload enforces quota", async () => {
    await quota.reserveUpload(5, TEMP_QUOTA - 10);
    const r = await quota.canUpload(5, 20);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("quota_exceeded");
  });
});

describe("global governor persistence", () => {
  it("acquire and release", async () => {
    await globalGov.acquireGlobalSlot();
    let s = await globalGov.getGlobalState();
    expect(s.concurrency).toBe(1);
    expect(s.requests).toBe(1);
    await globalGov.releaseGlobalSlot();
    s = await globalGov.getGlobalState();
    expect(s.concurrency).toBe(0);
  });

  it("enqueue/dequeue", async () => {
    expect(await globalGov.enqueueGlobal()).toBe(true);
    let s = await globalGov.getGlobalState();
    expect(s.queueSize).toBe(1);
    await globalGov.dequeueGlobal();
    s = await globalGov.getGlobalState();
    expect(s.queueSize).toBe(0);
  });

  it("check limits", async () => {
    const r = await globalGov.checkGlobalLimits({ maxRequests: 10, maxConcurrency: 1, maxQueueSize: 1 });
    expect(r.ok).toBe(true);
  });
});

describe("user governor", () => {
  it("allows within limits", async () => {
    const { checkUserLimits } = await import("../server/ai/governor/userGovernor");
    const r = await checkUserLimits(1, 1);
    expect(r.ok).toBe(true);
  });
});

describe("rank usage", () => {
  it("summarizes", async () => {
    const { summarizeRankUsageForUser } = await import("../server/ai/usage/rankUsage");
    const s = await summarizeRankUsageForUser(1, 2);
    expect(s.dailyTokenAllowance).toBe(200000);
  });
});

describe("provider governor persistence", () => {
  it("acquire and release", async () => {
    await providerGov.acquireProviderSlot("groq");
    const s = await providerGov.checkProviderLimits("groq", 10, 1);
    expect(s.ok).toBe(false);
    expect(s.reason).toBe("provider_concurrency");
    await providerGov.releaseProviderSlot("groq");
    const s2 = await providerGov.checkProviderLimits("groq", 10, 1);
    expect(s2.ok).toBe(true);
  });
});