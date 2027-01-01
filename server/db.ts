import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { scopedDatabase } from "./_core/userScope";

let _db: ReturnType<typeof drizzle> | null = null;
let _pool: Pool | null = null;

/**
 * Connections this process may open. The request transaction queue in
 * `_core/userScope.ts` keeps two of them free, so a burst of long requests
 * cannot take the whole pool.
 */
export const DB_POOL_MAX = Number(process.env.DB_POOL_MAX ?? 10);

/**
 * Phase 3: a statement may not hold a pooled connection forever. 30 seconds is
 * far above the slowest product query and far below the Railway request budget.
 * `DB_STATEMENT_TIMEOUT_MS=0` turns the limit off for a deliberate maintenance
 * task such as a large backfill.
 */
export const DB_STATEMENT_TIMEOUT_MS = Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 30_000);

function createPool() {
  const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) return null;
  const pool = new Pool({
    connectionString: url,
    max: DB_POOL_MAX,
    idleTimeoutMillis: 240_000,
    connectionTimeoutMillis: 15_000,
    // Shown in pg_stat_activity, so a slow query is easy to attribute.
    application_name: "mangucodes-api",
    ...(DB_STATEMENT_TIMEOUT_MS > 0 ? { statement_timeout: DB_STATEMENT_TIMEOUT_MS } : {}),
  });
  pool.on("error", (error) => {
    console.error("[Database] Pool error:", error instanceof Error ? error.message : error);
  });
  return pool;
}

/** Close the pool so a shutdown does not leave connections open. */
export async function closeDb(): Promise<void> {
  if (!_pool) return;
  const pool = _pool;
  _pool = null;
  _db = null;
  try {
    await pool.end();
  } catch (error) {
    console.error("[Database] Pool close failed:", error instanceof Error ? error.message : error);
  }
}

/**
 * A stable handle that resolves the live connection on every call.
 *
 * Code often keeps `const db = await getDb()` for the length of a function
 * and only later enters a transaction (a request scope, or a service window
 * for a public page). A handle captured before that scope would point at the
 * pool and run outside the transaction, without `app.user_id` or
 * `app.service`. This proxy forwards each call to the open transaction when
 * there is one, so a captured handle always runs where the caller expects.
 */
const routedDb = new Proxy({} as ReturnType<typeof drizzle>, {
  get(_target, prop) {
    const current = scopedDatabase() ?? _db;
    if (!current) return undefined;
    const value = Reflect.get(current, prop, current);
    return typeof value === "function" ? value.bind(current) : value;
  },
});

/**
 * Open one connection early so the first real request does not pay the
 * cold-start cost. Runs a cheap statement on the pool and logs the result.
 * Safe to call more than once; it reuses the existing pool.
 */
export async function warmUpDb(): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.execute(sql`select 1`);
    console.log("[Database] Pool warmed up");
  } catch (error) {
    console.warn("[Database] Pool warm-up failed", error instanceof Error ? error.message : error);
  }
}

export async function getDb() {
  const scoped = scopedDatabase();
  if (scoped) return scoped;
  if (!_db) {
    try {
      _pool = createPool();
      if (_pool) _db = drizzle(_pool);
    } catch {
      console.warn("[Database] Failed to connect");
      _db = null;
    }
  }
  return _db ? routedDb : null;
}

/** Run a read once, retrying a single time if the pooled connection was lost. */
export async function readWithRetry<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/closed state|connection lost|lost connection|ECONNRESET|ETIMEDOUT/i.test(message)) {
      return query();
    }
    throw error;
  }
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db
      .insert(users)
      .values(values)
      .onConflictDoUpdate({
        target: users.openId,
        set: updateSet,
      });
  } catch (error) {
    console.error("[Database] Failed to upsert user");
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}