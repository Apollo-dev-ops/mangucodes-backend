import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { authSessions, users } from "../drizzle/schema";
import { authenticateSession, issueSession, rotateSession, sessionHash } from "../server/_core/sessions";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

async function makeUser(name: string) {
  const [user] = await db.insert(users).values({ openId: `test-rot-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" }).returning();
  userIds.push(user.id);
  return user.id;
}

beforeAll(async () => { db = (await getDb())!; if (!db) throw new Error("no db"); });
afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(authSessions).where(inArray(authSessions.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("session rotation", () => {
  it("rotates a session and invalidates the old token", async () => {
    const userId = await makeUser("alice");
    const req = { headers: { "user-agent": "ua" }, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const oldToken = await issueSession(req, res, userId);
    const newToken = await rotateSession(req, res, oldToken);
    expect(newToken).toBeTruthy();
    expect(newToken).not.toBe(oldToken);
    expect(await authenticateSession(oldToken)).toBeNull();
    const result = await authenticateSession(newToken!);
    expect(result).not.toBeNull();
    expect(result!.user.id).toBe(userId);
  });

  it("returns null for an unknown token", async () => {
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    expect(await rotateSession(req, res, "not-a-real-token")).toBeNull();
  });
});