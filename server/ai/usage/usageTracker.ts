/**
 * AI Usage Tracker
 *
 * Tracks daily token usage per user. Conversation deletion does not reset
 * daily usage. Multiple tabs/devices share the same counter via the database.
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";

type DailyUsage = { day: string; tokens: number; requests: number; reserved: number };

const memory = new Map<number, DailyUsage>();

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function empty(day: string): DailyUsage {
  return { day, tokens: 0, requests: 0, reserved: 0 };
}

async function getOrCreateRow(userId: number, day: string): Promise<DailyUsage> {
  const db = await getDb();
  if (!db) {
    const current = memory.get(userId);
    if (!current || current.day !== day) {
      const fresh = empty(day);
      memory.set(userId, fresh);
      return { ...fresh };
    }
    return { ...current };
  }
  try {
    await db.execute(sql`
      insert into ai_daily_usage ("userId", day)
      values (${userId}, ${day})
      on conflict ("userId", day) do nothing
    `);
    const result = (await db.execute(sql`
      select tokens, requests, reserved from ai_daily_usage
      where "userId" = ${userId} and day = ${day}
      limit 1
    `)) as { rows?: Record<string, unknown>[] };
    const row = result.rows?.[0];
    return {
      day,
      tokens: Number(row?.tokens ?? 0),
      requests: Number(row?.requests ?? 0),
      reserved: Number(row?.reserved ?? 0),
    };
  } catch {
    const current = memory.get(userId);
    if (!current || current.day !== day) {
      const fresh = empty(day);
      memory.set(userId, fresh);
      return { ...fresh };
    }
    return { ...current };
  }
}

export async function getDailyUsage(userId: number): Promise<{ day: string; tokens: number; requests: number; reserved: number }> {
  return getOrCreateRow(userId, dayKey());
}

export async function recordUsage(userId: number, tokens: number, requests = 1): Promise<void> {
  const day = dayKey();
  const db = await getDb();
  if (!db) {
    const u = await getOrCreateRow(userId, day);
    u.tokens += Math.max(0, tokens);
    u.requests += Math.max(0, requests);
    memory.set(userId, u);
    return;
  }
  try {
    await db.execute(sql`
      insert into ai_daily_usage ("userId", day, tokens, requests)
      values (${userId}, ${day}, ${Math.max(0, tokens)}, ${Math.max(0, requests)})
      on conflict ("userId", day) do update
        set tokens = ai_daily_usage.tokens + ${Math.max(0, tokens)},
            requests = ai_daily_usage.requests + ${Math.max(0, requests)},
            "updatedAt" = now()
    `);
  } catch {
    const u = await getOrCreateRow(userId, day);
    u.tokens += Math.max(0, tokens);
    u.requests += Math.max(0, requests);
    memory.set(userId, u);
  }
}

export async function reserveTokens(userId: number, amount: number): Promise<boolean> {
  const day = dayKey();
  const db = await getDb();
  if (!db) {
    const u = await getOrCreateRow(userId, day);
    u.reserved += Math.max(0, amount);
    memory.set(userId, u);
    return true;
  }
  try {
    await db.execute(sql`
      insert into ai_daily_usage ("userId", day, reserved)
      values (${userId}, ${day}, ${Math.max(0, amount)})
      on conflict ("userId", day) do update
        set reserved = ai_daily_usage.reserved + ${Math.max(0, amount)},
            "updatedAt" = now()
    `);
    return true;
  } catch {
    const u = await getOrCreateRow(userId, day);
    u.reserved += Math.max(0, amount);
    memory.set(userId, u);
    return true;
  }
}

export async function releaseReservation(userId: number, amount: number): Promise<void> {
  const day = dayKey();
  const db = await getDb();
  if (!db) {
    const u = await getOrCreateRow(userId, day);
    u.reserved = Math.max(0, u.reserved - Math.max(0, amount));
    memory.set(userId, u);
    return;
  }
  try {
    await db.execute(sql`
      update ai_daily_usage
         set reserved = greatest(0, reserved - ${Math.max(0, amount)}),
             "updatedAt" = now()
       where "userId" = ${userId} and day = ${day}
    `);
  } catch {
    const u = await getOrCreateRow(userId, day);
    u.reserved = Math.max(0, u.reserved - Math.max(0, amount));
    memory.set(userId, u);
  }
}

export async function reconcileReservation(userId: number, reserved: number, actual: number): Promise<void> {
  const day = dayKey();
  const db = await getDb();
  if (!db) {
    const u = await getOrCreateRow(userId, day);
    u.reserved = Math.max(0, u.reserved - Math.max(0, reserved));
    u.tokens += Math.max(0, actual);
    memory.set(userId, u);
    return;
  }
  try {
    await db.execute(sql`
      update ai_daily_usage
         set reserved = greatest(0, reserved - ${Math.max(0, reserved)}),
             tokens = tokens + ${Math.max(0, actual)},
             "updatedAt" = now()
       where "userId" = ${userId} and day = ${day}
    `);
  } catch {
    const u = await getOrCreateRow(userId, day);
    u.reserved = Math.max(0, u.reserved - Math.max(0, reserved));
    u.tokens += Math.max(0, actual);
    memory.set(userId, u);
  }
}

export async function cleanupOldUsage(days = 7): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  try {
    const result = (await db.execute(sql`delete from ai_daily_usage where day < ${cutoff} returning id`)) as { rowCount?: number };
    return result.rowCount ?? 0;
  } catch {
    return 0;
  }
}

export async function resetUsageForTests(): Promise<void> {
  memory.clear();
  const db = await getDb();
  if (db) {
    try {
      await db.execute(sql`delete from ai_daily_usage`);
      await db.execute(sql`delete from ai_reservations`);
    } catch {
      /* ignore */
    }
  }
}