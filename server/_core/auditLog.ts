import { getDb } from "../db";
import { sql } from "drizzle-orm";
import { sendSecurityAlert } from "./alerts";

export type AuditEvent = {
  eventType: string;
  actorId?: number | null;
  targetId?: string | null;
  outcome: "success" | "failure" | "denied";
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export const HIGH_SIGNAL_EVENTS = new Set([
  "account.deleted",
  "account.compromised",
  "account.locked",
  "account.unlocked",
  "account.secure",
  "auth.password_changed",
  "auth.logout_all",
  "session.rotated",
  "auth.totp_enabled",
  "auth.totp_disabled",
]);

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
    const highSignal = HIGH_SIGNAL_EVENTS.has(event.eventType) || event.outcome === "denied";
    if (highSignal) {
      const severity =
        event.eventType === "account.compromised"
          ? "critical"
          : event.eventType === "account.locked" || event.outcome === "denied"
            ? "warning"
            : "info";
      void sendSecurityAlert({
        severity,
        title: event.eventType,
        detail: event.targetId ? `target ${event.targetId}` : undefined,
        metadata: { actorId: event.actorId ?? null, outcome: event.outcome, ...(event.metadata || {}) },
      });
    }
  } catch (e) {
    // Never let audit logging break the primary operation.
    console.error("[audit] failed to record event", event.eventType, e instanceof Error ? e.message : e);
  }
}
