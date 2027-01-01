/**
 * Security incident writer for AI features.
 *
 * Only facts the server observed are stored. The detail text never holds the
 * user's message; it holds the reason and the size of the blocked input.
 */

import { getDb } from "../db";
import { aiSecurityIncidents } from "../../drizzle/schema";

export type IncidentKind = "injection" | "secret_leak" | "policy_violation" | "tool_abuse" | "other";

export async function recordSecurityIncident(entry: {
  kind: IncidentKind;
  severity?: "low" | "medium" | "high" | "critical";
  actorId?: number | null;
  detail: string;
  blocked?: boolean;
}): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.insert(aiSecurityIncidents).values({
      kind: entry.kind,
      severity: entry.severity ?? "low",
      actorId: entry.actorId ?? null,
      detail: entry.detail.slice(0, 2000),
      blocked: entry.blocked ?? true,
    });
  } catch (error) {
    // An audit write must never break the user's request.
    console.warn("[ai-security] incident not stored", error instanceof Error ? error.message : error);
  }
}
