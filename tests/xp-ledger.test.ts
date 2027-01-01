import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { getDb } from "../server/db";
import { users, xpLedger } from "../drizzle/schema";
import { awardXp, ledgerXpTotal } from "../server/rewards";

describe("xp ledger", () => {
  it("awards once and is idempotent", async () => {
    const db = (await getDb())!;
    const [user] = await db.insert(users).values({ openId: `xp-${Date.now()}`, name: "XP User", role: "user" }).returning();
    const userId = user.id;
    const key = `test:${userId}:1`;
    const first = await awardXp({ userId, activityType: "lesson_complete", activityRef: "1", amount: 25, category: "learning", idempotencyKey: key });
    expect(first.awarded).toBe(true);
    expect(first.xpGained).toBe(25);
    const second = await awardXp({ userId, activityType: "lesson_complete", activityRef: "1", idempotencyKey: key });
    expect(second.awarded).toBe(false);
    expect(second.alreadyAwarded).toBe(true);
    expect(second.xpGained).toBe(0);
    const total = await ledgerXpTotal(userId);
    expect(total).toBe(25);
    await db.delete(xpLedger).where(eq(xpLedger.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
  });

  it("sums multiple awards", async () => {
    const db = (await getDb())!;
    const [user] = await db.insert(users).values({ openId: `xp2-${Date.now()}`, name: "XP User2", role: "user" }).returning();
    const userId = user.id;
    await awardXp({ userId, activityType: "lesson_complete", activityRef: "2", idempotencyKey: `t:${userId}:2`, amount: 10, category: "learning" });
    await awardXp({ userId, activityType: "lesson_complete", activityRef: "3", idempotencyKey: `t:${userId}:3`, amount: 5, category: "learning" });
    const total = await ledgerXpTotal(userId);
    expect(total).toBe(15);
    await db.delete(xpLedger).where(eq(xpLedger.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
  });
});