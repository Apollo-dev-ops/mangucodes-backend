import { AsyncLocalStorage } from "node:async_hooks";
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
const userScope = new AsyncLocalStorage<Database>();

/** The transaction of the current request, if one is open. */
export function scopedDatabase(): Database | undefined {
  return userScope.getStore();
}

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

/**
 * Run `fn` in a transaction that carries the signed-in user id for RLS.
 * Returns the result of `fn`. Without a usable database the callback still
 * runs, so a misconfigured environment behaves as it did before this wrapper.
 * A nested call joins the outer transaction instead of opening a new one.
 */
export async function withUserDb<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  if (userScope.getStore()) return fn();
  const db = await getDb();
  if (!db || typeof db.transaction !== "function") return fn();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${String(userId)}, true)`);
    return userScope.run(asSavepointScope(tx), fn);
  });
}
