import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { authSessions, users } from "../drizzle/schema";
import { issueSession, authenticateSession, sessionHash } from "../server/_core/sessions";
import { markAccountCompromised, lockAccount, unlockAccount, isAccountCompromised } from "../server/_core/accountSecurity";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

async function makeUser(name: string) {
  const [user] = await db.insert(users).values({ openId: `test-comp-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" }).returning();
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

describe("compromised-account handling", () => {
  it("marks an account compromised, locks it and revokes sessions", async () => {
    const userId = await makeUser("alice");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    const result = await markAccountCompromised(userId, "leaked credential");
    expect(result.compromised).toBe(true);
    expect(result.revoked).toBe(1);
    expect(await authenticateSession(token)).toBeNull();
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    expect(row.compromisedAt).not.toBeNull();
    expect(row.accountLocked).toBe(true);
  });

  it("locks an account and blocks authentication", async () => {
    const userId = await makeUser("bob");
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    const result = await lockAccount(userId, "abuse");
    expect(result.locked).toBe(true);
    expect(await authenticateSession(token)).toBeNull();
  });

  it("unlocks an account and allows new sessions again", async () => {
    const userId = await makeUser("carol");
    await lockAccount(userId, "test");
    await unlockAccount(userId);
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    expect(row.accountLocked).toBe(false);
    expect(row.compromisedAt).toBeNull();
    const req = { headers: {}, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, userId);
    expect(await authenticateSession(token)).not.toBeNull();
  });

  it("reports compromised state", async () => {
    expect(isAccountCompromised(null)).toBe(false);
    expect(isAccountCompromised({ accountLocked: false, compromisedAt: null })).toBe(false);
    expect(isAccountCompromised({ accountLocked: true })).toBe(true);
  });
});