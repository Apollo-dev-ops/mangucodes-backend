import { sql } from "drizzle-orm";

import { getDb } from "../db";
import { StorageError } from "./errors";

/**
 * Usage counters for the free-plan cost protection.
 *
 * These numbers are the application's own estimate. Cloudflare's account-level
 * billing dashboard is the authoritative source and this process never reads
 * it. The estimate is deliberately cautious: every attempt is counted before
 * the request leaves the server, and a reservation is only released when the
 * upload is known to have failed.
 *
 * Both buckets are counted separately by bucket name.
 */
export type OperationKind = "upload" | "download" | "delete" | "multipart" | "blocked";

export type OperationCounts = {
  classA: number;
  classB: number;
  uploads: number;
  downloads: number;
  deletes: number;
  multipart: number;
  blocked: number;
};

export const ZERO_OPERATIONS: OperationCounts = {
  classA: 0,
  classB: 0,
  uploads: 0,
  downloads: 0,
  deletes: 0,
  multipart: 0,
  blocked: 0,
};

export type ScopeInput = {
  bucket: string;
  scope: string;
  bytes: number;
  limit: number;
};

export interface StorageUsageStore {
  /** Atomically add bytes when the new total stays within the limit. */
  reserveBytes(input: ScopeInput): Promise<boolean>;
  /** Give reserved bytes back after a failed upload. */
  releaseBytes(input: { bucket: string; scope: string; bytes: number }): Promise<void>;
  /** Current reserved bytes for one scope. */
  usedBytes(bucket: string, scope: string): Promise<number>;
  /** Count one operation, or mark one blocked attempt. */
  recordOperation(bucket: string, kind: OperationKind): Promise<void>;
  /** Operations counted in the current month. */
  operations(bucket: string): Promise<OperationCounts>;
}

/** Start of the current UTC month, used as the operation window. */
export function currentPeriodStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

type QueryResult = { rows?: Record<string, unknown>[] };

