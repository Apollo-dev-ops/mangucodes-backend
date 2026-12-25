/**
 * Storage Quota Enforcement
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { TEMP_STORAGE_RULES } from "./tempStorage";

const memory = new Map<number, number>();

export async function getUserUsage(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return memory.get(userId) ?? 0;
  try {
    const result = (await db.execute(sql`
      select "bytesUsed" from ai_storage_quotas where "userId" = ${userId} limit 1
    `)) as { rows?: Record<string, unknown>[] };
    return Number(result.rows?.[0]?.bytesUsed ?? 0);
  } catch {
    return memory.get(userId) ?? 0;
  }
}

export async function canUpload(userId: number, sizeBytes: number): Promise<{ ok: boolean; reason?: string }> {
  if (sizeBytes > TEMP_STORAGE_RULES.maxFileBytes) {
    return { ok: false, reason: "file_too_large" };
  }
  const current = await getUserUsage(userId);
  if (current + sizeBytes > TEMP_STORAGE_RULES.perUserQuotaBytes) {
    return { ok: false, reason: "quota_exceeded" };
  }
  return { ok: true };
}

export async function reserveUpload(userId: number, sizeBytes: number): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.set(userId, (memory.get(userId) ?? 0) + sizeBytes);
    return;
  }
  try {
    await db.execute(sql`
      insert into ai_storage_quotas ("userId", "bytesUsed")
      values (${userId}, ${sizeBytes})
      on conflict ("userId") do update
        set "bytesUsed" = ai_storage_quotas."bytesUsed" + ${sizeBytes},
            "updatedAt" = now()
    `);
  } catch {
    memory.set(userId, (memory.get(userId) ?? 0) + sizeBytes);
  }
}

export async function releaseUpload(userId: number, sizeBytes: number): Promise<void> {
  const db = await getDb();
  if (!db) {
    memory.set(userId, Math.max(0, (memory.get(userId) ?? 0) - sizeBytes));
    return;
  }
  try {
    await db.execute(sql`
      update ai_storage_quotas
         set "bytesUsed" = greatest(0, "bytesUsed" - ${sizeBytes}),
             "updatedAt" = now()
       where "userId" = ${userId}
    `);
  } catch {
    memory.set(userId, Math.max(0, (memory.get(userId) ?? 0) - sizeBytes));
  }
}

export async function resetQuotaForTests(): Promise<void> {
  memory.clear();
  const db = await getDb();
  if (db) {
    try {
      await db.execute(sql`delete from ai_storage_quotas`);
    } catch {
      /* ignore */
    }
  }
}