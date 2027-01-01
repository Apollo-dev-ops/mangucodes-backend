import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  commonsCommunities,
  commonsCommunityMembers,
  channels,
  channelMembers,
  conversations,
  conversationMembers,
  messages,
  savedItems,
  users,
  profiles,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: any;
const userIds: number[] = [];
const communityIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];
const messageIds: number[] = [];

let aliceCtx: TrpcContext;
let bobCtx: TrpcContext;
let carolCtx: TrpcContext;
let aliceId = 0;
let bobId = 0;
let carolId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string) {
  const [user] = await db.insert(users).values({ openId: `test-cp-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" }).returning();
  userIds.push(user.id);
  const username = `${name.toLowerCase()}-${Date.now().toString().slice(-6)}-${user.id}`;
  await db.insert(profiles).values({ userId: user.id, displayName: name, username, avatar: "bot" });
  const ctx: TrpcContext = {
    user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
  return { ctx, id: user.id };
}

beforeAll(async () => {
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  db = drizzle(adminPool) as any;
  (globalThis as any).__cpPool = adminPool;
  const a = await makeUser("Alice");
  const b = await makeUser("Bob");
  const c = await makeUser("Carol");
  aliceCtx = a.ctx; bobCtx = b.ctx; carolCtx = c.ctx;
  aliceId = a.id; bobId = b.id; carolId = c.id;

  // Community owned by Alice
  const [community] = await db.insert(commonsCommunities).values({ name: "Test Community", slug: `test-community-${Date.now()}` }).returning();
  communityIds.push(community.id);
  await db.insert(commonsCommunityMembers).values({ communityId: community.id, userId: aliceId, role: "owner" });

  // Private channel
  const [channel] = await db.insert(channels).values({ name: "private-ch", slug: `private-ch-${Date.now()}`, communityId: community.id, visibility: "private" }).returning();
  channelIds.push(channel.id);
  await db.insert(channelMembers).values({ channelId: channel.id, userId: bobId });

  // Channel conversation
  const [chConv] = await db.insert(conversations).values({ kind: "channel", channelId: channel.id, title: "private-ch" }).returning();
  conversationIds.push(chConv.id);

  // Direct conversation Alice-Bob
  const [directConv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  conversationIds.push(directConv.id);
  await db.insert(conversationMembers).values([{ conversationId: directConv.id, userId: aliceId }, { conversationId: directConv.id, userId: bobId }]);

  // Message by Alice in direct conv
  const [msg] = await db.insert(messages).values({ conversationId: directConv.id, authorId: aliceId, content: "hello" }).returning();
  messageIds.push(msg.id);
});

afterAll(async () => {
  if (!db) return;
  if (messageIds.length) await db.delete(messages).where(inArray(messages.id, messageIds));
  if (conversationIds.length) {
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (channelIds.length) {
    await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
    await db.delete(channels).where(inArray(channels.id, channelIds));
  }
  if (communityIds.length) {
    await db.delete(commonsCommunityMembers).where(inArray(commonsCommunityMembers.communityId, communityIds));
    await db.delete(commonsCommunities).where(inArray(commonsCommunities.id, communityIds));
  }
  if (userIds.length) {
    await db.delete(savedItems).where(inArray(savedItems.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
  await (globalThis as any).__cpPool?.end();
});

describe("commons permission checks", () => {
  it("blocks non-member from reading private channel messages", async () => {
    const chConv = conversationIds[0];
    await expect(callerFor(carolCtx).commons.messages.list({ conversationId: chConv, limit: 10 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows channel member to read private channel messages", async () => {
    const chConv = conversationIds[0];
    await expect(callerFor(bobCtx).commons.messages.list({ conversationId: chConv, limit: 10 })).resolves.toBeDefined();
  });

  it("blocks non-member from sending to direct conversation", async () => {
    const directConv = conversationIds[1];
    await expect(callerFor(carolCtx).commons.messages.send({ conversationId: directConv, content: "hi" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks non-member from toggling reaction", async () => {
    const msgId = messageIds[0];
    await expect(callerFor(carolCtx).commons.reactions.toggle({ messageId: msgId, emoji: "👍" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks non-member from reading thread replies", async () => {
    const msgId = messageIds[0];
    await expect(callerFor(carolCtx).commons.threads.replies({ parentMessageId: msgId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks non-manager from creating channel in community", async () => {
    const communityId = communityIds[0];
    await expect(callerFor(bobCtx).commons.channels.create({ name: "x", slug: `x-${Date.now()}`, communityId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows community owner to create channel", async () => {
    const communityId = communityIds[0];
    const res = await callerFor(aliceCtx).commons.channels.create({ name: "y", slug: `y-${Date.now()}`, communityId });
    expect(res.id).toBeGreaterThan(0);
    // cleanup
    const convs = await db.select().from(conversations).where(eq(conversations.channelId, res.id));
    for (const c of convs) conversationIds.push(c.id);
    channelIds.push(res.id);
  });

  it("validates target user on createDirect", async () => {
    await expect(callerFor(aliceCtx).commons.conversations.createDirect({ userId: 9999999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("prevents self direct message", async () => {
    await expect(callerFor(aliceCtx).commons.conversations.createDirect({ userId: aliceId })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("blocks saving inaccessible message", async () => {
    const msgId = messageIds[0];
    await expect(callerFor(carolCtx).commons.saved.toggle({ messageId: msgId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks non-member from typing start", async () => {
    const directConv = conversationIds[1];
    await expect(callerFor(carolCtx).commons.typing.start({ conversationId: directConv })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks anonymous access to messages.list", async () => {
    const directConv = conversationIds[1];
    const anonCtx: TrpcContext = { user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
    await expect(callerFor(anonCtx).commons.messages.list({ conversationId: directConv, limit: 10 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
