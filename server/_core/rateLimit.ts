import { sql } from "drizzle-orm";

import { getDb } from "../db";

/**
 * P3-03 / H4: rate limits that survive a restart and hold across instances.
 *
 * The counter lives in the shared database: one row per key and window. Two
 * server processes increment the same row, and a restart loses nothing.
 *
 * When the shared table cannot be read, the limiter falls back to a per-process
 * counter. That fallback is logged at most once a minute, counted in
 * `getRateLimitStats()`, and an authentication-sensitive caller can ask to fail
 * closed instead (production only). A database outage must not become unlimited
 * sign-in attempts.
 */
export type RateLimitResult = {
  ok: boolean;
  retryAfterMs: number;
  /** True when the shared counter was unavailable and a local answer was used. */
  degraded?: boolean;
};

export type RateLimitOptions = {
  /** Refuse the attempt when the shared counter is unavailable (production only). */
  failClosed?: boolean;
};

export type RateLimitStats = {
  attempts: number;
  fallbacks: number;
  failClosed: number;
  lastReason: "missing-table" | "database-error" | "no-database" | null;
  lastFailureAt: number;
};

const CLEANUP_INTERVAL_MS = 60_000;
const KEEP_ROWS_MS = 24 * 60 * 60 * 1000;
const LOG_INTERVAL_MS = 60_000;
let lastCleanup = 0;
let lastLogAt = 0;

const local = new Map<string, { count: number; resetAt: number }>();

type QueryResult = { rows?: { count: number }[] };
type RateLimitDb = { execute: (query: unknown) => Promise<unknown> };

const stats: RateLimitStats = {
  attempts: 0,
  fallbacks: 0,
  failClosed: 0,
  lastReason: null,
  lastFailureAt: 0,
};

let dbProvider: () => Promise<RateLimitDb | null> = async () => (await getDb()) as unknown as RateLimitDb | null;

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

/** PostgreSQL `undefined_table`: the shared table has not been migrated yet. */
export function isMissingTableError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "42P01";
}

function logFallbackOnce(reason: string): void {
  const now = Date.now();
  if (now - lastLogAt < LOG_INTERVAL_MS) return;
  lastLogAt = now;
  console.warn(
    `[rateLimit] shared counter unavailable (${reason}); using the per-process fallback. ` +
      `fallbacks=${stats.fallbacks} failClosed=${stats.failClosed}`,
  );
}

function degraded(reason: RateLimitStats["lastReason"], key: string, max: number, windowMs: number, failClosed: boolean): RateLimitResult {
  stats.fallbacks += 1;
  stats.lastReason = reason;
  stats.lastFailureAt = Date.now();
  logFallbackOnce(reason ?? "unknown");
  if (failClosed && process.env.NODE_ENV === "production") {
    stats.failClosed += 1;
    return { ok: false, retryAfterMs: windowMs, degraded: true };
  }
  return { ...localHit(key, max, windowMs), degraded: true };
}

/** Count one attempt in the current window and say whether it is allowed. */
export async function recordAttempt(
  key: string,
  max: number,
  windowMs: number,
  options: RateLimitOptions = {},
): Promise<RateLimitResult> {
  stats.attempts += 1;
  let db: RateLimitDb | null = null;
  try {
    db = await dbProvider();
  } catch {
    db = null;
  }
  if (!db) return degraded("no-database", key, max, windowMs, options.failClosed === true);

  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  try {
    const result = (await db.execute(sql`
      insert into rate_limit_counters ("key", "windowStart", "count")
      values (${key.slice(0, 200)}, ${windowStart}, 1)
      on conflict ("key", "windowStart") do update set "count" = rate_limit_counters."count" + 1
      returning "count"
    `)) as QueryResult;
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
  } catch (error) {
    // A missing table and a transient failure are both counted, but they are
    // reported apart so an unapplied migration is visible in the log.
    return degraded(
      isMissingTableError(error) ? "missing-table" : "database-error",
      key,
      max,
      windowMs,
      options.failClosed === true,
    );
  }
}

/** Current counters for logs and tests. */
export function getRateLimitStats(): RateLimitStats {
  return { ...stats };
}

/** Test hook: clears the fallback counters, the log throttle and the provider. */
export function resetLocalLimits(): void {
  local.clear();
  resetRateLimitStateForTests();
}

/** Test hook: clear statistics and the log throttle without touching the counters. */
export function resetRateLimitStateForTests(): void {
  stats.attempts = 0;
  stats.fallbacks = 0;
  stats.failClosed = 0;
  stats.lastReason = null;
  stats.lastFailureAt = 0;
  lastLogAt = 0;
  lastCleanup = 0;
}

/** Test hook: delete every counter row whose key equals or starts with `prefix`.
 *  Lets a test start from a clean slate against the shared database. */
export async function clearRateLimitCounters(prefix: string): Promise<void> {
  let db: RateLimitDb | null = null;
  try {
    db = await dbProvider();
  } catch {
    db = null;
  }
  if (!db) return;
  try {
    await db.execute(sql`delete from rate_limit_counters where "key" = ${prefix} or "key" like ${prefix + "%"}`);
  } catch {
    // Ignore: the table may not exist in this environment.
  }
}

/** Test hook: replace the database handle (for example with a failing one). */
export function setRateLimitDbProviderForTests(provider: () => Promise<RateLimitDb | null>): void {
  dbProvider = provider;
}

/** Test hook: restore the real database handle. */
export function restoreRateLimitDbProvider(): void {
  dbProvider = async () => (await getDb()) as unknown as RateLimitDb | null;
}
