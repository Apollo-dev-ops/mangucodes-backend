// Retention policy cleanup for expired, non-audit data.
//
// Removes expired auth sessions, idempotency keys and stale rate-limit counters.
// Runs through the service-access path so RLS does not block cross-user cleanup.
// Does not touch security_audit_log (that path is the owner-only retention job).

import { getDb } from "../db";
import { withServiceAccess } from "./userScope";
import { authSessions, idempotencyKeys, rateLimitCounters } from "../../drizzle/schema";
import { lt } from "drizzle-orm";

export const RETENTION_POLICY = {
  authSessionsDays: 30,
  idempotencyKeysDays: 1,
  rateLimitCountersDays: 1,
} as const;

export type RetentionCleanupResult = {
  sessions: number;
  idempotencyKeys: number;
  rateLimitCounters: number;
};

export async function cleanupExpiredData(): Promise<RetentionCleanupResult> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");

  return withServiceAccess(async () => {
    const now = new Date();
    const sessionCutoff = new Date(now.getTime() - RETENTION_POLICY.authSessionsDays * 24 * 60 * 60 * 1000);
    const idemCutoff = new Date(now.getTime() - RETENTION_POLICY.idempotencyKeysDays * 24 * 60 * 60 * 1000);
    const rateCutoff = new Date(now.getTime() - RETENTION_POLICY.rateLimitCountersDays * 24 * 60 * 60 * 1000);

    const sessionsRes = await db.delete(authSessions).where(lt(authSessions.expiresAt, sessionCutoff)).returning({ id: authSessions.id });
    const idemRes = await db.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, idemCutoff)).returning({ key: idempotencyKeys.key });
    const rateRes = await db.delete(rateLimitCounters).where(lt(rateLimitCounters.windowStart, rateCutoff)).returning({ key: rateLimitCounters.key });

    return {
      sessions: sessionsRes.length,
      idempotencyKeys: idemRes.length,
      rateLimitCounters: rateRes.length,
    };
  });
}
