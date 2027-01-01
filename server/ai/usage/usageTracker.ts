/**
 * AI Usage Tracker
 *
 * Tracks daily token usage per user. Conversation deletion does not reset
 * daily usage. Multiple tabs/devices share the same counter via the database.
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { DAILY_TOKEN_ALLOWANCE } from "./allowanceConfig";

type DailyUsage = { day: string; tokens: number; requests: number; reserved: number };

const memory = new Map<number, DailyUsage>();

export function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function empty(day: string): DailyUsage {
  return { day, tokens: 0, requests: 0, reserved: 0 };
}

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Run one usage statement in its own savepoint while a request transaction is
 * open. A refused statement then rolls back to the savepoint, so the rest of
 * the request still works. Without the savepoint the refusal aborts the whole
 * transaction and every later query in the request fails too.
 * Returns null when the write did not stick, so the caller uses memory.
 */
async function inSavepoint<T>(work: (tx: Tx) => Promise<T>): Promise<T | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    return await db.transaction(async (tx) => work(tx));
  } catch {
    return null;
  }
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
  const stored = await inSavepoint(async (tx) => {
    await tx.execute(sql`
      insert into ai_daily_usage ("userId", day)
      values (${userId}, ${day})
      on conflict ("userId", day) do nothing
    `);
    const result = (await tx.execute(sql`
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
  });
  if (stored) return stored;
  const current = memory.get(userId);
  if (!current || current.day !== day) {
    const fresh = empty(day);
    memory.set(userId, fresh);
    return { ...fresh };
  }
  return { ...current };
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
  const done = await inSavepoint(async (tx) => {
    await tx.execute(sql`
      insert into ai_daily_usage ("userId", day, tokens, requests)
      values (${userId}, ${day}, ${Math.max(0, tokens)}, ${Math.max(0, requests)})
      on conflict ("userId", day) do update
        set tokens = ai_daily_usage.tokens + ${Math.max(0, tokens)},
            requests = ai_daily_usage.requests + ${Math.max(0, requests)},
            "updatedAt" = now()
    `);
    return true;
  });
  if (!done) {
    const u = await getOrCreateRow(userId, day);
    u.tokens += Math.max(0, tokens);
    u.requests += Math.max(0, requests);
    memory.set(userId, u);
  }
}

export async function reserveTokens(userId: number, amount: number): Promise<boolean> {
  const amt = Math.max(0, amount);
  const day = dayKey();
  const db = await getDb();
  if (!db) {
    const u = await getOrCreateRow(userId, day);
    if (u.tokens + u.reserved + amt > DAILY_TOKEN_ALLOWANCE) return false;
    u.reserved += amt;
    memory.set(userId, u);
    return true;
  }
  const current = await getOrCreateRow(userId, day);
  if (current.tokens + current.reserved + amt > DAILY_TOKEN_ALLOWANCE) return false;
  const done = await inSavepoint(async (tx) => {
    await tx.execute(sql`
      insert into ai_daily_usage ("userId", day, reserved)
      values (${userId}, ${day}, ${amt})
      on conflict ("userId", day) do update
        set reserved = ai_daily_usage.reserved + ${amt},
            "updatedAt" = now()
    `);
    return true;
  });
  if (!done) {
    const u = await getOrCreateRow(userId, day);
    if (u.tokens + u.reserved + amt > DAILY_TOKEN_ALLOWANCE) return false;
    u.reserved += amt;
    memory.set(userId, u);
  }
  return true;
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
  const done = await inSavepoint(async (tx) => {
    await tx.execute(sql`
      update ai_daily_usage
         set reserved = greatest(0, reserved - ${Math.max(0, amount)}),
             "updatedAt" = now()
       where "userId" = ${userId} and day = ${day}
    `);
    return true;
  });
  if (!done) {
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
  const done = await inSavepoint(async (tx) => {
    await tx.execute(sql`
      update ai_daily_usage
         set reserved = greatest(0, reserved - ${Math.max(0, reserved)}),
             tokens = tokens + ${Math.max(0, actual)},
             "updatedAt" = now()
       where "userId" = ${userId} and day = ${day}
    `);
    return true;
  });
  if (!done) {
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