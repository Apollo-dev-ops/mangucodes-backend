import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  commonsCommunities,
  commonsCommunityMembers,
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
const conversationIds: number[] = [];
const messageIds: number[] = [];
const savedItemIds: number[] = [];

let aliceCtx: TrpcContext;
let bobCtx: TrpcContext;
let carolCtx: TrpcContext;
let aliceId = 0;
let bobId = 0;
let carolId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string) {
  const [user] = await db.insert(users).values({ openId: `test-mar-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" }).returning();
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
  db = drizzle(adminPool);
  (globalThis as any).__marPool = adminPool;
  const a = await makeUser("Alice");
  const b = await makeUser("Bob");
  const c = await makeUser("Carol");
  aliceCtx = a.ctx; bobCtx = b.ctx; carolCtx = c.ctx;
  aliceId = a.id; bobId = b.id; carolId = c.id;

  const [directConv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  conversationIds.push(directConv.id);
  await db.insert(conversationMembers).values([{ conversationId: directConv.id, userId: aliceId }, { conversationId: directConv.id, userId: bobId }]);

  const [msg] = await db.insert(messages).values({ conversationId: directConv.id, authorId: aliceId, content: "hello mar" }).returning();
  messageIds.push(msg.id);

  const [si] = await db.insert(savedItems).values({ userId: aliceId, messageId: msg.id, note: "alice note" }).returning();
  savedItemIds.push(si.id);

  const [community] = await db.insert(commonsCommunities).values({ name: "MAR Community", slug: `mar-community-${Date.now()}`, visibility: "private" }).returning();
  communityIds.push(community.id);
  await db.insert(commonsCommunityMembers).values({ communityId: community.id, userId: aliceId, role: "owner" });
});

afterAll(async () => {
  if (!db) return;
  if (savedItemIds.length) await db.delete(savedItems).where(inArray(savedItems.id, savedItemIds));
  if (messageIds.length) await db.delete(messages).where(inArray(messages.id, messageIds));
  if (conversationIds.length) {
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (communityIds.length) {
    await db.delete(commonsCommunityMembers).where(inArray(commonsCommunityMembers.communityId, communityIds));
    await db.delete(commonsCommunities).where(inArray(commonsCommunities.id, communityIds));
  }
  if (userIds.length) {
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
  await (globalThis as any).__marPool?.end();
});

describe("conversation mute/archive/request", () => {
  const convId = () => conversationIds[0];

  it("non-member cannot mute", async () => {
    await expect(callerFor(carolCtx).commons.conversations.setMuted({ conversationId: convId(), muted: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("member can mute and unmute", async () => {
    const res = await callerFor(aliceCtx).commons.conversations.setMuted({ conversationId: convId(), muted: true });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    expect(rows[0]?.muted).toBe(true);
    await callerFor(aliceCtx).commons.conversations.setMuted({ conversationId: convId(), muted: false });
    const rows2 = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    expect(rows2[0]?.muted).toBe(false);
  });

  it("member can archive and unarchive", async () => {
    const res = await callerFor(aliceCtx).commons.conversations.setArchived({ conversationId: convId(), archived: true });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    expect(rows[0]?.archived).toBe(true);
    await callerFor(aliceCtx).commons.conversations.setArchived({ conversationId: convId(), archived: false });
  });

  it("acceptRequest sets requestStatus accepted", async () => {
    // set pending first
    await db.update(conversationMembers).set({ requestStatus: "pending" }).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    const res = await callerFor(aliceCtx).commons.conversations.acceptRequest({ conversationId: convId() });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    expect(rows[0]?.requestStatus).toBe("accepted");
  });

  it("declineRequest sets declined and archived", async () => {
    await db.update(conversationMembers).set({ requestStatus: "pending", archived: false }).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    const res = await callerFor(aliceCtx).commons.conversations.declineRequest({ conversationId: convId() });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, convId()), eq(conversationMembers.userId, aliceId)));
    expect(rows[0]?.requestStatus).toBe("declined");
    expect(rows[0]?.archived).toBe(true);
  });

  it("anonymous cannot mute", async () => {
    const anonCtx: TrpcContext = { user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
    await expect(callerFor(anonCtx).commons.conversations.setMuted({ conversationId: convId(), muted: true })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("saved archive", () => {
  it("owner can archive and unarchive saved item", async () => {
    const id = savedItemIds[0];
    const res = await callerFor(aliceCtx).commons.saved.setArchived({ id, archived: true });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(savedItems).where(eq(savedItems.id, id));
    expect(rows[0]?.archived).toBe(true);
    await callerFor(aliceCtx).commons.saved.setArchived({ id, archived: false });
    const rows2 = await db.select().from(savedItems).where(eq(savedItems.id, id));
    expect(rows2[0]?.archived).toBe(false);
  });

  it("non-owner cannot archive another user's saved item", async () => {
    const id = savedItemIds[0];
    await expect(callerFor(bobCtx).commons.saved.setArchived({ id, archived: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("archiving missing item throws NOT_FOUND", async () => {
    await expect(callerFor(aliceCtx).commons.saved.setArchived({ id: 9999999, archived: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("community membership requests", () => {
  const communityId = () => communityIds[0];

  it("requestJoin on private community creates pending member", async () => {
    const res = await callerFor(bobCtx).commons.communities.requestJoin({ communityId: communityId() });
    expect(res.ok).toBe(true);
    expect(res.status).toBe("pending");
    const rows = await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId()), eq(commonsCommunityMembers.userId, bobId)));
    expect(rows[0]?.status).toBe("pending");
  });

  it("requestJoin again returns existing status", async () => {
    const res = await callerFor(bobCtx).commons.communities.requestJoin({ communityId: communityId() });
    expect(res.status).toBe("pending");
  });

  it("non-manager cannot approve member", async () => {
    await expect(callerFor(carolCtx).commons.communities.approveMember({ communityId: communityId(), userId: bobId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("non-manager cannot reject member", async () => {
    await expect(callerFor(carolCtx).commons.communities.rejectMember({ communityId: communityId(), userId: bobId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("owner can approve pending member", async () => {
    const res = await callerFor(aliceCtx).commons.communities.approveMember({ communityId: communityId(), userId: bobId });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId()), eq(commonsCommunityMembers.userId, bobId)));
    expect(rows[0]?.status).toBe("active");
    expect(rows[0]?.approvedBy).toBe(aliceId);
  });

  it("owner can reject a member", async () => {
    // make carol pending
    await callerFor(carolCtx).commons.communities.requestJoin({ communityId: communityId() });
    const res = await callerFor(aliceCtx).commons.communities.rejectMember({ communityId: communityId(), userId: carolId });
    expect(res.ok).toBe(true);
    const rows = await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId()), eq(commonsCommunityMembers.userId, carolId)));
    expect(rows[0]?.status).toBe("rejected");
  });

  it("anonymous cannot requestJoin", async () => {
    const anonCtx: TrpcContext = { user: null, bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
    await expect(callerFor(anonCtx).commons.communities.requestJoin({ communityId: communityId() })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});