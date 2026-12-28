/**
 * Idempotency keys for mutations (Phase 1 foundations).
 *
 * A mutation that can be retried must carry a key. The server stores the
 * result of the first attempt under that key, and a repeat with the same key
 * and the same input returns the stored result instead of running the
 * mutation again. This is what makes "Try again" safe after a timeout, when
 * the first attempt may already have reached the database.
 *
 * The key comes from the `x-idempotency-key` request header. tRPC batches
 * several operations in one HTTP request, so the key is used only when the
 * batch holds exactly one mutation (see `lib/_core/idempotency.ts`). A
 * batched write without a key still works; it simply has no replay window.
 */

import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import { getDb } from "../db";

export const IDEMPOTENCY_HEADER = "x-idempotency-key";

/** How long a stored result can be replayed. The client keeps a key for 5 min. */
export const IDEMPOTENCY_TTL_MS = 30 * 60_000;

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && KEY_PATTERN.test(value);
}

/** Read the key from an Express header value (a comma chain is not a key). */
export function idempotencyKeyFromHeader(value: string | string[] | undefined | null): string | null {
  if (typeof value === "string" && isIdempotencyKey(value.trim())) return value.trim();
  return null;
}

/** JSON with sorted keys, so the same input gives the same hash. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

export function requestFingerprint(input: unknown): string {
  let text: string;
  try {
    text = stableStringify(input);
  } catch {
    // A value that cannot be turned into JSON cannot be compared; every
    // attempt gets its own hash and is therefore treated as a new input.
    text = `unserializable:${Date.now()}:${Math.random()}`;
  }
  return createHash("sha256").update(text).digest("hex");
}

export type ClaimResult =
  | { state: "claimed" }
  | { state: "replay"; response: unknown }
  | { state: "conflict" }
  | { state: "in_flight" };

type StoredRow = {
  requestHash?: string | null;
  status?: string | null;
  response?: unknown;
  expiresAt?: string | Date | null;
};

type QueryResult = { rows?: StoredRow[] };

/**
 * Claim a key for this attempt. The insert is the lock: only one caller can
 * insert the row, and a parallel caller sees the row it inserted.
 */
export async function claimIdempotencyKey(params: {
  key: string;
  scope: string;
  requestHash: string;
}): Promise<ClaimResult> {
  const db = await getDb();
  // Without a database there is nowhere to keep the result. Run the mutation;
  // the client still shows a specific error and a retry action.
  if (!db) return { state: "claimed" };

  const expiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_MS);
  const inserted = (await db.execute(sql`
    INSERT INTO idempotency_keys ("key", "scope", "requestHash", "status", "expiresAt")
    VALUES (${params.key}, ${params.scope}, ${params.requestHash}, 'in_progress', ${expiresAt})
    ON CONFLICT ("scope", "key") DO NOTHING
    RETURNING "key"
  `)) as unknown as QueryResult;
  if ((inserted.rows ?? []).length > 0) return { state: "claimed" };

  const read = (await db.execute(sql`
    SELECT "requestHash", "status", "response", "expiresAt"
    FROM idempotency_keys
    WHERE "scope" = ${params.scope} AND "key" = ${params.key}
    LIMIT 1
  `)) as unknown as QueryResult;
  const row = read.rows?.[0];
  // The row was removed between the insert and the read; claim it again.
  if (!row) return { state: "claimed" };

  const expired = row.expiresAt ? new Date(row.expiresAt).getTime() <= Date.now() : false;
  if (expired) {
    const reclaimed = (await db.execute(sql`
      UPDATE idempotency_keys
      SET "requestHash" = ${params.requestHash}, "status" = 'in_progress',
          "response" = NULL, "expiresAt" = ${expiresAt}
      WHERE "scope" = ${params.scope} AND "key" = ${params.key}
        AND "expiresAt" <= now()
      RETURNING "key"
    `)) as unknown as QueryResult;
    return (reclaimed.rows ?? []).length > 0 ? { state: "claimed" } : { state: "in_flight" };
  }

  if (row.requestHash !== params.requestHash) return { state: "conflict" };
  if (row.status === "done") return { state: "replay", response: row.response };
  return { state: "in_flight" };
}

export async function completeIdempotencyKey(scope: string, key: string, response: unknown): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const stored = JSON.stringify(response ?? null);
  try {
    await db.execute(sql`
      UPDATE idempotency_keys
      SET "status" = 'done', "response" = ${stored}::jsonb
      WHERE "scope" = ${scope} AND "key" = ${key}
    `);
  } catch {
    // The mutation already succeeded. A result that could not be stored only
    // costs the replay window, so the success is not turned into an error.
  }
}

/** A failed attempt must free the key, so the user can retry it. */
export async function releaseIdempotencyKey(scope: string, key: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`
      DELETE FROM idempotency_keys
      WHERE "scope" = ${scope} AND "key" = ${key} AND "status" = 'in_progress'
    `);
  } catch {
    // The stored row expires on its own.
  }
}

/**
 * Run a mutation under a key. A replayed result is returned without running
 * the work, a changed payload under the same key is refused, and a failed
 * attempt releases the key so a retry can run.
 */
export async function withIdempotency<T>(params: {
  key: string;
  scope: string;
  input: unknown;
  run: () => Promise<T>;
}): Promise<T> {
  const claim = await claimIdempotencyKey({
    key: params.key,
    scope: params.scope,
    requestHash: requestFingerprint(params.input),
  });

  if (claim.state === "replay") return claim.response as T;
  if (claim.state === "conflict") {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This action was already sent with different details. Start the action again.",
    });
  }
  if (claim.state === "in_flight") {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Your previous attempt is still running. Please wait a moment.",
    });
  }

  try {
    const result = await params.run();
    await completeIdempotencyKey(params.scope, params.key, result);
    return result;
  } catch (error) {
    await releaseIdempotencyKey(params.scope, params.key);
    throw error;
  }
}