function number(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

const OPERATION_COLUMN: Record<OperationKind, keyof OperationCounts | null> = {
  upload: "uploads",
  download: "downloads",
  delete: "deletes",
  multipart: "multipart",
  blocked: "blocked",
};

/** Class A covers writes, deletes, copies, lists and multipart work. */
function classColumn(kind: OperationKind): "classA" | "classB" | null {
  if (kind === "upload" || kind === "delete" || kind === "multipart") return "classA";
  if (kind === "download") return "classB";
  return null;
}

class DatabaseUsageStore implements StorageUsageStore {
  async reserveBytes(input: ScopeInput): Promise<boolean> {
    const { bucket, scope, bytes, limit } = input;
    if (!Number.isFinite(bytes) || bytes < 0) {
      throw new StorageError("usage-unavailable", "The file size is not valid.");
    }
    if (bytes > limit) return false;
    const db = await getDb();
    if (!db) throw new StorageError("usage-unavailable", "Storage usage cannot be checked right now.");
    try {
      // One statement. The row is created on first use; afterwards the update
      // only applies when the new total is within the limit. Two uploads at the
      // same moment cannot both see the same old total, because the row lock
      // serialises them.
      const result = (await db.execute(sql`
        insert into storage_usage_counters ("bucket", "scope", "bytesUsed")
        values (${bucket}, ${scope}, ${bytes})
        on conflict ("bucket", "scope") do update
          set "bytesUsed" = storage_usage_counters."bytesUsed" + ${bytes},
              "updatedAt" = now()
          where storage_usage_counters."bytesUsed" + ${bytes} <= ${limit}
        returning "bytesUsed"
      `)) as QueryResult;
      return (result.rows?.length ?? 0) > 0;
    } catch (error) {
      throw new StorageError(
        "usage-unavailable",
        `Storage usage cannot be checked right now: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
      );
    }
  }

  async releaseBytes(input: { bucket: string; scope: string; bytes: number }): Promise<void> {
    const db = await getDb();
    if (!db || input.bytes <= 0) return;
    try {
      await db.execute(sql`
        update storage_usage_counters
           set "bytesUsed" = greatest(0, "bytesUsed" - ${input.bytes}),
               "updatedAt" = now()
         where "bucket" = ${input.bucket} and "scope" = ${input.scope}
      `);
    } catch {
      // A failed release only over-counts usage, which blocks sooner. It must
      // never allow more than the budget.
    }
  }

  async usedBytes(bucket: string, scope: string): Promise<number> {
    const db = await getDb();
    if (!db) throw new StorageError("usage-unavailable", "Storage usage cannot be checked right now.");
    try {
      const result = (await db.execute(sql`
        select "bytesUsed" from storage_usage_counters
         where "bucket" = ${bucket} and "scope" = ${scope}
         limit 1
      `)) as QueryResult;
      return number(result.rows?.[0]?.bytesUsed);
    } catch (error) {
      throw new StorageError(
        "usage-unavailable",
        `Storage usage cannot be checked right now: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
      );
    }
  }

  async recordOperation(bucket: string, kind: OperationKind): Promise<void> {
    const db = await getDb();
    if (!db) return;
    const periodStart = currentPeriodStart();
    const counter = OPERATION_COLUMN[kind];
    const classKind = classColumn(kind);
    try {
      if (!counter) {
        await db.execute(sql`
          insert into storage_operation_counters ("bucket", "periodStart", "classA", "classB")
          values (${bucket}, ${periodStart}, 0, 0)
          on conflict ("bucket", "periodStart") do nothing
        `);
        return;
      }
      const quotaColumn = counter === "uploads" ? "uploads" : counter === "downloads" ? "downloads" : counter === "deletes" ? "deletes" : counter === "multipart" ? "multipart" : "blocked";
      const updateQuota = sql.raw(`"${quotaColumn}" = storage_operation_counters."${quotaColumn}" + 1`);
      const updateClass =
        classKind === "classA"
          ? sql.raw(`"classA" = storage_operation_counters."classA" + 1`)
          : classKind === "classB"
            ? sql.raw(`"classB" = storage_operation_counters."classB" + 1`)
            : sql.raw(`"classA" = storage_operation_counters."classA"`);
      await db.execute(sql`
        insert into storage_operation_counters
          ("bucket", "periodStart", "classA", "classB", "uploads", "downloads", "deletes", "multipart", "blocked")
        values (
          ${bucket}, ${periodStart},
          ${classKind === "classA" ? 1 : 0}, ${classKind === "classB" ? 1 : 0},
          ${quotaColumn === "uploads" ? 1 : 0}, ${quotaColumn === "downloads" ? 1 : 0},
          ${quotaColumn === "deletes" ? 1 : 0}, ${quotaColumn === "multipart" ? 1 : 0},
          ${quotaColumn === "blocked" ? 1 : 0}
        )
        on conflict ("bucket", "periodStart") do update
          set ${updateQuota}, ${updateClass}
      `);
    } catch {
      // Operation counts are monitoring data. A write failure must not fail the
      // upload itself; the byte reservation already protects the budget.
    }
  }

  async operations(bucket: string): Promise<OperationCounts> {
    const db = await getDb();
    if (!db) throw new StorageError("usage-unavailable", "Storage usage cannot be checked right now.");
    try {
      const result = (await db.execute(sql`
        select "classA", "classB", "uploads", "downloads", "deletes", "multipart", "blocked"
          from storage_operation_counters
         where "bucket" = ${bucket} and "periodStart" = ${currentPeriodStart()}
         limit 1
      `)) as QueryResult;
      const row = result.rows?.[0];
      if (!row) return { ...ZERO_OPERATIONS };
      return {
        classA: number(row.classA),
        classB: number(row.classB),
        uploads: number(row.uploads),
        downloads: number(row.downloads),
        deletes: number(row.deletes),
        multipart: number(row.multipart),
        blocked: number(row.blocked),
      };
    } catch (error) {
      throw new StorageError(
        "usage-unavailable",
        `Storage usage cannot be checked right now: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
      );
    }
  }
}

let store: StorageUsageStore = new DatabaseUsageStore();

export function usageStore(): StorageUsageStore {
  return store;
}

/** Test hook: swap the counters for an in-memory store. */
export function setUsageStoreForTests(next: StorageUsageStore | null): void {
  store = next ?? new DatabaseUsageStore();
}
