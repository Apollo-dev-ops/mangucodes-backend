import { desc, eq, sql, gte, and } from "drizzle-orm";
import { getDb } from "./db";
import { profiles, xpLedger } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";

export type LeaderboardRow = {
  userId: number;
  displayName: string;
  username: string;
  avatar: string;
  staffRole: string;
  xp: number;
  rank: number;
};

export type LeaderboardPage = {
  rows: LeaderboardRow[];
  total: number;
  limit: number;
  offset: number;
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function clampLimit(limit?: number): number {
  const n = typeof limit === "number" && Number.isFinite(limit) ? limit : DEFAULT_LIMIT;
  return Math.min(Math.max(1, Math.floor(n)), MAX_LIMIT);
}

function clampOffset(offset?: number): number {
  const n = typeof offset === "number" && Number.isFinite(offset) ? offset : 0;
  return Math.max(0, Math.floor(n));
}

async function hydrateProfiles(userIds: number[]): Promise<Map<number, { displayName: string; username: string; avatar: string; staffRole: string; isPrivate: boolean }>> {
  const db = await getDb();
  if (!db || userIds.length === 0) return new Map();
  const rows = await db.select().from(profiles);
  const map = new Map<number, { displayName: string; username: string; avatar: string; staffRole: string; isPrivate: boolean }>();
  for (const r of rows) {
    if (userIds.includes(r.userId)) {
      map.set(r.userId, { displayName: r.displayName, username: r.username, avatar: r.avatar, staffRole: r.staffRole, isPrivate: r.isPrivate });
    }
  }
  return map;
}

export async function globalLeaderboard(opts?: { limit?: number; offset?: number }): Promise<LeaderboardPage> {
  const db = await getDb();
  if (!db) return { rows: [], total: 0, limit: clampLimit(opts?.limit), offset: clampOffset(opts?.offset) };
  const limit = clampLimit(opts?.limit);
  const offset = clampOffset(opts?.offset);
  const aggregates = await withServiceAccess(() =>
    db
      .select({ userId: xpLedger.userId, xp: sql<number>`coalesce(sum(${xpLedger.amount}), 0)` })
      .from(xpLedger)
      .groupBy(xpLedger.userId)
      .orderBy(sql`coalesce(sum(${xpLedger.amount}), 0) desc`, xpLedger.userId)
  );
  const total = aggregates.length;
  const page = aggregates.slice(offset, offset + limit);
  const profileMap = await hydrateProfiles(page.map((a) => a.userId));
  const rows: LeaderboardRow[] = page
    .filter((a) => {
      const p = profileMap.get(a.userId);
      return !p || p.isPrivate !== true;
    })
    .map((a, i) => {
      const p = profileMap.get(a.userId);
      return {
        userId: a.userId,
        displayName: p?.displayName ?? `Member ${a.userId}`,
        username: p?.username ?? String(a.userId),
        avatar: p?.avatar ?? "bot",
        staffRole: p?.staffRole ?? "none",
        xp: Number(a.xp),
        rank: offset + i + 1,
      };
    });
  // re-rank after privacy filter to keep contiguous ranks
  rows.forEach((r, i) => { r.rank = offset + i + 1; });
  return { rows, total, limit, offset };
}

export async function weeklyLeaderboard(opts?: { limit?: number; offset?: number; now?: Date }): Promise<LeaderboardPage> {
  const db = await getDb();
  const limit = clampLimit(opts?.limit);
  const offset = clampOffset(opts?.offset);
  if (!db) return { rows: [], total: 0, limit, offset };
  const now = opts?.now ?? new Date();
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const aggregates = await withServiceAccess(() =>
    db
      .select({ userId: xpLedger.userId, xp: sql<number>`coalesce(sum(${xpLedger.amount}), 0)` })
      .from(xpLedger)
      .where(gte(xpLedger.createdAt, since))
      .groupBy(xpLedger.userId)
      .orderBy(sql`coalesce(sum(${xpLedger.amount}), 0) desc`, xpLedger.userId)
  );
  const total = aggregates.length;
  const page = aggregates.slice(offset, offset + limit);
  const profileMap = await hydrateProfiles(page.map((a) => a.userId));
  const rows: LeaderboardRow[] = page
    .filter((a) => {
      const p = profileMap.get(a.userId);
      return !p || p.isPrivate !== true;
    })
    .map((a, i) => {
      const p = profileMap.get(a.userId);
      return {
        userId: a.userId,
        displayName: p?.displayName ?? `Member ${a.userId}`,
        username: p?.username ?? String(a.userId),
        avatar: p?.avatar ?? "bot",
        staffRole: p?.staffRole ?? "none",
        xp: Number(a.xp),
        rank: offset + i + 1,
      };
    });
  rows.forEach((r, i) => { r.rank = offset + i + 1; });
  return { rows, total, limit, offset };
}

export async function communityLeaderboard(opts?: { period?: "week" | "all"; limit?: number; offset?: number }) {
  // Delegates to existing community logic is not here; kept for API parity.
  return null;
}
