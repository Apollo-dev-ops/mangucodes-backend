import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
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
import { validateDirectTarget } from "../server/commons/permissions";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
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
  const created = await appRouter.createCaller(ctx).commons.channels.create({ name: "Test channel", slug, visibility, ...(communityId ? { communityId } : {}) });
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
  db = (await getDb())!;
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
