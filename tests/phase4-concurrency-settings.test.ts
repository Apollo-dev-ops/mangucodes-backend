import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import {
  clubEvents,
  conversationMembers,
  conversations,
  eventRegistrations,
  messages,
  notificationPrefs,
  profiles,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

/**
 * Phase 4 follow-up: concurrent duplicate writes and settings persistence.
 * Each test drives real tRPC procedures against the local database.
 */

let db: AdminDb;
let pool: { end: () => Promise<void> };
const userIds: number[] = [];
const conversationIds: number[] = [];
const eventIds: number[] = [];

function ctxFor(id: number | null): TrpcContext {
  return {
    user: id === null
      ? null
      : ({
          id,
          openId: `phase4-concurrency-${id}`,
          email: `phase4-${id}@example.test`,
          name: `Member ${id}`,
          loginMethod: "email/password",
          role: "user",
          isBot: false,
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        } as TrpcContext["user"]),
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  } as TrpcContext;
}

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({
      openId: `phase4-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      role: "user",
      emailVerified: true,
    })
    .returning();
  userIds.push(user.id);
  await db.insert(profiles).values({
    userId: user.id,
    displayName: name,
    username: `p4-${name}-${user.id}`,
  });
  return user.id;
}

async function makeConversation(memberIds: number[]) {
  const [conversation] = await db.insert(conversations).values({ kind: "group", title: "Phase 4 concurrency" }).returning();
  conversationIds.push(conversation.id);
  await db.insert(conversationMembers).values(memberIds.map((userId) => ({ conversationId: conversation.id, userId, requestStatus: "accepted" as const })));
  return conversation.id;
}

beforeAll(async () => {
  const admin = makeAdminDb();
  db = admin.db;
  pool = admin.pool;
  if (!db) throw new Error("test database is not configured");
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (eventIds.length) {
    await db.delete(eventRegistrations).where(inArray(eventRegistrations.eventId, eventIds));
    await db.delete(clubEvents).where(inArray(clubEvents.id, eventIds));
  }
  if (userIds.length) {
    await db.delete(notificationPrefs).where(inArray(notificationPrefs.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
  await pool?.end();
});

describe("concurrent duplicate writes", () => {
  it("stores one registration for two parallel registers by the same member", async () => {
    const userId = await makeUser("event-race");
    const [event] = await db
      .insert(clubEvents)
      .values({
        title: "Concurrent event",
        slug: `concurrent-event-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "workshop",
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        capacity: 5,
        status: "scheduled",
      })
      .returning();
    eventIds.push(event.id);
    const caller = appRouter.createCaller(ctxFor(userId));

    const results = await Promise.all([
      caller.events.register({ eventId: event.id }),
      caller.events.register({ eventId: event.id }),
    ]);
    expect(results.every((result) => result.registered)).toBe(true);

    const rows = await db.select().from(eventRegistrations).where(eq(eventRegistrations.eventId, event.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(userId);
  });

  it("keeps one event seat when two members race for the last place", async () => {
    const firstId = await makeUser("event-seat-a");
    const secondId = await makeUser("event-seat-b");
    const [event] = await db
      .insert(clubEvents)
      .values({
        title: "Last seat event",
        slug: `last-seat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "workshop",
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        capacity: 1,
        status: "scheduled",
      })
      .returning();
    eventIds.push(event.id);

    const results = await Promise.allSettled([
      appRouter.createCaller(ctxFor(firstId)).events.register({ eventId: event.id }),
      appRouter.createCaller(ctxFor(secondId)).events.register({ eventId: event.id }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);

    const rows = await db.select().from(eventRegistrations).where(eq(eventRegistrations.eventId, event.id));
    expect(rows).toHaveLength(1);
  });

  it("stores one message when two sends race with the same idempotency key", async () => {
    const authorId = await makeUser("message-race");
    const otherId = await makeUser("message-other");
    const conversationId = await makeConversation([authorId, otherId]);
    const caller = appRouter.createCaller(ctxFor(authorId));
    const key = `race-${Date.now()}`;

    const [first, second] = await Promise.all([
      caller.commons.messages.send({ conversationId, content: "hello once", idempotencyKey: key }),
      caller.commons.messages.send({ conversationId, content: "hello once", idempotencyKey: key }),
    ]);

    expect(first.id).toBe(second.id);
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.idempotencyKey, key)));
    expect(rows).toHaveLength(1);

    const retry = await caller.commons.messages.send({ conversationId, content: "hello once", idempotencyKey: key });
    expect(retry.id).toBe(first.id);

    const another = await caller.commons.messages.send({ conversationId, content: "hello again", idempotencyKey: `${key}-b` });
    expect(another.id).not.toBe(first.id);
  });
});

describe("polling recovery after a disconnect", () => {
  it("returns messages sent while a client was offline, without duplicates", async () => {
    const authorId = await makeUser("poll-author");
    const readerId = await makeUser("poll-reader");
    const conversationId = await makeConversation([authorId, readerId]);
    const author = appRouter.createCaller(ctxFor(authorId));
    const reader = appRouter.createCaller(ctxFor(readerId));

    const first = await author.commons.messages.send({ conversationId, content: "first", idempotencyKey: `poll-${Date.now()}-a` });
    const before = await reader.commons.messages.list({ conversationId, limit: 50 });
    expect(before.map((row) => row.id)).toContain(first.id);

    // The reader is offline here. The sender writes two messages; the transport
    // is the authorised 4 s poll, not a Supabase Realtime subscription.
    const secondKey = `poll-${Date.now()}-b`;
    const second = await author.commons.messages.send({ conversationId, content: "while offline", idempotencyKey: secondKey });
    await author.commons.messages.send({ conversationId, content: "and another", idempotencyKey: `${secondKey}-c` });

    const after = await reader.commons.messages.list({ conversationId, limit: 50 });
    const ids = after.map((row) => row.id);
    expect(ids).toContain(second.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.filter((row) => row.content === "while offline")).toHaveLength(1);

    // A retry after reconnect reuses the same row instead of adding a copy.
    const retry = await author.commons.messages.send({ conversationId, content: "while offline", idempotencyKey: secondKey });
    expect(retry.id).toBe(second.id);
    const final = await reader.commons.messages.list({ conversationId, limit: 50 });
    expect(final.filter((row) => row.content === "while offline")).toHaveLength(1);
  });
});

describe("member settings", () => {
  it("updates profile fields and notification preferences for the caller", async () => {
    const userId = await makeUser("settings");
    const caller = appRouter.createCaller(ctxFor(userId));

    const updated = await caller.profile.update({
      displayName: "Settings Member",
      bio: "Builds small tools.",
      dailyGoal: 3,
    });
    expect(updated?.displayName).toBe("Settings Member");
    expect(updated?.dailyGoal).toBe(3);

    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId));
    expect(profile?.displayName).toBe("Settings Member");
    expect(profile?.bio).toBe("Builds small tools.");

    await caller.commons.notificationPrefs.update({ replies: false, dms: false, quietHoursStart: "22:00", quietHoursEnd: "06:00" });
    const prefs = await caller.commons.notificationPrefs.get();
    expect(prefs.replies).toBe(false);
    expect(prefs.dms).toBe(false);
    expect(prefs.mentions).toBe(true);
    expect(prefs.quietHoursStart).toBe("22:00");
    expect(prefs.quietHoursEnd).toBe("06:00");

    await expect(
      appRouter.createCaller(ctxFor(null)).profile.update({ displayName: "Guest" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
