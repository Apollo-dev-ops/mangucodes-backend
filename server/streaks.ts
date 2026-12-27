import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { memberStreaks, streakDays } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";

const QUALIFYING = new Set([
  "lesson_complete",
  "problem_accepted",
  "project_created",
  "post_created",
  "answer_submitted",
  "accepted_answer",
]);

export function isQualifyingActivity(activityType: string): boolean {
  return QUALIFYING.has(activityType);
}

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export async function updateStreak(
  userId: number,
  activityType: string,
  now: Date = new Date(),
): Promise<{ currentStreak: number; longestStreak: number; qualified: boolean }> {
  if (!isQualifyingActivity(activityType)) {
    return { currentStreak: 0, longestStreak: 0, qualified: false };
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return withServiceAccess(async () => {
    const today = utcDay(now);
    // Record the qualifying day. Duplicate days are ignored.
    await db.insert(streakDays).values({ userId, day: today }).onConflictDoNothing();

    const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, userId)).limit(1);
    const state = rows[0];
    let current = state?.currentStreak ?? 0;
    let longest = state?.longestStreak ?? 0;
    const last = state?.lastQualifiedDate ? utcDay(state.lastQualifiedDate) : null;

    let qualified = false;
    if (!last || last.getTime() !== today.getTime()) {
      if (last && last.getTime() === addDays(today, -1).getTime()) {
        current += 1;
      } else {
        current = 1;
      }
      if (current > longest) longest = current;
      qualified = true;
      if (state) {
        await db
          .update(memberStreaks)
          .set({ currentStreak: current, longestStreak: longest, lastQualifiedDate: today, updatedAt: new Date() })
          .where(eq(memberStreaks.userId, userId));
      } else {
        await db.insert(memberStreaks).values({ userId, currentStreak: current, longestStreak: longest, lastQualifiedDate: today });
      }
    } else {
      current = state?.currentStreak ?? current;
      longest = state?.longestStreak ?? longest;
    }
    return { currentStreak: current, longestStreak: longest, qualified };
  });
}

export async function getStreak(userId: number): Promise<{ currentStreak: number; longestStreak: number; lastQualifiedDate: Date | null }> {
  const db = await getDb();
  if (!db) return { currentStreak: 0, longestStreak: 0, lastQualifiedDate: null };
  const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, userId)).limit(1);
  const s = rows[0];
  return {
    currentStreak: s?.currentStreak ?? 0,
    longestStreak: s?.longestStreak ?? 0,
    lastQualifiedDate: s?.lastQualifiedDate ?? null,
  };
}

export async function streakCalendar(userId: number, days = 90): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ day: streakDays.day }).from(streakDays).where(eq(streakDays.userId, userId));
  return rows.map((r) => r.day.toISOString().slice(0, 10));
}