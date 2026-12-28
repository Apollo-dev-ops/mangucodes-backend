import { createHash, randomBytes } from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { recordAuditEvent } from "./auditLog";
import { sendSecurityAlert } from "./alerts";
import { authSessions, users } from "../../drizzle/schema";
import { getSessionCookieName, getSessionCookieOptions } from "./cookies";
// service: the session row is read before the caller is known, so these
// queries need the service context to see a row that is not yet "the caller's".
import { withServiceAccess } from "./userScope";
import {
  CSRF_COOKIE_NAME,
  HOST_CSRF_COOKIE_NAME,
  csrfCookieName,
} from "./csrf";
import type { User } from "../../drizzle/schema";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
// Rotate a session's credential after this age, even if it is still valid.
export const SESSION_ROTATION_MS = 24 * 60 * 60 * 1000;

export function sessionHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function deviceLabel(req: Request): string {
  const ua = req.headers["user-agent"];
  const value = Array.isArray(ua) ? ua[0] : ua;
  return (value || "unknown").slice(0, 120);
}

export { CSRF_COOKIE_NAME, HOST_CSRF_COOKIE_NAME };

export function issueCsrfToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: sessionHash(raw) };
}

export function csrfCookieOptions(req: Request): Pick<
  CookieOptions,
  "httpOnly" | "path" | "sameSite" | "secure"
> {
  const secure = getSessionCookieOptions(req).secure;
  return {
    // Readable by client JavaScript so it can be echoed back in the
    // X-CSRF-Token header (double-submit pattern).
    httpOnly: false,
    path: "/",
    sameSite: secure ? "none" : "lax",
    secure,
  };
}

export async function issueSession(req: Request, res: Response, userId: number): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const token = randomBytes(32).toString("base64url");
  const csrf = issueCsrfToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await withServiceAccess(() =>
    db.insert(authSessions).values({
      userId,
      tokenHash: sessionHash(token),
      csrfTokenHash: csrf.hash,
      expiresAt,
      lastUsedAt: new Date(),
      deviceLabel: deviceLabel(req),
    }),
  );
  res.cookie(getSessionCookieName(req), token, { ...getSessionCookieOptions(req), maxAge: SESSION_TTL_MS });
  res.cookie(csrfCookieName(req), csrf.raw, { ...csrfCookieOptions(req), maxAge: SESSION_TTL_MS });
  return token;
}

/**
 * Rotate a session: issue a new credential for the same user, revoke the old
 * one, and update the cookies. Returns the new raw token, or null when the
 * old token is not a live session.
 */
export async function rotateSession(req: Request, res: Response, token: string): Promise<string | null> {
  const auth = await authenticateSession(token);
  if (!auth) return null;
  const newToken = await issueSession(req, res, auth.user.id);
  await revokeSession(token);
  void recordAuditEvent({
    eventType: "session.rotated",
    actorId: auth.user.id,
    outcome: "success",
    requestId: (req as { requestId?: string }).requestId ?? null,
    metadata: { rotated: true },
  });
  void sendSecurityAlert({
    severity: "info",
    title: "Session rotated",
    metadata: { userId: auth.user.id },
  });
  return newToken;
}

export const rotateSessionToken = rotateSession;

/**
 * Clear every CSRF cookie name this server may have written, so a sign-out or
 * a password change cannot leave a usable token behind. A `__Host-` cookie can
 * only be cleared with Secure, Path=/ and no Domain.
 */
export function clearCsrfCookies(req: Request, res: Response): void {
  const base = getSessionCookieOptions(req);
  res.clearCookie(csrfCookieName(req), { ...base, httpOnly: false, maxAge: 0 });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false, maxAge: 0 });
  res.clearCookie(HOST_CSRF_COOKIE_NAME, {
    httpOnly: false,
    path: "/",
    sameSite: "none",
    secure: true,
    maxAge: 0,
  });
}

/**
 * The stored CSRF token hash for a live session, or null when the session is
 * unknown, revoked or was issued before migration 0011.
 */
export async function getSessionCsrfHash(token: string): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await withServiceAccess(() =>
    db
      .select({ csrfTokenHash: authSessions.csrfTokenHash, revokedAt: authSessions.revokedAt })
      .from(authSessions)
      .where(eq(authSessions.tokenHash, sessionHash(token)))
      .limit(1),
  );
  if (!rows[0] || rows[0].revokedAt) return null;
  return rows[0].csrfTokenHash ?? null;
}

export type AuthResult = { user: User; tokenHash: string } | null;

export async function authenticateSession(token: string): Promise<AuthResult> {
  const db = await getDb();
  if (!db) return null;
  const now = new Date();
  const rows = await withServiceAccess(() =>
    db
      .select({ session: authSessions, user: users })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userId, users.id))
      .where(and(eq(authSessions.tokenHash, sessionHash(token)), isNull(authSessions.revokedAt)))
      .limit(1),
  );
  if (!rows[0]) return null;
  const { session, user } = rows[0];
  if (user.deletedAt || user.compromisedAt || user.accountLocked) {
    await withServiceAccess(() =>
      db.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token))),
    );
    return null;
  }
  // Absolute expiry.
  if (session.expiresAt.getTime() <= now.getTime()) {
    await withServiceAccess(() =>
      db.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token))),
    );
    return null;
  }
  // Idle expiry.
  const idleDeadline = session.lastUsedAt.getTime() + SESSION_IDLE_MS;
  if (idleDeadline <= now.getTime()) {
    await withServiceAccess(() =>
      db.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token))),
    );
    return null;
  }
  // Touch lastUsedAt.
  await withServiceAccess(() =>
    db.update(authSessions).set({ lastUsedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token))),
  );
  return { user, tokenHash: sessionHash(token) };
}

export async function revokeSessionById(userId: number, sessionId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  return withServiceAccess(async () => {
    const rows = await db.select().from(authSessions).where(eq(authSessions.id, sessionId)).limit(1);
    if (!rows[0] || rows[0].userId !== userId) return false;
    if (rows[0].revokedAt) return true;
    await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.id, sessionId));
    return true;
  });
}

export async function revokeSession(token: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await withServiceAccess(() =>
    db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.tokenHash, sessionHash(token)), isNull(authSessions.revokedAt))),
  );
}

export async function revokeAllForUser(userId: number, exceptTokenHash?: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const condition = exceptTokenHash
    ? and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt))
    : and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt));
  // Revoke all except the given token hash if provided.
  return withServiceAccess(async () => {
    const sessions = await db.select({ tokenHash: authSessions.tokenHash }).from(authSessions).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
    let count = 0;
    for (const s of sessions) {
      if (exceptTokenHash && s.tokenHash === exceptTokenHash) continue;
      await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.tokenHash, s.tokenHash));
      count += 1;
    }
    return count;
  });
}

export async function revokeAllSessionsOnPasswordChange(userId: number): Promise<number> {
  // Revoke every session for the user, including the current one, so the
  // user must sign in again with the new password.
  return revokeAllForUser(userId);
}

export type SessionView = { id: number; createdAt: Date; lastUsedAt: Date; deviceLabel: string | null; expiresAt: Date };

export async function listSessions(userId: number): Promise<SessionView[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await withServiceAccess(() =>
    db.select().from(authSessions).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt))),
  );
  return rows.map((r) => ({ id: r.id, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt, deviceLabel: r.deviceLabel, expiresAt: r.expiresAt }));
}
