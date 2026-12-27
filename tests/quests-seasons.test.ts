import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { users, profiles, xpLedger, memberQuestProgress, quests, seasons, seasonalProgress } from "../drizzle/schema";
import { awardXp } from "../server/rewards";
import { ensureQuests, listQuestProgress, claimQuest } from "../server/quests";
import { createSeason, getActiveSeason, listSeasons } from "../server/seasons";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const seasonIds: number[] = [];

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  await ensureQuests();
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(memberQuestProgress).where(inArray(memberQuestProgress.userId, userIds));
    await db.delete(seasonalProgress).where(inArray(seasonalProgress.userId, userIds));
    await db.delete(xpLedger).where(inArray(xpLedger.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
  if (seasonIds.length) {
    await db.delete(seasons).where(inArray(seasons.id, seasonIds));
  }
});

async function makeUser(suffix: string) {
  const [user] = await db.insert(users).values({
    openId: `qs-${suffix}-${Date.now()}`,
    name: suffix,
    email: `${suffix}-${Date.now()}@example.com`,
    loginMethod: "email/password",
    emailVerified: true,
    role: "user",
  }).returning();
  userIds.push(user.id);
  return user;
}

describe("quests and seasons", () => {
  it("increments quest progress and claims idempotently", async () => {
    const u = await makeUser("q1");
    await awardXp({ userId: u.id, activityType: "lesson_complete", activityRef: "1", amount: 25, category: "learning", idempotencyKey: `l:${u.id}:1` });
    const progress = await listQuestProgress(u.id);
    const daily = progress.find((p: any) => p.quest.key === "daily_lesson")!;
    expect(daily.progress).toBe(1);
    expect(daily.completed).toBe(true);
    const claim1 = await claimQuest(u.id, daily.quest.id, daily.periodKey);
    expect(claim1.claimed).toBe(true);
    const claim2 = await claimQuest(u.id, daily.quest.id, daily.periodKey);
    expect(claim2.alreadyClaimed).toBe(true);
  });

  it("keeps seasonal xp separate from lifetime", async () => {
    const u = await makeUser("q2");
    const season = await createSeason({ key: `s-${Date.now()}`, name: "Test Season", startsAt: new Date(Date.now() - 100000), endsAt: new Date(Date.now() + 100000) });
    seasonIds.push(season.id);
    await awardXp({ userId: u.id, activityType: "lesson_complete", activityRef: "2", amount: 25, category: "learning", idempotencyKey: `l:${u.id}:2` });
    const active = await getActiveSeason(new Date());
    expect(active?.id).toBe(season.id);
    const rows = await db.select().from(seasonalProgress).where(eq(seasonalProgress.userId, u.id));
    expect(rows.length).toBe(1);
    expect(rows[0].xp).toBe(25);
  });

  it("historical season remains readable after expiry", async () => {
    const past = await createSeason({ key: `past-${Date.now()}`, name: "Past", startsAt: new Date(Date.now() - 200000), endsAt: new Date(Date.now() - 100000) });
    seasonIds.push(past.id);
    const active = await getActiveSeason(new Date());
    expect(active?.id).not.toBe(past.id);
    const all = await listSeasons();
    expect(all.some((s: any) => s.id === past.id)).toBe(true);
  });
});