import { getDb } from "../db";
import { sql } from "drizzle-orm";

export type ErrorLevel = "error" | "warn" | "info";

export type ErrorEvent = {
  level?: ErrorLevel;
  message: string;
  stack?: string | null;
  route?: string | null;
  requestId?: string | null;
  userId?: number | null;
  metadata?: Record<string, unknown> | null;
};

export async function recordErrorEvent(event: ErrorEvent): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.execute(sql`
      INSERT INTO error_events (level, message, stack, "route", "requestId", "userId", metadata)
      VALUES (${event.level ?? "error"}, ${event.message}, ${event.stack ?? null},
              ${event.route ?? null}, ${event.requestId ?? null}, ${event.userId ?? null},
              ${event.metadata ? JSON.stringify(event.metadata) : null}::jsonb)
    `);
  } catch (e) {
    // Never let error tracking break the primary operation.
    console.error("[error-events] failed to record", e instanceof Error ? e.message : e);
  }
}

export async function listRecentErrorEvents(limit = 50): Promise<unknown[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const rows = await db.execute(sql`
      SELECT id, level, message, stack, "route", "requestId", "userId", metadata, "createdAt"
      FROM error_events ORDER BY id DESC LIMIT ${limit}
    `);
    return (rows as { rows?: unknown[] }).rows ?? [];
  } catch (e) {
    console.error("[error-events] failed to list", e instanceof Error ? e.message : e);
    return [];
  }
}