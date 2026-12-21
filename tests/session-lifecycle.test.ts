import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { authSessions, users } from "../drizzle/schema";
import {
  SESSION_IDLE_MS,
  authenticateSession,
  issueSession,
  listSessions,
  revokeAllForUser,
  revokeAllSessionsOnPasswordChange,
  revokeSession,
  revokeSessionById,
  sessionHash,
} from "../server/_core/sessions";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const sessionHashes: string[] = [];

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-sess-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(authSessions).where(inArray(authSessions.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("session lifecycle", () => {
  it("issues a session and authenticates it", async () => {
    const userId = await makeUser("alice");
    const req = { headers: { "user-agent": "test-agent" }, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    sessionHashes.push(sessionHash(token));
    const result = await authenticateSession(token);
    expect(result).not.toBeNull();
    expect(result!.user.id).toBe(userId);
  });

  it("revokes a session and blocks authentication", async () => {
    const userId = await makeUser("bob");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    await revokeSession(token);
    const result = await authenticateSession(token);
    expect(result).toBeNull();
  });

  it("revokes all sessions except the current one", async () => {
    const userId = await makeUser("carol");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const t1 = await issueSession(req, res, userId);
    const t2 = await issueSession(req, res, userId);
    const currentHash = sessionHash(t2);
    const count = await revokeAllForUser(userId, currentHash);
    expect(count).toBe(1);
    expect(await authenticateSession(t1)).toBeNull();
    expect(await authenticateSession(t2)).not.toBeNull();
  });

  it("expires an idle session", async () => {
    const userId = await makeUser("dave");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    const hash = sessionHash(token);
    // Force lastUsedAt into the past beyond idle window.
    await db.update(authSessions).set({ lastUsedAt: new Date(Date.now() - SESSION_IDLE_MS - 1000) }).where(eq(authSessions.tokenHash, hash));
    const result = await authenticateSession(token);
    expect(result).toBeNull();
  });

  it("lists active sessions", async () => {
    const userId = await makeUser("eve");
    const req = { headers: { "user-agent": "ua-1" }, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    await issueSession(req, res, userId);
    const sessions = await listSessions(userId);
    expect(sessions.length).toBe(1);
    expect(sessions[0].deviceLabel).toBe("ua-1");
  });

  it("revokes all sessions on password change", async () => {
    const userId = await makeUser("grace");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const t1 = await issueSession(req, res, userId);
    const t2 = await issueSession(req, res, userId);
    const count = await revokeAllSessionsOnPasswordChange(userId);
    expect(count).toBe(2);
    expect(await authenticateSession(t1)).toBeNull();
    expect(await authenticateSession(t2)).toBeNull();
  });

  it("revokes a session by id for its owner", async () => {
    const userId = await makeUser("frank");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    const sessions = await listSessions(userId);
    expect(sessions.length).toBe(1);
    const ok = await revokeSessionById(userId, sessions[0].id);
    expect(ok).toBe(true);
    expect(await authenticateSession(token)).toBeNull();
  });
});