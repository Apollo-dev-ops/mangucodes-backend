import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { authSessions, users } from "../../drizzle/schema";
import { getSessionCookieName, getSessionCookieOptions } from "./cookies";
import type { User } from "../../drizzle/schema";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

export function sessionHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function deviceLabel(req: Request): string {
  const ua = req.headers["user-agent"];
  const value = Array.isArray(ua) ? ua[0] : ua;
  return (value || "unknown").slice(0, 120);
}

export async function issueSession(req: Request, res: Response, userId: number): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(authSessions).values({
    userId,
    tokenHash: sessionHash(token),
    expiresAt,
    lastUsedAt: new Date(),
    deviceLabel: deviceLabel(req),
  });
  res.cookie(getSessionCookieName(req), token, { ...getSessionCookieOptions(req), maxAge: SESSION_TTL_MS });
  return token;
}

export type AuthResult = { user: User; tokenHash: string } | null;

export async function authenticateSession(token: string): Promise<AuthResult> {
  const db = await getDb();
  if (!db) return null;
  const now = new Date();
  const rows = await db
    .select({ session: authSessions, user: users })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(and(eq(authSessions.tokenHash, sessionHash(token)), isNull(authSessions.revokedAt)))
    .limit(1);
  if (!rows[0]) return null;
  const { session, user } = rows[0];
  // Absolute expiry.
  if (session.expiresAt.getTime() <= now.getTime()) {
    await db.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token)));
    return null;
  }
  // Idle expiry.
  const idleDeadline = session.lastUsedAt.getTime() + SESSION_IDLE_MS;
  if (idleDeadline <= now.getTime()) {
    await db.update(authSessions).set({ revokedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token)));
    return null;
  }
  // Touch lastUsedAt.
  await db.update(authSessions).set({ lastUsedAt: now }).where(eq(authSessions.tokenHash, sessionHash(token)));
  return { user, tokenHash: sessionHash(token) };
}

export async function revokeSessionById(userId: number, sessionId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.select().from(authSessions).where(eq(authSessions.id, sessionId)).limit(1);
  if (!rows[0] || rows[0].userId !== userId) return false;
  if (rows[0].revokedAt) return true;
  await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.id, sessionId));
  return true;
}

export async function revokeSession(token: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.tokenHash, sessionHash(token)), isNull(authSessions.revokedAt)));
}

export async function revokeAllForUser(userId: number, exceptTokenHash?: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const condition = exceptTokenHash
    ? and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt))
    : and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt));
  // Revoke all except the given token hash if provided.
  const sessions = await db.select({ tokenHash: authSessions.tokenHash }).from(authSessions).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
  let count = 0;
  for (const s of sessions) {
    if (exceptTokenHash && s.tokenHash === exceptTokenHash) continue;
    await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.tokenHash, s.tokenHash));
    count += 1;
  }
  return count;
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
  const rows = await db.select().from(authSessions).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
  return rows.map((r) => ({ id: r.id, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt, deviceLabel: r.deviceLabel, expiresAt: r.expiresAt }));
}
