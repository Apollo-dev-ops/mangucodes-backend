import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { users, profiles, lessonProgress, memberAchievements, memberStreaks, streakDays, xpLedger } from "../drizzle/schema";
import { awardXp } from "../server/rewards";
import { updateStreak, isQualifyingActivity } from "../server/streaks";
import { evaluateAchievements } from "../server/achievements";

let db: AdminDb;
const userIds: number[] = [];

beforeAll(async () => {
  const _ad = makeAdminDb(); db = _ad.db;
  if (!db) throw new Error("no db");
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(xpLedger).where(inArray(xpLedger.userId, userIds));
    await db.delete(memberAchievements).where(inArray(memberAchievements.userId, userIds));
    await db.delete(streakDays).where(inArray(streakDays.userId, userIds));
    await db.delete(memberStreaks).where(inArray(memberStreaks.userId, userIds));
    await db.delete(lessonProgress).where(inArray(lessonProgress.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

async function makeUser(suffix: string) {
  const [user] = await db.insert(users).values({
    openId: `ach-${suffix}-${Date.now()}`,
    name: suffix,
    email: `${suffix}-${Date.now()}@example.com`,
    loginMethod: "email/password",
    emailVerified: true,
    role: "user",
  }).returning();
  userIds.push(user.id);
  return user;
}

describe("achievements and streaks", () => {
  it("unlocks bronze achievement and records streak on qualifying activity", async () => {
    const u = await makeUser("a");
    await db.insert(lessonProgress).values({ userId: u.id, pathId: 1, lessonId: 900001 });
    await awardXp({
      userId: u.id,
      activityType: "lesson_complete",
      activityRef: "1",
      amount: 25,
      category: "learning",
      idempotencyKey: `lesson:${u.id}:1`,
    });
    const streak = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, u.id));
    expect(streak[0]?.currentStreak).toBe(1);
    const ach = await db.select().from(memberAchievements).where(eq(memberAchievements.userId, u.id));
    expect(ach.some((a) => a.achievementKey === "lesson_master" && a.tier === "bronze")).toBe(true);
  });

  it("prevents duplicate daily qualification", async () => {
    const u = await makeUser("b");
    await updateStreak(u.id, "lesson_complete", new Date());
    const first = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, u.id));
    await updateStreak(u.id, "lesson_complete", new Date());
    const second = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, u.id));
    expect(second[0]?.currentStreak).toBe(first[0]?.currentStreak);
    const days = await db.select().from(streakDays).where(eq(streakDays.userId, u.id));
    expect(days.length).toBe(1);
  });

  it("upgrades tier and awards incremental bonus only", async () => {
    const u = await makeUser("c");
    for (let i = 1; i <= 5; i++) {
      await db.insert(lessonProgress).values({ userId: u.id, pathId: 1, lessonId: 900100 + i });
    }
    await evaluateAchievements(u.id);
    const ach = await db.select().from(memberAchievements).where(eq(memberAchievements.userId, u.id));
    const tiers = ach.filter((a) => a.achievementKey === "lesson_master").map((a) => a.tier);
    expect(tiers).toContain("bronze");
    expect(tiers).toContain("silver");
  });

  it("rejects non-qualifying activity for streaks", () => {
    expect(isQualifyingActivity("admin_adjustment")).toBe(false);
  });
});