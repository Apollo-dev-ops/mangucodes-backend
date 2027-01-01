import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { memberStreaks, streakDays } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";
import { resolveTimezone } from "./reminders";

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

/** Compute the UTC midnight that represents the calendar day of `date` in `tz`. */
export function localDay(date: Date, timezone?: string | null): Date {
  const tz = resolveTimezone(timezone);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  const y = Number(get("year"));
  const m = Number(get("month")) - 1;
  const d = Number(get("day"));
  return new Date(Date.UTC(y, m, d));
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
  timezone?: string | null,
): Promise<{ currentStreak: number; longestStreak: number; qualified: boolean; timezone: string }> {
  if (!isQualifyingActivity(activityType)) {
    return { currentStreak: 0, longestStreak: 0, qualified: false, timezone: resolveTimezone(timezone) };
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return withServiceAccess(async () => {
    const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, userId)).limit(1);
    const state = rows[0];
    const tz = resolveTimezone(timezone ?? state?.timezone);
    const today = localDay(now, tz);

    // Record the qualifying day. Duplicate days are ignored.
    await db.insert(streakDays).values({ userId, day: today }).onConflictDoNothing();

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
      // Notify on new streak day (fire-and-forget, never breaks award).
      try {
        const { notifyUser } = await import("./notifications");
        void notifyUser({ userId, title: `Streak: ${current} day${current === 1 ? "" : "s"}`, body: `You are on a ${current}-day streak. Keep it going.`, kind: "system", link: "/progress" });
      } catch {}
      if (state) {
        await db
          .update(memberStreaks)
          .set({ currentStreak: current, longestStreak: longest, lastQualifiedDate: today, timezone: tz, updatedAt: new Date() })
          .where(eq(memberStreaks.userId, userId));
      } else {
        await db.insert(memberStreaks).values({ userId, currentStreak: current, longestStreak: longest, lastQualifiedDate: today, timezone: tz });
      }
    } else {
      current = state?.currentStreak ?? current;
      longest = state?.longestStreak ?? longest;
      // Keep timezone in sync even on duplicate day.
      if (state && state.timezone !== tz) {
        await db.update(memberStreaks).set({ timezone: tz, updatedAt: new Date() }).where(eq(memberStreaks.userId, userId));
      }
    }
    return { currentStreak: current, longestStreak: longest, qualified, timezone: tz };
  });
}

export async function getStreak(userId: number): Promise<{ currentStreak: number; longestStreak: number; lastQualifiedDate: Date | null; timezone: string }> {
  const db = await getDb();
  if (!db) return { currentStreak: 0, longestStreak: 0, lastQualifiedDate: null, timezone: "UTC" };
  return withServiceAccess(async () => {
    const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, userId)).limit(1);
    const s = rows[0];
    return {
      currentStreak: s?.currentStreak ?? 0,
      longestStreak: s?.longestStreak ?? 0,
      lastQualifiedDate: s?.lastQualifiedDate ?? null,
      timezone: s?.timezone ?? "UTC",
    };
  });
}

export async function setStreakTimezone(userId: number, timezone: string): Promise<string> {
  const tz = resolveTimezone(timezone);
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return withServiceAccess(async () => {
    const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, userId)).limit(1);
    if (rows[0]) {
      await db.update(memberStreaks).set({ timezone: tz, updatedAt: new Date() }).where(eq(memberStreaks.userId, userId));
    } else {
      await db.insert(memberStreaks).values({ userId, currentStreak: 0, longestStreak: 0, timezone: tz });
    }
    return tz;
  });
}

export async function streakCalendar(userId: number, days = 90, timezone?: string | null): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  return withServiceAccess(async () => {
    const rows = await db.select({ day: streakDays.day }).from(streakDays).where(eq(streakDays.userId, userId));
    return rows.map((r) => r.day.toISOString().slice(0, 10));
  });
}