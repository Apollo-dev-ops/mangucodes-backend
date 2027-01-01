import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { users, profiles, xpLedger, rewardUnlocks } from "../drizzle/schema";
import { awardXp } from "../server/rewards";
import { globalLeaderboard, weeklyLeaderboard } from "../server/leaderboards";
import { unlockReward, equipReward, listUnlocks } from "../server/cosmetics";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(rewardUnlocks).where(inArray(rewardUnlocks.userId, userIds));
    await db.delete(xpLedger).where(inArray(xpLedger.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

async function makeUser(suffix: string) {
  const [user] = await db.insert(users).values({
    openId: `lb-${suffix}-${Date.now()}`,
    name: suffix,
    email: `${suffix}-${Date.now()}@example.com`,
    loginMethod: "email/password",
    emailVerified: true,
    role: "user",
  }).returning();
  userIds.push(user.id);
  await db.insert(profiles).values({ userId: user.id, displayName: suffix, username: `${suffix}${Date.now()}`, avatar: "bot", staffRole: "none" });
  return user;
}

describe("leaderboards and cosmetics", () => {
  it("ranks members by ledger xp", async () => {
    const u = await makeUser("lb1");
    await awardXp({ userId: u.id, activityType: "lesson_complete", activityRef: "1", amount: 25, category: "learning", idempotencyKey: `lb:${u.id}:1` });
    const page = await globalLeaderboard({ limit: 100 });
    expect(page.rows.some((r) => r.userId === u.id)).toBe(true);
    const row = page.rows.find((r) => r.userId === u.id)!;
    expect(row.xp).toBe(25);
  });

  it("weekly leaderboard includes recent awards", async () => {
    const u = await makeUser("lb2");
    await awardXp({ userId: u.id, activityType: "lesson_complete", activityRef: "2", amount: 25, category: "learning", idempotencyKey: `lb:${u.id}:2` });
    const page = await weeklyLeaderboard({ limit: 100 });
    expect(page.rows.some((r) => r.userId === u.id)).toBe(true);
  });

  it("cosmetic unlock and equip enforces ownership", async () => {
    const u = await makeUser("cos1");
    const unlock = await unlockReward(u.id, "frame_bronze", "frame");
    expect(unlock.unlocked).toBe(true);
    const equip = await equipReward(u.id, "frame_bronze");
    expect(equip.equipped).toBe(true);
    const unlocks = await listUnlocks(u.id);
    expect(unlocks.some((x) => x.rewardKey === "frame_bronze" && x.equipped)).toBe(true);
    await expect(equipReward(u.id + 999999, "frame_bronze")).rejects.toThrow();
  });
});
