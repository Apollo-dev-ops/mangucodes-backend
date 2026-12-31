import { eq, and, sql } from "drizzle-orm";
import { getDb } from "./db";
import { quests, memberQuestProgress } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";
import { awardXp } from "./rewards";
import { localDay } from "./streaks";
import { getActiveSeason, addSeasonalXp } from "./seasons";
import { resolveTimezone } from "./reminders";

export type QuestDef = {
  key: string;
  title: string;
  description: string;
  cadence: "daily" | "weekly" | "seasonal";
  activityType: string;
  targetCount: number;
  rewardXp: number;
};

export const QUEST_DEFS: QuestDef[] = [
  { key: "daily_lesson", title: "Daily Lesson", description: "Complete 1 lesson today.", cadence: "daily", activityType: "lesson_complete", targetCount: 1, rewardXp: 10 },
  { key: "daily_problem", title: "Daily Problem", description: "Solve 1 problem today.", cadence: "daily", activityType: "problem_accepted", targetCount: 1, rewardXp: 15 },
  { key: "weekly_posts", title: "Weekly Voice", description: "Create 3 posts this week.", cadence: "weekly", activityType: "post_created", targetCount: 3, rewardXp: 50 },
  { key: "weekly_answers", title: "Weekly Helper", description: "Submit 5 answers this week.", cadence: "weekly", activityType: "answer_submitted", targetCount: 5, rewardXp: 40 },
];

function periodKeyFor(cadence: string, now: Date, tz: string, seasonKey?: string): string {
  if (cadence === "daily") {
    return localDay(now, tz).toISOString().slice(0, 10);
  }
  if (cadence === "weekly") {
    const d = localDay(now, tz);
    const day = d.getUTCDay(); // 0 Sun .. 6 Sat
    const diff = (day + 6) % 7; // days since Monday
    const monday = new Date(d);
    monday.setUTCDate(monday.getUTCDate() - diff);
    return monday.toISOString().slice(0, 10);
  }
  // seasonal
  return seasonKey ?? "season";
}

export async function ensureQuests(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  for (const def of QUEST_DEFS) {
    const existing = await db.select().from(quests).where(eq(quests.key, def.key)).limit(1);
    if (existing[0]) continue;
    await db.insert(quests).values({
      key: def.key,
      title: def.title,
      description: def.description,
      cadence: def.cadence,
      activityType: def.activityType,
      targetCount: def.targetCount,
      rewardXp: def.rewardXp,
      active: true,
    });
  }
}

export async function getActiveQuests() {
  const db = await getDb();
  if (!db) return [];
  await ensureQuests();
  const now = new Date();
  const rows = await db.select().from(quests).where(eq(quests.active, true));
  return rows.filter((q) => {
    if (q.startsAt && now < q.startsAt) return false;
    if (q.endsAt && now > q.endsAt) return false;
    return true;
  });
}

export async function incrementQuestProgress(
  userId: number,
  activityType: string,
  now: Date = new Date(),
  timezone?: string | null,
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tz = resolveTimezone(timezone);
  await ensureQuests();
  const active = await getActiveQuests();
  const matching = active.filter((q) => q.activityType === activityType);
  if (matching.length === 0) return;
  const season = await getActiveSeason(now);
  await withServiceAccess(async () => {
    for (const q of matching) {
      const pk = periodKeyFor(q.cadence, now, tz, season ? String(season.id) : undefined);
      const rows = await db
        .select()
        .from(memberQuestProgress)
        .where(and(eq(memberQuestProgress.userId, userId), eq(memberQuestProgress.questId, q.id), eq(memberQuestProgress.periodKey, pk)))
        .limit(1);
      if (rows[0]) {
        const prog = rows[0].progress + 1;
        const completed = prog >= q.targetCount;
        await db
          .update(memberQuestProgress)
          .set({ progress: prog, completed: completed || rows[0].completed, updatedAt: new Date() })
          .where(eq(memberQuestProgress.id, rows[0].id));
      } else {
        const prog = 1;
        const completed = prog >= q.targetCount;
        await db.insert(memberQuestProgress).values({
          userId,
          questId: q.id,
          periodKey: pk,
          progress: prog,
          completed,
        });
      }
    }
  });
}

export async function listQuestProgress(userId: number, now: Date = new Date(), timezone?: string | null) {
  const db = await getDb();
  if (!db) return [];
  const tz = resolveTimezone(timezone);
  await ensureQuests();
  const active = await getActiveQuests();
  const season = await getActiveSeason(now);
  const result: { quest: (typeof active)[number]; periodKey: string; progress: number; completed: boolean; claimed: boolean }[] = [];
  await withServiceAccess(async () => {
    for (const q of active) {
      const pk = periodKeyFor(q.cadence, now, tz, season ? String(season.id) : undefined);
      const rows = await db
        .select()
        .from(memberQuestProgress)
        .where(and(eq(memberQuestProgress.userId, userId), eq(memberQuestProgress.questId, q.id), eq(memberQuestProgress.periodKey, pk)))
        .limit(1);
      const p = rows[0];
      result.push({
        quest: q,
        periodKey: pk,
        progress: p?.progress ?? 0,
        completed: p?.completed ?? false,
        claimed: p?.claimed ?? false,
      });
    }
  });
  return result;
}

export async function claimQuest(
  userId: number,
  questId: number,
  periodKey: string,
  now: Date = new Date(),
  timezone?: string | null,
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const tz = resolveTimezone(timezone);
  await ensureQuests();
  const qRows = await db.select().from(quests).where(eq(quests.id, questId)).limit(1);
  const q = qRows[0];
  if (!q) throw new Error("Quest not found");
  const pRows = await withServiceAccess(async () => await db
    .select()
    .from(memberQuestProgress)
    .where(and(eq(memberQuestProgress.userId, userId), eq(memberQuestProgress.questId, questId), eq(memberQuestProgress.periodKey, periodKey)))
    .limit(1));
  const p = pRows[0];
  if (!p || !p.completed) throw new Error("Quest not completed");
  if (p.claimed) return { claimed: false, alreadyClaimed: true, xp: 0 };

  const idempotencyKey = `quest_claim:${userId}:${questId}:${periodKey}`;
  const result = await awardXp({
    userId,
    activityType: "quest_claim",
    activityRef: `${q.key}:${periodKey}`,
    amount: q.rewardXp,
    category: "quest",
    idempotencyKey,
    timezone: tz,
  });
  if (result.alreadyAwarded) {
    // mark claimed anyway
  }
  // seasonal xp
  if (result.awarded) {
    const season = await getActiveSeason(now);
    if (season) await addSeasonalXp(userId, season.id, result.xpGained);
  }
  await withServiceAccess(async () => await db
    .update(memberQuestProgress)
    .set({ claimed: true, claimedAt: now, claimIdempotencyKey: idempotencyKey, updatedAt: new Date() })
    .where(eq(memberQuestProgress.id, p.id)));
  try {
    const { notifyUser } = await import("./notifications");
    void notifyUser({ userId, title: `Quest complete: ${q.title}`, body: `You earned ${result.xpGained} XP.`, kind: "system", link: "/progress" });
  } catch {}
  return { claimed: true, alreadyClaimed: false, xp: result.xpGained };
}
