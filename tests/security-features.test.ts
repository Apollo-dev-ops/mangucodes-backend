import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import { authSessions, profiles, pushTokens, users } from "../drizzle/schema";
import { totpCode } from "../server/_core/totp";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

function makeCtx(userId: number): TrpcContext {
  return {
    user: {
      id: userId,
      openId: `test-sec-${userId}`,
      email: `sec-${userId}@example.com`,
      name: "Sec Test",
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      emailVerified: true,
      deletedAt: null,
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
      openId: `test-sec-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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
    await db.delete(pushTokens).where(inArray(pushTokens.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("TOTP account procedures", () => {
  it("reports disabled initially", async () => {
    const user = await makeUser("totpstatus");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const status = await caller.account.totpStatus();
    expect(status).toEqual({ enabled: false });
  });

  it("setup stores a secret and returns otpauth + qr", async () => {
    const user = await makeUser("totpsetup");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const result = await caller.account.totpSetup();
    expect(result.secret).toBeTruthy();
    expect(result.otpAuthUri).toContain("otpauth://totp/");
    expect(result.qrDataUrl).toContain("data:image");
    const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    expect(row.totpSecret).toBe(result.secret);
    expect(row.totpEnabled).toBe(false);
  });

  it("enable accepts a valid code", async () => {
    const user = await makeUser("totpenable");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const setup = await caller.account.totpSetup();
    const code = totpCode(setup.secret, Math.floor(Date.now() / 1000 / 30));
    const result = await caller.account.totpEnable({ token: code });
    expect(result).toEqual({ enabled: true });
    const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    expect(row.totpEnabled).toBe(true);
  });

  it("enable rejects an invalid code", async () => {
    const user = await makeUser("totpbad");
    const caller = appRouter.createCaller(makeCtx(user.id));
    await caller.account.totpSetup();
    await expect(caller.account.totpEnable({ token: "000000" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("disable clears the secret with a valid code", async () => {
    const user = await makeUser("totpdisable");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const setup = await caller.account.totpSetup();
    const code = totpCode(setup.secret, Math.floor(Date.now() / 1000 / 30));
    await caller.account.totpEnable({ token: code });
    const disableCode = totpCode(setup.secret, Math.floor(Date.now() / 1000 / 30));
    const result = await caller.account.totpDisable({ token: disableCode });
    expect(result).toEqual({ enabled: false });
    const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    expect(row.totpSecret).toBeNull();
    expect(row.totpEnabled).toBe(false);
  });
});

describe("push token procedures", () => {
  it("registers a token", async () => {
    const user = await makeUser("pushreg");
    const caller = appRouter.createCaller(makeCtx(user.id));
    const result = await caller.account.registerPushToken({ token: "ExponentPushToken[abc123]", platform: "ios" });
    expect(result).toEqual({ registered: true });
    const rows = await db.select().from(pushTokens).where(eq(pushTokens.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].token).toBe("ExponentPushToken[abc123]");
  });

  it("reassigns an existing token to a new user", async () => {
    const user1 = await makeUser("pushu1");
    const user2 = await makeUser("pushu2");
    const caller1 = appRouter.createCaller(makeCtx(user1.id));
    const caller2 = appRouter.createCaller(makeCtx(user2.id));
    await caller1.account.registerPushToken({ token: "ExponentPushToken[shared]", platform: "android" });
    await caller2.account.registerPushToken({ token: "ExponentPushToken[shared]", platform: "android" });
    const rows = await db.select().from(pushTokens).where(eq(pushTokens.token, "ExponentPushToken[shared]"));
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(user2.id);
  });

  it("unregisters a token", async () => {
    const user = await makeUser("pushunreg");
    const caller = appRouter.createCaller(makeCtx(user.id));
    await caller.account.registerPushToken({ token: "ExponentPushToken[del]", platform: "web" });
    const result = await caller.account.unregisterPushToken({ token: "ExponentPushToken[del]" });
    expect(result).toEqual({ unregistered: true });
    const rows = await db.select().from(pushTokens).where(eq(pushTokens.userId, user.id));
    expect(rows).toHaveLength(0);
  });
});

describe("account deletion clears push tokens", () => {
  it("removes push tokens on deletion", async () => {
    const user = await makeUser("pushdel");
    const caller = appRouter.createCaller(makeCtx(user.id));
    await caller.account.registerPushToken({ token: "ExponentPushToken[todelete]", platform: "ios" });
    await caller.account.deleteAccount();
    const rows = await db.select().from(pushTokens).where(eq(pushTokens.userId, user.id));
    expect(rows).toHaveLength(0);
  });
});
