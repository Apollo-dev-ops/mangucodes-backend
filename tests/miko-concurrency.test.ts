import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { getDb } from "../server/db";
import * as usageTracker from "../server/ai/usage/usageTracker";
import * as reservation from "../server/ai/usage/reservation";

async function resetTables() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from ai_daily_usage`);
  await db.execute(sql`delete from ai_reservations`);
  await usageTracker.resetUsageForTests();
}

beforeEach(async () => {
  await resetTables();
});

afterEach(async () => {
  await resetTables();
});

describe("daily allowance concurrency", () => {
  it("rejects a reservation that would exceed the 200000 allowance", async () => {
    const r1 = await reservation.createReservation(1, 199999);
    expect(r1).not.toBeNull();
    const r2 = await reservation.createReservation(1, 2);
    expect(r2).toBeNull();
  });

  it("allows reservations that fit together", async () => {
    const r1 = await reservation.createReservation(2, 100000);
    const r2 = await reservation.createReservation(2, 50000);
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    const u = await usageTracker.getDailyUsage(2);
    expect(u.reserved).toBe(150000);
  });

  it("reconciles without double charging", async () => {
    const r = await reservation.createReservation(3, 1000);
    expect(r).not.toBeNull();
    await reservation.commitReservation(r!, 400);
    const u = await usageTracker.getDailyUsage(3);
    expect(u.tokens).toBe(400);
    expect(u.reserved).toBe(0);
  });

  it("releases on cancel", async () => {
    const r = await reservation.createReservation(4, 1000);
    expect(r).not.toBeNull();
    await reservation.cancelReservation(r!);
    const u = await usageTracker.getDailyUsage(4);
    expect(u.reserved).toBe(0);
    expect(u.tokens).toBe(0);
  });
});

describe("flat allowance", () => {
  it("is 200000 for every level", async () => {
    const { allowanceForLevel, DAILY_TOKEN_ALLOWANCE } = await import("../server/ai/usage/allowanceConfig");
    expect(DAILY_TOKEN_ALLOWANCE).toBe(200000);
    expect(allowanceForLevel(1).dailyTokens).toBe(200000);
    expect(allowanceForLevel(99).dailyTokens).toBe(200000);
  });
});