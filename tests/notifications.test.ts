import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import { notifications, profiles, users } from "../drizzle/schema";
import { notifyUser } from "../server/notifications";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

function makeCtx(userId: number): TrpcContext {
  return {
    user: { id: userId, openId: `test-notif-${userId}`, email: `n-${userId}@example.com`, name: "N", loginMethod: "email/password", role: "user", isBot: false, emailVerified: true, deletedAt: null, totpSecret: null, totpEnabled: false, compromisedAt: null, accountLocked: false, lockedReason: null, lockedAt: null, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

async function makeUser(suffix: string) {
  const [user] = await db.insert(users).values({ openId: `test-notif-${suffix}-${Date.now()}`, name: suffix, email: `${suffix}-${Date.now()}@example.com`, loginMethod: "email/password", emailVerified: true, role: "user" }).returning();
  userIds.push(user.id);
  await db.insert(profiles).values({ userId: user.id, displayName: suffix, username: `${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, admissionNumber: `27+${Math.floor(1000 + Math.random() * 9000)}`, form: "Form 4", onboarded: true });
  return user;
}

beforeAll(async () => { db = (await getDb())!; if (!db) throw new Error("no db"); });
afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(notifications).where(inArray(notifications.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("notifications centre", () => {
  it("creates a notification via notifyUser", async () => {
    const u = await makeUser("creator");
    const sent = await notifyUser({ userId: u.id, actorId: 999999, kind: "system", title: "Hello" });
    expect(sent).toBe(true);
    const rows = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(rows).toHaveLength(1);
  });

  it("skips self-notifications", async () => {
    const u = await makeUser("self");
    const sent = await notifyUser({ userId: u.id, actorId: u.id, kind: "system", title: "Self" });
    expect(sent).toBe(false);
  });

  it("lists and counts unread", async () => {
    const u = await makeUser("lister");
    await notifyUser({ userId: u.id, actorId: 1, kind: "system", title: "A" });
    const caller = appRouter.createCaller(makeCtx(u.id));
    const res = await caller.notifications.list();
    expect(res.items.length).toBe(1);
    expect(res.unread).toBe(1);
    const uc = await caller.notifications.unreadCount();
    expect(uc.count).toBe(1);
  });

  it("markRead and markUnread and markAllRead", async () => {
    const u = await makeUser("marker");
    await notifyUser({ userId: u.id, actorId: 1, kind: "system", title: "B" });
    const caller = appRouter.createCaller(makeCtx(u.id));
    const { items } = await caller.notifications.list();
    const id = items[0].id;
    await caller.notifications.markRead({ id });
    let uc = await caller.notifications.unreadCount();
    expect(uc.count).toBe(0);
    await caller.notifications.markUnread({ id });
    uc = await caller.notifications.unreadCount();
    expect(uc.count).toBe(1);
    await caller.notifications.markAllRead();
    uc = await caller.notifications.unreadCount();
    expect(uc.count).toBe(0);
  });

  it("dismiss and archive", async () => {
    const u = await makeUser("archiver");
    await notifyUser({ userId: u.id, actorId: 1, kind: "system", title: "C" });
    const caller = appRouter.createCaller(makeCtx(u.id));
    const { items } = await caller.notifications.list();
    const id = items[0].id;
    await caller.notifications.dismiss({ id });
    const res2 = await caller.notifications.list();
    expect(res2.items.find((i) => i.id === id)).toBeUndefined();
    // archived stays listed when includeArchived
    await db.update(notifications).set({ dismissedAt: null }).where(eq(notifications.id, id));
    await caller.notifications.archive({ id, archived: true });
    const res3 = await caller.notifications.list({ includeArchived: true });
    expect(res3.items.find((i) => i.id === id)?.archived).toBe(true);
  });

  it("filters by kind", async () => {
    const u = await makeUser("filterer");
    await notifyUser({ userId: u.id, actorId: 1, kind: "reply", title: "R" });
    await notifyUser({ userId: u.id, actorId: 1, kind: "system", title: "S" });
    const caller = appRouter.createCaller(makeCtx(u.id));
    const res = await caller.notifications.list({ kind: "reply" });
    expect(res.items.every((i) => i.kind === "reply")).toBe(true);
  });

  it("rejects unauthenticated", async () => {
    const caller = appRouter.createCaller({ user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] });
    await expect(caller.notifications.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
