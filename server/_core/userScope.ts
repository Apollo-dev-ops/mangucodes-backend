import { AsyncLocalStorage } from "node:async_hooks";
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { getDb } from "../db";

type Database = ReturnType<typeof drizzle>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Holds the transaction that carries `app.user_id` for one request. The RLS
 * owner policies read that setting, so every query of the request must run
 * inside this transaction. `getDb()` returns it while the store is active.
 */
type ScopeState = {
  db: Database;
  /** How many service windows are open right now on this transaction. */
  serviceDepth: number;
  /** True while `app.service` is set for this transaction. */
  serviceOn: boolean;
};

const userScope = new AsyncLocalStorage<ScopeState>();

/** The transaction of the current request, if one is open. */
export function scopedDatabase(): Database | undefined {
  return userScope.getStore()?.db;
}

/* ------------------------------------------------------------------ pool guard */

/**
 * Only this many request transactions may hold a pooled connection at the
 * same time. Two connections stay free for one-off queries, so a burst of
 * long requests cannot take every connection. A surplus request waits in this
 * queue and is rejected with SERVICE_UNAVAILABLE when the wait is too long.
 */
// Read the pool size here rather than importing it from `db.ts`: `db.ts`
// imports this module, so a circular import would leave that constant
// undefined at module evaluation time.
function poolMax(): number {
  const configured = Number(process.env.DB_POOL_MAX ?? 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 10;
}

const CONCURRENCY = Math.max(1, poolMax() - 2);
const WAIT_MS = Number(process.env.DB_TX_WAIT_MS ?? 10_000);

type Waiter = { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

let running = 0;
let peak = 0;
const waiters: Waiter[] = [];

function takeSlot(): Promise<void> {
  if (running < CONCURRENCY) {
    running += 1;
    peak = Math.max(peak, running);
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = waiters.findIndex((waiter) => waiter.timer === timer);
      if (index >= 0) waiters.splice(index, 1);
      reject(new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: "The database is busy. Try again in a moment.",
      }));
    }, WAIT_MS);
    timer.unref?.();
    waiters.push({ resolve, reject, timer });
  });
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) {
    clearTimeout(next.timer);
    next.resolve();
    return;
  }
  running -= 1;
}

/** Read-only view of the transaction queue, for tests and diagnostics. */
export function dbTransactionStats(): { running: number; peak: number; waiting: number; limit: number } {
  return { running, peak, waiting: waiters.length, limit: CONCURRENCY };
}

/** Test hook: forget the highest number of transactions seen so far. */
export function resetDbTransactionStats(): void {
  peak = running;
}

/**
 * Statements that run too long free their connection instead of holding it.
 * `idle_in_transaction_session_timeout` covers a request that hangs between
 * two statements, for example a slow third-party call inside a transaction.
 */
const STATEMENT_TIMEOUT_MS = Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 30_000);
const IDLE_TX_TIMEOUT_MS = Number(process.env.DB_IDLE_TX_TIMEOUT_MS ?? 120_000);

/* --------------------------------------------------------------- savepoint proxy */

/**
 * Wrap a transaction so a nested `db.transaction()` becomes a savepoint.
 * Drizzle otherwise sends a second BEGIN, whose matching COMMIT would end the
 * outer transaction early.
 */
function asSavepointScope(tx: Transaction): Database {
  let savepoint = 0;
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === "transaction") {
        return async (run: (inner: Transaction) => Promise<unknown>) => {
          savepoint += 1;
          const name = `app_savepoint_${savepoint}`;
          await target.execute(sql.raw(`savepoint ${name}`));
          try {
            const result = await run(target);
            await target.execute(sql.raw(`release savepoint ${name}`));
            return result;
          } catch (error) {
            await target.execute(sql.raw(`rollback to savepoint ${name}`));
            throw error;
          }
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as Database;
}

async function openScope(
  settings: Array<{ key: string; value: string }>,
  fn: () => Promise<unknown>,
): Promise<unknown> {
  const db = await getDb();
  if (!db || typeof db.transaction !== "function") return fn();
  await takeSlot();
  try {
    return await db.transaction(async (tx) => {
      const pairs = [
        ...settings,
        { key: "statement_timeout", value: String(STATEMENT_TIMEOUT_MS) },
        { key: "idle_in_transaction_session_timeout", value: String(IDLE_TX_TIMEOUT_MS) },
      ];
      // Every setting goes in one statement. A remote database costs about
      // 150 ms for each round trip, so three separate set_config calls would
      // add 450 ms to every request that opens a scope.
      const assignments = sql.join(
        pairs.map((pair) => sql`set_config(${pair.key}, ${pair.value}, true)`),
        sql`, `,
      );
      await tx.execute(sql`select ${assignments}`);
      return userScope.run(
        {
          db: asSavepointScope(tx),
          // A scope opened for service access already holds one open service
          // window. Without this count, the first nested withServiceAccess()
          // would drop to zero and turn the flag off for the outer caller.
          serviceDepth: settings.some((setting) => setting.key === "app.service") ? 1 : 0,
          serviceOn: settings.some((setting) => setting.key === "app.service"),
        },
        fn as () => Promise<unknown>,
      );
    });
  } finally {
    releaseSlot();
  }
}

/**
 * Run `fn` in a transaction that carries the signed-in user id for RLS.
 * Returns the result of `fn`. Without a usable database the callback still
 * runs, so a misconfigured environment behaves as it did before this wrapper.
 * A nested call joins the outer transaction instead of opening a new one.
 */
export async function withUserDb<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  if (userScope.getStore()) return fn();
  return (await openScope([{ key: "app.user_id", value: String(userId) }], fn)) as T;
}

/**
 * Run `fn` with the service flag set, for the few places that must read or
 * write rows of another user: the pre-sign-in session lookup, notifications
 * for another member, OAuth hand-offs that happen before the user is known,
 * public leaderboards and counts, and admin review queues.
 *
 * The flag only exists inside this transaction (or inside this savepoint of
 * the request transaction), so it cannot leak to another request. A nested
 * call opens no connection of its own.
 */
export async function withServiceAccess<T>(fn: () => Promise<T>): Promise<T> {
  const scope = userScope.getStore();
  if (!scope) {
    return (await openScope([{ key: "app.service", value: "on" }], fn)) as T;
  }
  // A savepoint would be the natural scope, but savepoints are a stack: two
  // service reads that run together in a `Promise.all` would interleave their
  // savepoint names and one rollback would remove the other's savepoint. Count
  // the open windows instead, and set the flag once, so concurrent reads of the
  // same request share it and it is cleared when the last one ends.
  scope.serviceDepth += 1;
  if (!scope.serviceOn) {
    await scope.db.execute(sql`select set_config('app.service', 'on', true)`);
    scope.serviceOn = true;
  }
  try {
    return await fn();
  } finally {
    scope.serviceDepth -= 1;
    if (scope.serviceDepth === 0 && scope.serviceOn) {
      scope.serviceOn = false;
      // A failed statement can leave the transaction aborted, and then this
      // statement fails too. The transaction is about to roll back anyway.
      await scope.db.execute(sql`select set_config('app.service', 'off', true)`).catch(() => {});
    }
  }
}
