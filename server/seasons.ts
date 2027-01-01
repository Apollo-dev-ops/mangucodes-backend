import { eq, sql, and } from "drizzle-orm";
import { getDb } from "./db";
import { seasons, seasonalProgress } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";

export async function listSeasons() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(seasons).orderBy(seasons.startsAt);
}

export async function getActiveSeason(now: Date = new Date()) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(seasons)
    .where(and(sql`${seasons.startsAt} <= ${now}`, sql`${seasons.endsAt} >= ${now}`, eq(seasons.active, true)));
  return rows[0] ?? null;
}

export async function getSeason(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(seasons).where(eq(seasons.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function createSeason(input: { key: string; name: string; startsAt: Date; endsAt: Date; active?: boolean }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const inserted = await db
    .insert(seasons)
    .values({ key: input.key, name: input.name, startsAt: input.startsAt, endsAt: input.endsAt, active: input.active ?? true })
    .returning();
  return inserted[0];
}

export async function getSeasonalProgress(userId: number, seasonId: number) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await withServiceAccess(async () => await db.select().from(seasonalProgress).where(and(eq(seasonalProgress.userId, userId), eq(seasonalProgress.seasonId, seasonId))).limit(1));
  return rows[0]?.xp ?? 0;
}

export async function addSeasonalXp(userId: number, seasonId: number, amount: number) {
  const db = await getDb();
  if (!db) return;
  await withServiceAccess(async () => {
    const rows = await db.select().from(seasonalProgress).where(and(eq(seasonalProgress.userId, userId), eq(seasonalProgress.seasonId, seasonId))).limit(1);
    if (rows[0]) {
      await db
        .update(seasonalProgress)
        .set({ xp: rows[0].xp + amount, updatedAt: new Date() })
        .where(and(eq(seasonalProgress.userId, userId), eq(seasonalProgress.seasonId, seasonId)));
    } else {
      await db.insert(seasonalProgress).values({ userId, seasonId, xp: amount });
    }
  });
}

export async function seasonalLeaderboard(seasonId: number, limit = 50) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(seasonalProgress)
    .where(eq(seasonalProgress.seasonId, seasonId))
    .orderBy(sql`${seasonalProgress.xp} desc`)
    .limit(limit);
}
