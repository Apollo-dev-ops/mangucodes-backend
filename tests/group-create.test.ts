import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, count, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { conversationMembers, conversations, userBlocks, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { MAX_GROUP_PARTICIPANTS } from "../server/commons/permissions";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const conversationIds: number[] = [];
let ownerId = 0;
let memberA = 0;
let memberB = 0;
let memberC = 0;
let memberD = 0;

const ctxFor = (id: number) =>
  ({
    user: {
      id,
      openId: `user-${id}`,
      email: `user${id}@example.test`,
      name: "Group test",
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
const titleFor = (label: string) => `Group ${label} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-group-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

/** Every group conversation with this title, with its membership rows. */
async function rowsForTitle(title: string) {
  const convs = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.title, title));
  const ids = convs.map((row) => row.id);
  const members = ids.length
    ? await db.select({ conversationId: conversationMembers.conversationId, userId: conversationMembers.userId }).from(conversationMembers).where(inArray(conversationMembers.conversationId, ids))
    : [];
  for (const id of ids) if (!conversationIds.includes(id)) conversationIds.push(id);
  return { conversationIds: ids, members };
}

async function membershipCountForUser(userId: number) {
  const rows = await db.select({ c: count() }).from(conversationMembers).where(eq(conversationMembers.userId, userId));
  return Number(rows[0].c);
}

async function installConversationFailureTrigger() {
  await db.execute(sql.raw(`
    CREATE OR REPLACE FUNCTION commons_test_fail_group_conversation() RETURNS trigger AS $fn$
    BEGIN
      IF NEW.title LIKE 'FAILGROUP%' THEN
        RAISE EXCEPTION 'test: group conversation insert failed';
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;
  `));
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_group_conversation ON commons_conversations;`));
  await db.execute(sql.raw(`CREATE TRIGGER commons_test_fail_group_conversation BEFORE INSERT ON commons_conversations FOR EACH ROW EXECUTE FUNCTION commons_test_fail_group_conversation();`));
}

async function removeConversationFailureTrigger() {
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_group_conversation ON commons_conversations;`));
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS commons_test_fail_group_conversation();`));
}

