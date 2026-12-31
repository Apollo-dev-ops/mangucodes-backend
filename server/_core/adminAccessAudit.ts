// Administrative access auditing.
//
// Records when an admin reads or changes user data. Wraps recordAuditEvent with
// a stable event-type prefix so the audit log and retention classifier treat
// these as administrative events.

import { recordAuditEvent } from "./auditLog";

export type AdminAccessAction =
  | "user.read"
  | "user.export"
  | "user.delete"
  | "role.grant"
  | "role.revoke"
  | "platform.read"
  | string;

export async function recordAdminAccess(params: {
  actorId: number | null;
  action: AdminAccessAction;
  targetId?: string | number | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  await recordAuditEvent({
    eventType: `admin.access.${params.action}`,
    actorId: params.actorId,
    targetId: params.targetId == null ? null : String(params.targetId),
    outcome: "success",
    requestId: params.requestId ?? null,
    metadata: params.metadata ?? null,
  });
}
