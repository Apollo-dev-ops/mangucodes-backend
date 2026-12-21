import { getDb } from "../db";
import { sql } from "drizzle-orm";

export type AuditEvent = {
  eventType: string;
  actorId?: number | null;
  targetId?: string | null;
  outcome: "success" | "failure" | "denied";
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export async function recordAuditEvent(event: AuditEvent): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.execute(sql`
      INSERT INTO security_audit_log ("eventType","actorId","targetId",outcome,"requestId",metadata)
      VALUES (${event.eventType}, ${event.actorId ?? null}, ${event.targetId ?? null},
              ${event.outcome}, ${event.requestId ?? null},
              ${event.metadata ? JSON.stringify(event.metadata) : null}::jsonb)
    `);
  } catch (e) {
    // Never let audit logging break the primary operation.
    console.error("[audit] failed to record event", event.eventType, e instanceof Error ? e.message : e);
  }
}
