import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { conversationMembers, conversations, messages, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const conversationIds: number[] = [];
let me: TrpcContext;
let myId = 0;
let otherId = 0;

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-inbox-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user.id;
}

const ctxFor = (id: number) => ({
  user: { id, openId: `user-${id}`, email: `user${id}@example.test`, name: "Inbox", loginMethod: "email/password", role: "user", isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
  bot: null,
  req: { protocol: "https", headers: {} } as TrpcContext["req"],
  res: {} as TrpcContext["res"],
}) as TrpcContext;

async function makeConversation(kind: "direct" | "group", requestStatus: "accepted" | "declined" = "accepted") {
  const [conv] = await db.insert(conversations).values({ kind }).returning();
  conversationIds.push(conv.id);
  return conv.id;
}

async function addMessage(conversationId: number, authorId: number, content: string, createdAt?: Date) {
  await db.insert(messages).values({ conversationId, authorId, content, ...(createdAt ? { createdAt } : {}) });
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  myId = await makeUser("Inbox me");
  otherId = await makeUser("Inbox other");
  me = ctxFor(myId);
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("conversations.list inbox data", () => {
  it("returns preview, unread count and own message count for each conversation", async () => {
    const older = await makeConversation("group");
    await db.insert(conversationMembers).values([
      { conversationId: older, userId: myId, lastReadAt: new Date(Date.now() - 60_000) },
      { conversationId: older, userId: otherId },
    ]);
    await addMessage(older, otherId, "old message", new Date(Date.now() - 120_000));
    await addMessage(older, otherId, "fresh message", new Date(Date.now() - 30_000));

    const mine = await makeConversation("direct");
    await db.insert(conversationMembers).values([
      { conversationId: mine, userId: myId },
      { conversationId: mine, userId: otherId },
    ]);
    await addMessage(mine, myId, "I started this");

    const rows = await appRouter.createCaller(me).commons.conversations.list();
    const byId = new Map(rows.map((row) => [row.id, row]));

    const group = byId.get(older);
    expect(group).toBeDefined();
    expect(group?.lastMessagePreview).toBe("fresh message");
    // Only the message after lastReadAt counts, and never my own message.
    expect(group?.unreadCount).toBe(1);
    expect(group?.myMessageCount).toBe(0);
    expect(group?.isRequest).toBe(false);

    const direct = byId.get(mine);
    expect(direct?.lastMessagePreview).toBe("I started this");
    expect(direct?.unreadCount).toBe(0);
    expect(direct?.myMessageCount).toBe(1);
    // A direct request with no message from me is still shown as a request.
    expect(direct?.isRequest).toBe(false);
  });

  it("counts every message as unread when the member has never read the conversation", async () => {
    const conv = await makeConversation("group");
    await db.insert(conversationMembers).values([
      { conversationId: conv, userId: myId },
      { conversationId: conv, userId: otherId },
    ]);
    await addMessage(conv, otherId, "one");
    await addMessage(conv, otherId, "two");
    await addMessage(conv, myId, "mine");

    const rows = await appRouter.createCaller(me).commons.conversations.list();
    const row = rows.find((entry) => entry.id === conv);
    expect(row?.unreadCount).toBe(2);
    expect(row?.myMessageCount).toBe(1);
  });

  it("hides a declined conversation but keeps the sender's own view", async () => {
    const conv = await makeConversation("direct");
    await db.insert(conversationMembers).values([
      { conversationId: conv, userId: myId, requestStatus: "accepted" },
      { conversationId: conv, userId: otherId, requestStatus: "declined" },
    ]);
    await addMessage(conv, myId, "hello?");

    const senderRows = await appRouter.createCaller(me).commons.conversations.list();
    expect(senderRows.some((row) => row.id === conv)).toBe(true);

    const recipientRows = await appRouter.createCaller(ctxFor(otherId)).commons.conversations.list();
    expect(recipientRows.some((row) => row.id === conv)).toBe(false);
  });

  it("returns an empty inbox for a user with no conversation", async () => {
    const lonely = await makeUser("Inbox lonely");
    const rows = await appRouter.createCaller(ctxFor(lonely)).commons.conversations.list();
    expect(rows).toEqual([]);
  });
});
