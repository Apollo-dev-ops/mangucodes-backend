import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import { authSessions, posts, profiles, users } from "../drizzle/schema";
import { issueSession, authenticateSession } from "../server/_core/sessions";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

function makeCtx(userId: number, deleted = false): TrpcContext {
  return {
    user: {
      id: userId,
      openId: `test-account-${userId}`,
      email: `account-${userId}@example.com`,
      name: "Account Test",
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      emailVerified: true,
      deletedAt: deleted ? new Date() : null,
      totpSecret: null,
      totpEnabled: false,
      compromisedAt: null,
      accountLocked: false,
      lockedReason: null,
      lockedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

async function makeUser(suffix: string) {
  const [user] = await db
    .insert(users)
    .values({
      openId: `test-account-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: suffix,
      email: `${suffix}-${Date.now()}@example.com`,
      loginMethod: "email/password",
      emailVerified: true,
      role: "user",
    })
    .returning();
  userIds.push(user.id);
  await db.insert(profiles).values({
    userId: user.id,
    displayName: suffix,
    username: `${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    admissionNumber: `27+${Math.floor(1000 + Math.random() * 9000)}`,
    form: "Form 4",
    onboarded: true,
  });
  return user;
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(authSessions).where(inArray(authSessions.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(posts).where(inArray(posts.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("account.exportData", () => {
  it("returns the signed-in user's data", async () => {
    const user = await makeUser("exporter");
    await db.insert(posts).values({ userId: user.id, title: "Post", body: "Body" });
    const caller = appRouter.createCaller(makeCtx(user.id));
    const exported = await caller.account.exportData();
    expect(exported.user?.id).toBe(user.id);
    expect(exported.profile?.userId).toBe(user.id);
    expect(exported.posts).toHaveLength(1);
    expect(exported.exportedAt).toBeTruthy();
  });

  it("handles an account with no optional records", async () => {
    const user = await makeUser("empty");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const exported = await caller.account.exportData();
    expect(exported.user?.id).toBe(user.id);
    expect(exported.posts).toHaveLength(0);
    expect(exported.notifications).toHaveLength(0);
  });

  it("rejects unauthenticated requests", async () => {
    const caller = appRouter.createCaller({ user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] });
    await expect(caller.account.exportData()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects deleted accounts", async () => {
    const user = await makeUser("deletedexport");
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, user.id));
    const caller = appRouter.createCaller(makeCtx(user.id, true));
    await expect(caller.account.exportData()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not include another user's private post", async () => {
    const user = await makeUser("owner");
    const other = await makeUser("other");
    await db.insert(posts).values({ userId: other.id, title: "Other", body: "Body" });
    const caller = appRouter.createCaller(makeCtx(user.id));
    const exported = await caller.account.exportData();
    expect(exported.posts.every((post) => post.userId === user.id)).toBe(true);
  });
});

describe("account.deleteAccount", () => {
  it("deletes the account and revokes sessions", async () => {
    const user = await makeUser("deleter");
    const req = { headers: { "user-agent": "test" }, protocol: "https" } as any;
    const res = { cookie: () => {} } as any;
    const token = await issueSession(req, res, user.id);
    const caller = appRouter.createCaller(makeCtx(user.id));
    const result = await caller.account.deleteAccount();
    expect(result).toEqual({ deleted: true });

    const [deletedUser] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    expect(deletedUser.deletedAt).not.toBeNull();

    const remainingProfiles = await db.select().from(profiles).where(eq(profiles.userId, user.id));
    expect(remainingProfiles).toHaveLength(0);

    const remainingSessions = await db.select().from(authSessions).where(eq(authSessions.userId, user.id));
    expect(remainingSessions).toHaveLength(0);

    const sessionResult = await authenticateSession(token);
    expect(sessionResult).toBeNull();
  });

  it("preserves unrelated users", async () => {
    const user = await makeUser("gone");
    const survivor = await makeUser("survivor");
    const caller = appRouter.createCaller(makeCtx(user.id));
    await caller.account.deleteAccount();
    const [remaining] = await db.select().from(users).where(eq(users.id, survivor.id)).limit(1);
    expect(remaining).toBeTruthy();
    expect(remaining.deletedAt).toBeNull();
  });

  it("rejects unauthenticated deletion", async () => {
    const caller = appRouter.createCaller({ user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] });
    await expect(caller.account.deleteAccount()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