async function installMembershipFailureTrigger(failUserId: number) {
  await db.execute(sql.raw(`
    CREATE OR REPLACE FUNCTION commons_test_fail_group_member() RETURNS trigger AS $fn$
    BEGIN
      IF NEW."userId" = ${Number(failUserId)} THEN
        RAISE EXCEPTION 'test: group membership insert failed';
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;
  `));
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_group_member ON commons_conversation_members;`));
  await db.execute(sql.raw(`CREATE TRIGGER commons_test_fail_group_member BEFORE INSERT ON commons_conversation_members FOR EACH ROW EXECUTE FUNCTION commons_test_fail_group_member();`));
}

async function removeMembershipFailureTrigger() {
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_group_member ON commons_conversation_members;`));
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS commons_test_fail_group_member();`));
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  ownerId = await makeUser("Group owner");
  memberA = await makeUser("Group member A");
  memberB = await makeUser("Group member B");
  memberC = await makeUser("Group member C");
  memberD = await makeUser("Group member D");
});

afterAll(async () => {
  if (!db) return;
  await removeConversationFailureTrigger();
  await removeMembershipFailureTrigger();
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

describe("createGroup is atomic and checked", () => {
  it("creates the group with the creator and each member once", async () => {
    const title = titleFor("basic");
    const { id } = await callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberB, memberC] });
    conversationIds.push(id);
    const { conversationIds: ids, members } = await rowsForTitle(title);
    expect(ids).toEqual([id]);
    expect(members.map((row) => row.userId).sort((a, b) => a - b)).toEqual([ownerId, memberA, memberB, memberC].sort((a, b) => a - b));
    expect(members).toHaveLength(4);
  });

  it("rejects an unknown participant and writes nothing", async () => {
    const title = titleFor("unknown");
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, 9999999] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
  });

  it("rejects a duplicate participant and writes nothing", async () => {
    const title = titleFor("duplicate");
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberA] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
  });

  it("rejects the creator in the list and non-positive ids", async () => {
    const title = titleFor("self");
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [ownerId] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [-1] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
  });

  it("enforces the documented participant cap, creator included", async () => {
    expect(MAX_GROUP_PARTICIPANTS).toBe(50);
    const title = titleFor("cap");
    // 50 other people plus the creator is 51: the handler refuses it.
    const fiftyOthers = Array.from({ length: MAX_GROUP_PARTICIPANTS }, (_, index) => 800000 + index);
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: fiftyOthers })).rejects.toThrow(/at most 50/i);
    // A larger list fails input validation before any database work.
    const fiftyOneOthers = Array.from({ length: MAX_GROUP_PARTICIPANTS + 1 }, (_, index) => 810000 + index);
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: fiftyOneOthers })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
  });

  it("rejects a group when the creator blocked a member, in either direction", async () => {
    await db.insert(userBlocks).values({ blockerId: ownerId, blockedId: memberD });
    const title = titleFor("blocked owner");
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberD] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);

    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, ownerId), eq(userBlocks.blockedId, memberD)));
    await db.insert(userBlocks).values({ blockerId: memberD, blockedId: ownerId });
    await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberD] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, memberD), eq(userBlocks.blockedId, ownerId)));
  });

  it("rejects a group when two other members block each other", async () => {
    await db.insert(userBlocks).values({ blockerId: memberA, blockedId: memberB });
    const title = titleFor("blocked pair");
    await expect(
      callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberB, memberC] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, memberA), eq(userBlocks.blockedId, memberB)));
    // Without the block the same request succeeds.
    const ok = await callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberB, memberC] });
    conversationIds.push(ok.id);
    expect((await rowsForTitle(title)).members).toHaveLength(4);
  });

  it("leaves no conversation when the group conversation insert fails", async () => {
    await installConversationFailureTrigger();
    const title = `FAILGROUP-${Date.now()}`;
    const before = await membershipCountForUser(ownerId);
    try {
      await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberB] })).rejects.toThrow();
    } finally {
      await removeConversationFailureTrigger();
    }
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
    expect(await membershipCountForUser(ownerId)).toBe(before);
  });

  it("rolls the conversation back when a membership insert fails", async () => {
    await installMembershipFailureTrigger(memberC);
    const title = titleFor("member fail");
    const before = await membershipCountForUser(ownerId);
    try {
      await expect(callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberC] })).rejects.toThrow();
    } finally {
      await removeMembershipFailureTrigger();
    }
    // No conversation row survives, and no membership row is left orphaned.
    expect((await rowsForTitle(title)).conversationIds).toHaveLength(0);
    expect(await membershipCountForUser(ownerId)).toBe(before);
  });

  it("keeps three parallel groups complete and separate", async () => {
    const titles = [titleFor("race 1"), titleFor("race 2"), titleFor("race 3")];
    const results = await Promise.allSettled(
      titles.map((title) => callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA, memberB] })),
    );
    const ids = results.map((result) => {
      expect(result.status).toBe("fulfilled");
      return (result as PromiseFulfilledResult<{ id: number }>).value.id;
    });
    expect(new Set(ids).size).toBe(3);
    for (let index = 0; index < titles.length; index += 1) {
      const { conversationIds: found, members } = await rowsForTitle(titles[index]);
      conversationIds.push(ids[index]);
      expect(found).toEqual([ids[index]]);
      expect(members).toHaveLength(3);
      expect(members.every((row) => row.conversationId === ids[index])).toBe(true);
      expect(members.map((row) => row.userId).sort((a, b) => a - b)).toEqual([ownerId, memberA, memberB].sort((a, b) => a - b));
    }
  });

  it("keeps two simultaneous identical requests as two complete groups", async () => {
    const title = titleFor("same title");
    const results = await Promise.allSettled([
      callerFor(ownerId).commons.conversations.createGroup({ title, userIds: [memberA] }),
      callerFor(memberA).commons.conversations.createGroup({ title, userIds: [ownerId] }),
    ]);
    for (const result of results) {
      expect(result.status).toBe("fulfilled");
      conversationIds.push((result as PromiseFulfilledResult<{ id: number }>).value.id);
    }
    const { conversationIds: found, members } = await rowsForTitle(title);
    expect(found).toHaveLength(2);
    expect(members).toHaveLength(4);
    for (const id of found) {
      const rows = members.filter((row) => row.conversationId === id);
      expect(rows.map((row) => row.userId).sort((a, b) => a - b)).toEqual([ownerId, memberA].sort((a, b) => a - b));
    }
  });
});
