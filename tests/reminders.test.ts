import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import { notifications, profiles, reminders, users } from "../drizzle/schema";
import { processDueReminders, createReminder, cancelReminder } from "../server/reminders";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];

function makeCtx(userId: number): TrpcContext {
  return { user: { id: userId, openId: `test-rem-${userId}`, email: `r-${userId}@example.com`, name: "R", loginMethod: "email/password", role: "user", isBot: false, emailVerified: true, deletedAt: null, totpSecret: null, totpEnabled: false, compromisedAt: null, accountLocked: false, lockedReason: null, lockedAt: null, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() }, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
}

async function makeUser(suffix: string) {
  const [user] = await db.insert(users).values({ openId: `test-rem-${suffix}-${Date.now()}`, name: suffix, email: `${suffix}-${Date.now()}@example.com`, loginMethod: "email/password", emailVerified: true, role: "user" }).returning();
  userIds.push(user.id);
  await db.insert(profiles).values({ userId: user.id, displayName: suffix, username: `${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, admissionNumber: `27+${Math.floor(1000 + Math.random() * 9000)}`, form: "Form 4", onboarded: true });
  return user;
}

beforeAll(async () => { db = (await getDb())!; if (!db) throw new Error("no db"); });
afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(notifications).where(inArray(notifications.userId, userIds));
    await db.delete(reminders).where(inArray(reminders.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("reminders", () => {
  it("creates and lists", async () => {
    const u = await makeUser("creator");
    await createReminder({ userId: u.id, kind: "event", title: "Reminder", dueAt: new Date(Date.now() + 60000), idempotencyKey: `k-${Date.now()}` });
    const caller = appRouter.createCaller(makeCtx(u.id));
    const res = await caller.reminders.list();
    expect(res.items.length).toBe(1);
    const up = await caller.reminders.upcoming();
    expect(up.items.length).toBe(1);
  });

  it("processes due reminders once (idempotency)", async () => {
    const u = await makeUser("due");
    const key = `due-${Date.now()}`;
    await createReminder({ userId: u.id, kind: "event", title: "Due now", dueAt: new Date(Date.now() - 1000), idempotencyKey: key });
    const n1 = await processDueReminders();
    expect(n1).toBe(1);
    // second run should not reprocess
    const n2 = await processDueReminders();
    expect(n2).toBe(0);
    const notes = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(notes.length).toBe(1);
    const row = await db.select().from(reminders).where(eq(reminders.idempotencyKey, key));
    expect(row[0].status).toBe("done");
  });

  it("cancels via key", async () => {
    const u = await makeUser("cancel");
    const key = `cancel-${Date.now()}`;
    await createReminder({ userId: u.id, kind: "event", title: "Cancel me", dueAt: new Date(Date.now() + 60000), idempotencyKey: key });
    await cancelReminder(key);
    const row = await db.select().from(reminders).where(eq(reminders.idempotencyKey, key));
    expect(row[0].status).toBe("cancelled");
  });

  it("does not duplicate on concurrent claim", async () => {
    const u = await makeUser("dup");
    const key = `dup-${Date.now()}`;
    await createReminder({ userId: u.id, kind: "event", title: "Dup", dueAt: new Date(Date.now() - 1000), idempotencyKey: key });
    const [a, b] = await Promise.all([processDueReminders(), processDueReminders()]);
    // total processed across both runs should be 1
    expect(a + b).toBe(1);
  });

  it("rejects unauthenticated", async () => {
    const caller = appRouter.createCaller({ user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] });
    await expect(caller.reminders.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("processDue is admin-only", async () => {
    const u = await makeUser("nonadmin");
    const caller = appRouter.createCaller(makeCtx(u.id));
    await expect(caller.reminders.processDue()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
