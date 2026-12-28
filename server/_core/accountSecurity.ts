import { getDb } from "../db";
import { users } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { withServiceAccess } from "./userScope";
import { revokeAllForUser } from "./sessions";
import { recordAuditEvent } from "./auditLog";
import { sendSecurityAlert } from "./alerts";

export async function markAccountCompromised(
  userId: number,
  reason?: string,
  actorId?: number | null,
): Promise<{ compromised: true; revoked: number }> {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const now = new Date();
  await withServiceAccess(() =>
    db
      .update(users)
      .set({
        compromisedAt: now,
        accountLocked: true,
        lockedReason: reason ?? "compromised",
        lockedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId)),
  );
  const revoked = await revokeAllForUser(userId);
  void recordAuditEvent({
    eventType: "account.compromised",
    actorId: actorId ?? userId,
    targetId: String(userId),
    outcome: "success",
    metadata: { reason: reason ?? "compromised", revoked },
  });
  void sendSecurityAlert({
    severity: "critical",
    title: "Account marked compromised",
    detail: reason,
    metadata: { userId, revoked },
  });
  return { compromised: true, revoked };
}

export const handleCompromisedAccount = markAccountCompromised;

export async function lockAccount(
  userId: number,
  reason?: string,
  actorId?: number | null,
): Promise<{ locked: true; revoked: number }> {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const now = new Date();
  await withServiceAccess(() =>
    db
      .update(users)
      .set({
        accountLocked: true,
        lockedReason: reason ?? "locked",
        lockedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId)),
  );
  const revoked = await revokeAllForUser(userId);
  void recordAuditEvent({
    eventType: "account.locked",
    actorId: actorId ?? userId,
    targetId: String(userId),
    outcome: "success",
    metadata: { reason: reason ?? "locked", revoked },
  });
  void sendSecurityAlert({
    severity: "warning",
    title: "Account locked",
    detail: reason,
    metadata: { userId, revoked },
  });
  return { locked: true, revoked };
}

export async function unlockAccount(
  userId: number,
  actorId?: number | null,
): Promise<{ unlocked: true }> {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await withServiceAccess(() =>
    db
      .update(users)
      .set({
        compromisedAt: null,
        accountLocked: false,
        lockedReason: null,
        lockedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId)),
  );
  void recordAuditEvent({
    eventType: "account.unlocked",
    actorId: actorId ?? userId,
    targetId: String(userId),
    outcome: "success",
    metadata: { unlocked: true },
  });
  return { unlocked: true };
}

export function isAccountCompromised(user: { compromisedAt?: Date | null; accountLocked?: boolean | null } | null): boolean {
  if (!user) return false;
  return !!user.compromisedAt || !!user.accountLocked;
}