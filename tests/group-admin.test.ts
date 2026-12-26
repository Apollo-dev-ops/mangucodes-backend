import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../server/db";
import { users, profiles, conversations, conversationMembers } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const conversationIds: number[] = [];

let ownerCtx: TrpcContext;
let memberCtx: TrpcContext;
let ownerId = 0;
let memberId = 0;
let convId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string) {
  const [user] = await db.insert(users).values({ openId: `test-ga-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" }).returning();
  userIds.push(user.id);
  const username = `${name.toLowerCase()}-${Date.now().toString().slice(-6)}-${user.id}`;
  await db.insert(profiles).values({ userId: user.id, displayName: name, username, avatar: "bot" });
  const ctx: TrpcContext = { user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"], bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
  return { ctx, id: user.id };
}

beforeAll(async () => {
  db = (await getDb())!;
  const o = await makeUser("Owner");
  const m = await makeUser("Member");
  ownerCtx = o.ctx; memberCtx = m.ctx; ownerId = o.id; memberId = m.id;
  const [conv] = await db.insert(conversations).values({ kind: "group", title: "Test Group" }).returning();
  conversationIds.push(conv.id); convId = conv.id;
  await db.insert(conversationMembers).values([
    { conversationId: convId, userId: ownerId, role: "owner" },
    { conversationId: convId, userId: memberId, role: "member" },
  ]);
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) {
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (userIds.length) {
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("group admin", () => {
  it("owner can promote member to admin", async () => {
    const res = await callerFor(ownerCtx).rbac.group.assignRole({ conversationId: convId, userId: memberId, role: "admin" });
    expect(res.ok).toBe(true);
  });
  it("member cannot promote", async () => {
    await expect(callerFor(memberCtx).rbac.group.assignRole({ conversationId: convId, userId: ownerId, role: "member" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("last owner protected", async () => {
    await expect(callerFor(ownerCtx).rbac.group.assignRole({ conversationId: convId, userId: ownerId, role: "member" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("members list accessible to member", async () => {
    const list = await callerFor(memberCtx).rbac.group.members({ conversationId: convId });
    expect(list.length).toBe(2);
  });
});