/**
 * Global-Level Resource Governor
 *
 * Enforces global total requests, concurrency, queue size, and resource budgets.
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";

export type GlobalLimits = {
  maxRequests: number;
  maxConcurrency: number;
  maxQueueSize: number;
};

const DEFAULT_LIMITS: GlobalLimits = {
  maxRequests: 10_000,
  maxConcurrency: 50,
  maxQueueSize: 100,
};

export type GlobalGovernorResult = { ok: boolean; reason?: string };

type State = { requests: number; concurrency: number; queueSize: number };
const memory: State = { requests: 0, concurrency: 0, queueSize: 0 };

async function ensureRow(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`insert into ai_global_state (id) values (1) on conflict (id) do nothing`);
  } catch {
    /* ignore */
  }
}

async function readState(): Promise<State> {
  const db = await getDb();
  if (!db) return { ...memory };
  try {
    await ensureRow();
    const result = (await db.execute(sql`
      select requests, concurrency, "queueSize" from ai_global_state where id = 1 limit 1
    `)) as { rows?: Record<string, unknown>[] };
    const row = result.rows?.[0];
    if (!row) return { ...memory };
    return {
      requests: Number(row.requests ?? 0),
      concurrency: Number(row.concurrency ?? 0),
      queueSize: Number(row.queueSize ?? 0),
    };
  } catch {
    return { ...memory };
  }
}

export async function checkGlobalLimits(limits: GlobalLimits = DEFAULT_LIMITS): Promise<GlobalGovernorResult> {
  const s = await readState();
  if (s.concurrency >= limits.maxConcurrency) return { ok: false, reason: "global_concurrency" };
  if (s.queueSize >= limits.maxQueueSize) return { ok: false, reason: "global_queue" };
  return { ok: true };
}

export async function acquireGlobalSlot(): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.requests += 1;
    memory.concurrency += 1;
    return;
  }
  try {
    await ensureRow();
    await db.execute(sql`
      update ai_global_state
         set requests = requests + 1,
             concurrency = concurrency + 1,
             "updatedAt" = now()
       where id = 1
    `);
  } catch {
    memory.requests += 1;
    memory.concurrency += 1;
  }
}

export async function releaseGlobalSlot(): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.concurrency = Math.max(0, memory.concurrency - 1);
    return;
  }
  try {
    await ensureRow();
    await db.execute(sql`
      update ai_global_state
         set concurrency = greatest(0, concurrency - 1),
             "updatedAt" = now()
       where id = 1
    `);
  } catch {
    memory.concurrency = Math.max(0, memory.concurrency - 1);
  }
}

export async function enqueueGlobal(): Promise<boolean> {
  const db = await getDb();
  if (!db) {
    if (memory.queueSize >= DEFAULT_LIMITS.maxQueueSize) return false;
    memory.queueSize += 1;
    return true;
  }
  try {
    await ensureRow();
    const result = (await db.execute(sql`
      update ai_global_state
         set "queueSize" = "queueSize" + 1,
             "updatedAt" = now()
       where id = 1 and "queueSize" < ${DEFAULT_LIMITS.maxQueueSize}
      returning "queueSize"
    `)) as { rows?: Record<string, unknown>[] };
    return (result.rows?.length ?? 0) > 0;
  } catch {
    if (memory.queueSize >= DEFAULT_LIMITS.maxQueueSize) return false;
    memory.queueSize += 1;
    return true;
  }
}

export async function dequeueGlobal(): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.queueSize = Math.max(0, memory.queueSize - 1);
    return;
  }
  try {
    await ensureRow();
    await db.execute(sql`
      update ai_global_state
         set "queueSize" = greatest(0, "queueSize" - 1),
             "updatedAt" = now()
       where id = 1
    `);
  } catch {
    memory.queueSize = Math.max(0, memory.queueSize - 1);
  }
}

export async function resetStaleSlots(staleMs = 5 * 60 * 1000): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.concurrency = 0;
    return;
  }
  try {
    await ensureRow();
    await db.execute(sql`
      update ai_global_state
         set concurrency = 0,
             "updatedAt" = now()
       where id = 1
         and "updatedAt" < now() - make_interval(secs => ${Math.floor(staleMs / 1000)})
    `);
  } catch {
    memory.concurrency = 0;
  }
}

export async function getGlobalState(): Promise<{ requests: number; concurrency: number; queueSize: number }> {
  return readState();
}