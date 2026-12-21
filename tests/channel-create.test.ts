import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, count, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { channelMembers, channels, conversationMembers, conversations, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];
let ownerId = 0;
let guestId = 0;

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-chan-create-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

const ctxFor = (id: number) =>
  ({
    user: {
      id,
      openId: `user-${id}`,
      email: `user${id}@example.test`,
      name: "Channel create",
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

const slugFor = () => `create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function createChannel(ctx: TrpcContext, slug: string, name = "Channel create test") {
  const result = await appRouter.createCaller(ctx).commons.channels.create({ name, slug });
  channelIds.push(result.id);
  const convRows = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.channelId, result.id));
  for (const row of convRows) conversationIds.push(row.id);
  return result;
}

/** Count the rows a half-finished create would leave behind. */
async function stateForSlug(slug: string) {
  const channelRows = await db.select({ id: channels.id }).from(channels).where(eq(channels.slug, slug));
  const ids = channelRows.map((row) => row.id);
  const convRows = ids.length
    ? await db.select({ id: conversations.id }).from(conversations).where(inArray(conversations.channelId, ids))
    : [];
  const channelMemberRows = ids.length
    ? await db.select({ id: channelMembers.id }).from(channelMembers).where(inArray(channelMembers.channelId, ids))
    : [];
  const conversationMemberRows = convRows.length
    ? await db.select({ id: conversationMembers.id }).from(conversationMembers).where(inArray(conversationMembers.conversationId, convRows.map((row) => row.id)))
    : [];
  return {
    channels: ids.length,
    conversations: convRows.length,
    channelMembers: channelMemberRows.length,
    conversationMembers: conversationMemberRows.length,
  };
}

/** A real trigger makes the conversation insert fail inside the transaction. */
async function installConversationFailureTrigger() {
  await db.execute(sql.raw(`
    CREATE OR REPLACE FUNCTION commons_test_fail_conversation() RETURNS trigger AS $fn$
    BEGIN
      IF NEW.title LIKE 'FAILCONV%' THEN
        RAISE EXCEPTION 'test: conversation insert failed';
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;
  `));
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_conversation ON commons_conversations;`));
  await db.execute(sql.raw(`CREATE TRIGGER commons_test_fail_conversation BEFORE INSERT ON commons_conversations FOR EACH ROW EXECUTE FUNCTION commons_test_fail_conversation();`));
}

async function removeConversationFailureTrigger() {
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_conversation ON commons_conversations;`));
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS commons_test_fail_conversation();`));
}

/** A real trigger makes the first write (the channel row) fail. */
async function installChannelFailureTrigger() {
  await db.execute(sql.raw(`
    CREATE OR REPLACE FUNCTION commons_test_fail_channel() RETURNS trigger AS $fn$
    BEGIN
      IF NEW.name LIKE 'FAILCHANNEL%' THEN
        RAISE EXCEPTION 'test: channel insert failed';
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;
  `));
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_channel ON commons_channels;`));
  await db.execute(sql.raw(`CREATE TRIGGER commons_test_fail_channel BEFORE INSERT ON commons_channels FOR EACH ROW EXECUTE FUNCTION commons_test_fail_channel();`));
}

async function removeChannelFailureTrigger() {
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_channel ON commons_channels;`));
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS commons_test_fail_channel();`));
}

/** A real trigger makes the creator's conversation membership insert fail. */
async function installMembershipFailureTrigger(failUserId: number) {
  await db.execute(sql.raw(`
    CREATE OR REPLACE FUNCTION commons_test_fail_member() RETURNS trigger AS $fn$
    BEGIN
      IF NEW."userId" = ${Number(failUserId)} THEN
        RAISE EXCEPTION 'test: membership insert failed';
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;
  `));
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_member ON commons_conversation_members;`));
  await db.execute(sql.raw(`CREATE TRIGGER commons_test_fail_member BEFORE INSERT ON commons_conversation_members FOR EACH ROW EXECUTE FUNCTION commons_test_fail_member();`));
}

