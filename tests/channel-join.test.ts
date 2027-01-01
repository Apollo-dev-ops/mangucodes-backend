import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import {
  channelMembers,
  channels,
  commonsCommunities,
  commonsCommunityMembers,
  conversationMembers,
  conversations,
  userBlocks,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { addChannelMembership, validateDirectTarget, type Db } from "../server/commons/permissions";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
const userIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];
const communityIds: number[] = [];
let owner: TrpcContext;
let ownerId = 0;
let guestId = 0;
let blockedId = 0;

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-channel-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

const ctxFor = (id: number) => ({
  user: { id, openId: `user-${id}`, email: `user${id}@example.test`, name: "Channel", loginMethod: "email/password", role: "user", isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
  bot: null,
  req: { protocol: "https", headers: {} } as TrpcContext["req"],
  res: {} as TrpcContext["res"],
}) as TrpcContext;

async function createChannel(ctx: TrpcContext, visibility: "public" | "private", communityId?: number) {
  const slug = `test-channel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const adminCtx = { ...ctx, user: { ...ctx.user!, role: "admin" } } as TrpcContext;
  const created = await appRouter.createCaller(adminCtx).commons.channels.create({ name: "Test channel", slug, visibility, ...(communityId ? { communityId } : {}) });
  channelIds.push(created.id);
  const [conv] = await db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.channelId, created.id), eq(conversations.kind, "channel"))).limit(1);
  if (conv) conversationIds.push(conv.id);
  return { channelId: created.id, conversationId: conv?.id ?? 0 };
}

async function membershipRows(channelId: number, userId: number) {
  const channelRow = await db.select({ id: channelMembers.id }).from(channelMembers).where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)));
  const [conv] = await db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.channelId, channelId), eq(conversations.kind, "channel"))).limit(1);
  const conversationRow = conv
    ? await db.select({ id: conversationMembers.id }).from(conversationMembers).where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, userId)))
    : [];
  return { channelRows: channelRow.length, conversationRows: conversationRow.length };
}

beforeAll(async () => {
  const _ad = makeAdminDb(); db = _ad.db;
  if (!db) throw new Error("no db");
  ownerId = await makeUser("Channel owner");
  guestId = await makeUser("Channel guest");
  blockedId = await makeUser("Channel blocked");
  owner = ctxFor(ownerId);
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
  if (channelIds.length) await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
  if (communityIds.length) {
    await db.delete(commonsCommunityMembers).where(inArray(commonsCommunityMembers.communityId, communityIds));
    await db.delete(commonsCommunities).where(inArray(commonsCommunities.id, communityIds));
  }
  if (userIds.length) {
    await db.delete(userBlocks).where(inArray(userBlocks.blockerId, userIds));
    await db.delete(userBlocks).where(inArray(userBlocks.blockedId, userIds));
  }
  if (conversationIds.length) await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  if (channelIds.length) await db.delete(channels).where(inArray(channels.id, channelIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("channel join and leave", () => {
  it("writes both membership rows when a user joins a public channel", async () => {
    const { channelId } = await createChannel(owner, "public");
    expect((await membershipRows(channelId, ownerId)).conversationRows).toBe(1);

    await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId });
    const rows = await membershipRows(channelId, guestId);
    expect(rows.channelRows).toBe(1);
    expect(rows.conversationRows).toBe(1);
  });

  it("keeps mute and archive working for a joined member", async () => {
    const { channelId, conversationId } = await createChannel(owner, "public");
    await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId });

    await appRouter.createCaller(ctxFor(guestId)).commons.conversations.setMuted({ conversationId, muted: true });
    const [row] = await db
      .select({ muted: conversationMembers.muted })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, guestId)));
    expect(row?.muted).toBe(true);
  });

  it("removes both membership rows on leave", async () => {
    const { channelId } = await createChannel(owner, "public");
    await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId });
    await appRouter.createCaller(ctxFor(guestId)).commons.channels.leave({ channelId });
    const rows = await membershipRows(channelId, guestId);
    expect(rows).toEqual({ channelRows: 0, conversationRows: 0 });
  });

  it("refuses a private channel to an outsider and allows an active community member", async () => {
    const [community] = await db
      .insert(commonsCommunities)
      .values({ name: "Test community", slug: `test-community-${Date.now()}`, visibility: "private" })
      .returning();
    communityIds.push(community.id);
    await db.insert(commonsCommunityMembers).values({ communityId: community.id, userId: ownerId, role: "owner", status: "active" });
    await db.insert(commonsCommunityMembers).values({ communityId: community.id, userId: guestId, role: "member", status: "active" });
    const { channelId } = await createChannel(owner, "private", community.id);

    await expect(appRouter.createCaller(ctxFor(blockedId)).commons.channels.join({ channelId })).rejects.toThrow(/access/i);
    await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId });
    expect((await membershipRows(channelId, guestId)).conversationRows).toBe(1);
  });

  it("stops a blocker from starting a direct conversation with the blocked user", async () => {
    await db.insert(userBlocks).values({ blockerId: ownerId, blockedId });
    await expect(validateDirectTarget(db, ownerId, blockedId)).rejects.toThrow(/cannot message/i);
    // The other direction was already blocked before this change.
    await expect(validateDirectTarget(db, blockedId, ownerId)).rejects.toThrow(/cannot message/i);
  });
});

describe("channel membership is conflict-safe (H2)", () => {
  it("treats a repeated join as a success with one row each", async () => {
    const { channelId } = await createChannel(owner, "public");
    const guest = ctxFor(guestId);
    await appRouter.createCaller(guest).commons.channels.join({ channelId });
    await expect(appRouter.createCaller(guest).commons.channels.join({ channelId })).resolves.toEqual({
      ok: true,
      channelId,
    });
    expect(await membershipRows(channelId, guestId)).toEqual({ channelRows: 1, conversationRows: 1 });
  });

  it("accepts two simultaneous joins without surfacing 23505", async () => {
    const { channelId } = await createChannel(owner, "public");
    const guest = ctxFor(guestId);
    const results = await Promise.allSettled([
      appRouter.createCaller(guest).commons.channels.join({ channelId }),
      appRouter.createCaller(guest).commons.channels.join({ channelId }),
    ]);
    for (const result of results) {
      expect(result.status).toBe("fulfilled");
    }
    expect(await membershipRows(channelId, guestId)).toEqual({ channelRows: 1, conversationRows: 1 });
  });

  it("does not raise when both membership rows already exist", async () => {
    const { channelId, conversationId } = await createChannel(owner, "public");
    await db.insert(channelMembers).values({ channelId, userId: guestId }).onConflictDoNothing();
    await db.insert(conversationMembers).values({ conversationId, userId: guestId, requestStatus: "accepted" }).onConflictDoNothing();
    await expect(appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId })).resolves.toBeTruthy();
    expect(await membershipRows(channelId, guestId)).toEqual({ channelRows: 1, conversationRows: 1 });
  });

  it("keeps two direct calls to the helper at one row each", async () => {
    const { channelId } = await createChannel(owner, "public");
    await addChannelMembership(db, channelId, guestId);
    await addChannelMembership(db, channelId, guestId);
    expect(await membershipRows(channelId, guestId)).toEqual({ channelRows: 1, conversationRows: 1 });
  });

  it("writes both membership rows in one transaction", async () => {
    const calls: string[] = [];
    const tx = {
      insert: () => ({
        values: () => ({
          onConflictDoNothing: async () => {
            calls.push("insert");
          },
        }),
      }),
      select: () => ({ from: () => ({ where: async () => [{ id: 42 }] }) }),
    };
    const fakeDb = {
      transaction: async (fn: (t: unknown) => Promise<void>) => {
        calls.push("begin");
        await fn(tx);
        calls.push("commit");
      },
    } as unknown as Db;

    await addChannelMembership(fakeDb, 1, 2);
    // One channel row and one conversation row, inside the same transaction.
    expect(calls).toEqual(["begin", "insert", "insert", "commit"]);
  });

  it("does not commit when the conversation insert fails", async () => {
    const calls: string[] = [];
    let inserted = 0;
    const tx = {
      insert: () => ({
        values: () => ({
          onConflictDoNothing: async () => {
            inserted += 1;
            if (inserted === 2) throw new Error("conversation insert failed");
            calls.push("insert");
          },
        }),
      }),
      select: () => ({ from: () => ({ where: async () => [{ id: 42 }] }) }),
    };
    const fakeDb = {
      transaction: async (fn: (t: unknown) => Promise<void>) => {
        calls.push("begin");
        await fn(tx);
        calls.push("commit");
      },
    } as unknown as Db;

    await expect(addChannelMembership(fakeDb, 1, 2)).rejects.toThrow(/conversation insert failed/);
    // The first insert ran, but the transaction never committed, so the
    // database discards it: no half-written membership.
    expect(calls).toEqual(["begin", "insert"]);
    expect(calls).not.toContain("commit");
  });
});
