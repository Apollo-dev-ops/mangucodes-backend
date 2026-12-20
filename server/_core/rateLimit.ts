import { sql } from "drizzle-orm";

import { getDb } from "../db";

/**
 * P3-03: rate limits that survive a restart and hold across instances.
 *
 * The counter lives in the shared database: one row per key and window. Two
 * server processes increment the same row, and a restart loses nothing. If the
 * database is not reachable, the limiter falls back to a per-process counter,
 * so a database problem never removes the limit completely.
 */
export type RateLimitResult = { ok: boolean; retryAfterMs: number };

const CLEANUP_INTERVAL_MS = 60_000;
const KEEP_ROWS_MS = 24 * 60 * 60 * 1000;
let lastCleanup = 0;

const local = new Map<string, { count: number; resetAt: number }>();

function localHit(key: string, max: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  if (local.size > 5000) {
    for (const [storedKey, entry] of local) if (entry.resetAt <= now) local.delete(storedKey);
  }
  const entry = local.get(key);
  if (!entry || entry.resetAt <= now) {
    local.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterMs: windowMs };
  }
  entry.count += 1;
  return { ok: entry.count <= max, retryAfterMs: Math.max(0, entry.resetAt - now) };
}

/** Count one attempt in the current window and say whether it is allowed. */
export async function recordAttempt(key: string, max: number, windowMs: number): Promise<RateLimitResult> {
  const db = await getDb().catch(() => null);
  if (!db) return localHit(key, max, windowMs);
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  try {
    const result = (await db.execute(sql`
      insert into rate_limit_counters ("key", "windowStart", "count")
      values (${key.slice(0, 200)}, ${windowStart}, 1)
      on conflict ("key", "windowStart") do update set "count" = rate_limit_counters."count" + 1
      returning "count"
    `)) as unknown as { rows?: { count: number }[] };
    const count = Number(result.rows?.[0]?.count ?? 1);
    if (Date.now() - lastCleanup > CLEANUP_INTERVAL_MS) {
      lastCleanup = Date.now();
      void db
        .execute(sql`delete from rate_limit_counters where "windowStart" < ${new Date(Date.now() - KEEP_ROWS_MS)}`)
        .catch(() => {});
    }
    return {
      ok: count <= max,
      retryAfterMs: Math.max(0, windowStart.getTime() + windowMs - Date.now()),
    };
  } catch {
    // Missing table or a database error: keep limiting in this process.
    return localHit(key, max, windowMs);
  }
}

/** Test hook: clears the fallback counters. */
export function resetLocalLimits(): void {
  local.clear();
}