async function removeMembershipFailureTrigger() {
  await db.execute(sql.raw(`DROP TRIGGER IF EXISTS commons_test_fail_member ON commons_conversation_members;`));
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS commons_test_fail_member();`));
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  ownerId = await makeUser("Channel create owner");
  guestId = await makeUser("Channel create guest");
});

afterAll(async () => {
  if (!db) return;
  await removeConversationFailureTrigger();
  await removeMembershipFailureTrigger();
  await removeChannelFailureTrigger();
  if (conversationIds.length) await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
  if (channelIds.length) await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
  if (conversationIds.length) await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  if (channelIds.length) await db.delete(channels).where(inArray(channels.id, channelIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("channels.create is atomic", () => {
  it("writes the channel, its conversation and both creator memberships together", async () => {
    const slug = slugFor();
    const { id } = await createChannel(ctxFor(ownerId), slug);
    expect(await stateForSlug(slug)).toEqual({
      channels: 1,
      conversations: 1,
      channelMembers: 1,
      conversationMembers: 1,
    });
    // The creator is the member in both rows.
    const [conv] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.channelId, id));
    const [channelRow] = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, id));
    const [conversationRow] = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conv.id));
    expect(channelRow.userId).toBe(ownerId);
    expect(conversationRow.userId).toBe(ownerId);
  });

  it("leaves no rows when the conversation insert fails", async () => {
    const slug = slugFor();
    await installConversationFailureTrigger();
    try {
      await expect(
        appRouter.createCaller(ctxFor(ownerId)).commons.channels.create({ name: `FAILCONV-${slug}`, slug }),
      ).rejects.toThrow();
    } finally {
      await removeConversationFailureTrigger();
    }
    // The channel insert was the first write, and it is gone too.
    expect(await stateForSlug(slug)).toEqual({ channels: 0, conversations: 0, channelMembers: 0, conversationMembers: 0 });
  });

  it("leaves no rows when the creator membership insert fails", async () => {
    const slug = slugFor();
    await installMembershipFailureTrigger(ownerId);
    try {
      await expect(
        appRouter.createCaller(ctxFor(ownerId)).commons.channels.create({ name: `Rollback ${slug}`, slug }),
      ).rejects.toThrow();
    } finally {
      await removeMembershipFailureTrigger();
    }
    // Channel, conversation and the channel membership row all roll back.
    expect(await stateForSlug(slug)).toEqual({ channels: 0, conversations: 0, channelMembers: 0, conversationMembers: 0 });
  });

  it("leaves no rows when the first write, the channel insert, fails", async () => {
    const slug = slugFor();
    await installChannelFailureTrigger();
    try {
      await expect(
        appRouter.createCaller(ctxFor(ownerId)).commons.channels.create({ name: `FAILCHANNEL-${slug}`, slug }),
      ).rejects.toThrow();
    } finally {
      await removeChannelFailureTrigger();
    }
    expect(await stateForSlug(slug)).toEqual({ channels: 0, conversations: 0, channelMembers: 0, conversationMembers: 0 });
  });

  it("keeps two parallel creates separate and complete", async () => {
    const slugA = slugFor();
    const slugB = slugFor();
    const results = await Promise.allSettled([
      appRouter.createCaller(ctxFor(ownerId)).commons.channels.create({ name: "Race A", slug: slugA }),
      appRouter.createCaller(ctxFor(ownerId)).commons.channels.create({ name: "Race B", slug: slugB }),
    ]);
    for (const result of results) {
      expect(result.status).toBe("fulfilled");
      channelIds.push((result as PromiseFulfilledResult<{ id: number }>).value.id);
    }
    expect(await stateForSlug(slugA)).toEqual({ channels: 1, conversations: 1, channelMembers: 1, conversationMembers: 1 });
    expect(await stateForSlug(slugB)).toEqual({ channels: 1, conversations: 1, channelMembers: 1, conversationMembers: 1 });
    // No conversation points at the other channel.
    const idA = (results[0] as PromiseFulfilledResult<{ id: number }>).value.id;
    const idB = (results[1] as PromiseFulfilledResult<{ id: number }>).value.id;
    const [convA] = await db.select({ channelId: conversations.channelId }).from(conversations).where(eq(conversations.channelId, idA));
    const [convB] = await db.select({ channelId: conversations.channelId }).from(conversations).where(eq(conversations.channelId, idB));
    expect(convA.channelId).toBe(idA);
    expect(convB.channelId).toBe(idB);
  });

  it("refuses a join that runs before the create transaction commits", async () => {
    const slug = slugFor();
    let seen: unknown = null;
    await expect(
      db.transaction(async (tx) => {
        const [channel] = await tx.insert(channels).values({ name: "Uncommitted", slug }).returning();
        const [conv] = await tx.insert(conversations).values({ kind: "channel", channelId: channel.id, title: "Uncommitted" }).returning();
        channelIds.push(channel.id);
        conversationIds.push(conv.id);
        // The channel is invisible outside this transaction, so the join must
        // fail cleanly instead of writing a dangling membership row.
        try {
          await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId: channel.id });
        } catch (error) {
          seen = error;
        }
        throw new Error("rollback on purpose");
      }),
    ).rejects.toThrow(/rollback on purpose/);
    expect(String((seen as Error)?.message)).toMatch(/not found/i);
    // The rolled-back channel and conversation are gone, so the join wrote nothing.
    expect(await stateForSlug(slug)).toEqual({ channels: 0, conversations: 0, channelMembers: 0, conversationMembers: 0 });
  });

  it("lets a join after the commit write exactly one membership pair", async () => {
    const slug = slugFor();
    const { id } = await createChannel(ctxFor(ownerId), slug);
    await appRouter.createCaller(ctxFor(guestId)).commons.channels.join({ channelId: id });
    const rows = await db
      .select({ c: count() })
      .from(channelMembers)
      .where(and(eq(channelMembers.channelId, id), eq(channelMembers.userId, guestId)));
    expect(Number(rows[0].c)).toBe(1);
    const [conv] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.channelId, id));
    const convRows = await db
      .select({ c: count() })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, guestId)));
    expect(Number(convRows[0].c)).toBe(1);
  });
});


describe("channels.create rejects a duplicate slug", () => {
  it("returns CONFLICT and writes no second channel", async () => {
    const slug = slugFor();
    await createChannel(ctxFor(ownerId), slug);
    const before = await db.select({ c: count() }).from(channels).where(eq(channels.slug, slug));
    await expect(createChannel(ctxFor(ownerId), slug)).rejects.toMatchObject({ code: "CONFLICT" });
    const after = await db.select({ c: count() }).from(channels).where(eq(channels.slug, slug));
    expect(Number(after[0].c)).toBe(Number(before[0].c));
  });
});
