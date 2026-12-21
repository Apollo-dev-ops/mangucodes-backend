import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, count, eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { conversationMembers, conversations, userBlocks, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { directConversationKey } from "../server/commons/permissions";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const conversationIds: number[] = [];
let aliceId = 0;
let bobId = 0;
let carolId = 0;

const ctxFor = (id: number) =>
  ({
    user: {
      id,
      openId: `user-${id}`,
      email: `user${id}@example.test`,
      name: "Direct test",
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  }) as TrpcContext;

const callerFor = (id: number) => appRouter.createCaller(ctxFor(id));

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-direct-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

async function directRows(a: number, b: number) {
  const rows = await db
    .select({ id: conversations.id, dmKey: conversations.dmKey })
    .from(conversations)
    .where(eq(conversations.dmKey, directConversationKey(a, b)));
  for (const row of rows) if (!conversationIds.includes(row.id)) conversationIds.push(row.id);
  return rows;
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  aliceId = await makeUser("Direct Alice");
  bobId = await makeUser("Direct Bob");
  carolId = await makeUser("Direct Carol");
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) {
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (userIds.length) {
    await db.delete(userBlocks).where(inArray(userBlocks.blockerId, userIds));
    await db.delete(userBlocks).where(inArray(userBlocks.blockedId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("one direct conversation per pair (P3-13)", () => {
  it("reuses the conversation on a second call", async () => {
    const first = await callerFor(aliceId).commons.conversations.createDirect({ userId: bobId });
    conversationIds.push(first.id);
    const second = await callerFor(aliceId).commons.conversations.createDirect({ userId: bobId });
    expect(second.id).toBe(first.id);
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
    // Two memberships, one for each side.
    const rows = await db
      .select({ c: count() })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, first.id));
    expect(Number(rows[0].c)).toBe(2);
  });

  it("gives the same conversation for the reversed order", async () => {
    const [existing] = await directRows(aliceId, bobId);
    const reversed = await callerFor(bobId).commons.conversations.createDirect({ userId: aliceId });
    expect(reversed.id).toBe(existing.id);
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
  });

  it("keeps one conversation when five requests run at the same time from both sides", async () => {
    const results = await Promise.allSettled([
      callerFor(bobId).commons.conversations.createDirect({ userId: aliceId }),
      callerFor(aliceId).commons.conversations.createDirect({ userId: bobId }),
      callerFor(bobId).commons.conversations.createDirect({ userId: aliceId }),
      callerFor(aliceId).commons.conversations.createDirect({ userId: bobId }),
      callerFor(bobId).commons.conversations.createDirect({ userId: aliceId }),
    ]);
    const ids = results.map((result) => {
      expect(result.status).toBe("fulfilled");
      return (result as PromiseFulfilledResult<{ id: number }>).value.id;
    });
    expect(new Set(ids).size).toBe(1);
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
  });

  it("refuses a second row with the same key at the database level", async () => {
    const key = directConversationKey(aliceId, bobId);
    let failure: unknown = null;
    try {
      await db.insert(conversations).values({ kind: "direct", title: null, dmKey: key });
    } catch (error) {
      failure = error;
    }
    // 23505 is PostgreSQL's unique_violation: the index, not the app, said no.
    const code = (failure as { cause?: { code?: string }; code?: string })?.cause?.code ?? (failure as { code?: string })?.code;
    expect(code).toBe("23505");
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
  });

  it("refuses a blocked pair and creates no row", async () => {
    await db.insert(userBlocks).values({ blockerId: aliceId, blockedId: carolId });
    await expect(callerFor(aliceId).commons.conversations.createDirect({ userId: carolId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callerFor(carolId).commons.conversations.createDirect({ userId: aliceId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await directRows(aliceId, carolId)).toHaveLength(0);
    // Clear the block: the later group test puts these two in one group, and
    // group creation now refuses a blocked pair.
    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, aliceId), eq(userBlocks.blockedId, carolId)));
  });

  it("does not reopen a declined request", async () => {
    const [existing] = await directRows(aliceId, bobId);
    await db
      .update(conversationMembers)
      .set({ requestStatus: "declined" })
      .where(and(eq(conversationMembers.conversationId, existing.id), eq(conversationMembers.userId, bobId)));
    // A new request must not start a new thread, and must not reopen the old one.
    await expect(callerFor(aliceId).commons.conversations.createDirect({ userId: bobId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callerFor(bobId).commons.conversations.createDirect({ userId: aliceId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
  });

  it("keeps the conversation out of an outsider's view", async () => {
    const [existing] = await directRows(aliceId, bobId);
    await expect(callerFor(carolId).commons.messages.list({ conversationId: existing.id, limit: 5 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("leaves group conversations unaffected", async () => {
    const first = await callerFor(aliceId).commons.conversations.createGroup({ title: "Study group", userIds: [bobId, carolId] });
    const second = await callerFor(aliceId).commons.conversations.createGroup({ title: "Study group", userIds: [bobId, carolId] });
    conversationIds.push(first.id, second.id);
    expect(first.id).not.toBe(second.id);
    const rows = await db
      .select({ kind: conversations.kind, dmKey: conversations.dmKey })
      .from(conversations)
      .where(inArray(conversations.id, [first.id, second.id]));
    expect(rows).toEqual([
      { kind: "group", dmKey: null },
      { kind: "group", dmKey: null },
    ]);
    // A group never takes the pair key, so direct messages still work.
    expect(await directRows(aliceId, bobId)).toHaveLength(1);
  });
});
