// Security monitoring summary over the unified audit log.
//
// Reads security_audit_log (app role has SELECT) and aggregates high-signal
// events inside a rolling time window. Used by the admin platform surface and
// by tests. It never writes.

import { getDb } from "../db";
import { sql } from "drizzle-orm";
import { HIGH_SIGNAL_EVENTS } from "./auditLog";

export type SecurityMonitoringByEvent = { eventType: string; count: number };

export type SecurityMonitoringDeniedRow = {
  id: number;
  eventType: string;
  actorId: number | null;
  createdAt: string;
};

export type SecurityMonitoringSummary = {
  windowMinutes: number;
  since: string;
  totalEvents: number;
  deniedCount: number;
  highSignalCount: number;
  byEventType: SecurityMonitoringByEvent[];
  recentDenied: SecurityMonitoringDeniedRow[];
};

export async function getSecurityMonitoringSummary(
  windowMinutes = 60,
): Promise<SecurityMonitoringSummary> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");

  const since = new Date(Date.now() - windowMinutes * 60 * 1000);

  const totalRes = (await db.execute(sql`
    SELECT count(*)::int AS n FROM security_audit_log WHERE "createdAt" >= ${since}
  `)) as { rows?: { n: number }[] };
  const totalEvents = Number(totalRes.rows?.[0]?.n ?? 0);

  const deniedRes = (await db.execute(sql`
    SELECT count(*)::int AS n FROM security_audit_log
     WHERE "createdAt" >= ${since} AND outcome = 'denied'
  `)) as { rows?: { n: number }[] };
  const deniedCount = Number(deniedRes.rows?.[0]?.n ?? 0);

  const byRes = (await db.execute(sql`
    SELECT "eventType", count(*)::int AS n
      FROM security_audit_log
     WHERE "createdAt" >= ${since}
     GROUP BY "eventType"
     ORDER BY n DESC, "eventType" ASC
  `)) as { rows?: { eventType: string; n: number }[] };
  const byEventType = (byRes.rows ?? []).map((r) => ({
    eventType: r.eventType,
    count: Number(r.n),
  }));

  const recentRes = (await db.execute(sql`
    SELECT id, "eventType", "actorId", "createdAt"
      FROM security_audit_log
     WHERE "createdAt" >= ${since} AND outcome = 'denied'
     ORDER BY id DESC
     LIMIT 20
  `)) as { rows?: { id: number; eventType: string; actorId: number | null; createdAt: string | Date }[] };
  const recentDenied = (recentRes.rows ?? []).map((r) => ({
    id: Number(r.id),
    eventType: r.eventType,
    actorId: r.actorId == null ? null : Number(r.actorId),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));

  // High-signal count: denied outcomes plus any event type in the high-signal set.
  const highTypes = Array.from(HIGH_SIGNAL_EVENTS);
  const inList = sql.join(highTypes.map((t) => sql`${t}`), sql`, `);
  const highRes = (await db.execute(sql`
    SELECT count(*)::int AS n FROM security_audit_log
     WHERE "createdAt" >= ${since}
       AND (outcome = 'denied' OR "eventType" IN (${inList}))
  `)) as { rows?: { n: number }[] };
  const highSignalCount = Number(highRes.rows?.[0]?.n ?? 0);

  return {
    windowMinutes,
    since: since.toISOString(),
    totalEvents,
    deniedCount,
    highSignalCount,
    byEventType,
    recentDenied,
  };
}
