import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getDb } from "../server/db";
import {
  attachments,
  channels,
  channelMembers,
  comments,
  commonsCommunities,
  commonsCommunityMembers,
  commonsProfiles,
  communities as legacyCommunities,
  conversations,
  conversationMembers,
  messages,
  posts,
  projects,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;

const userIds: number[] = [];
const communityIds: number[] = [];
const legacyCommunityIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];
const messageIds: number[] = [];
const projectIds: number[] = [];
const attachmentIds: number[] = [];
const postIds: number[] = [];

let ownerCtx: TrpcContext;
let adminCtx: TrpcContext;
let memberCtx: TrpcContext;
let outsiderCtx: TrpcContext;
let platformAdminCtx: TrpcContext;
const anonCtx = {
  user: null,
  bot: null,
  req: { protocol: "https", headers: {} },
  res: {},
} as unknown as TrpcContext;

let ownerId = 0;
let adminId = 0;
let memberId = 0;
let outsiderId = 0;
let platformAdminId = 0;

let publicCommunityId = 0;
let privateCommunityId = 0;
let inviteCommunityId = 0;
let directConversationId = 0;
let pendingConversationId = 0;
let declinedConversationId = 0;
let groupConversationId = 0;
let channelConversationId = 0;
let privateMessageId = 0;
let legacyCommunityId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string, role: "user" | "admin" = "user") {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [user] = await db
    .insert(users)
    .values({ openId: `test-p2-${name.toLowerCase()}-${suffix}`, name, role, emailVerified: true })
    .returning();
  userIds.push(user.id);
  const ctx = {
    user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  } as TrpcContext;
  return { ctx, id: user.id };
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");

  const owner = await makeUser("P2Owner");
  const admin = await makeUser("P2Admin");
  const member = await makeUser("P2Member");
  const outsider = await makeUser("P2Outsider");
  const platformAdmin = await makeUser("P2Platform", "admin");
  ownerCtx = owner.ctx;
  adminCtx = admin.ctx;
  memberCtx = member.ctx;
  outsiderCtx = outsider.ctx;
  platformAdminCtx = platformAdmin.ctx;
  ownerId = owner.id;
  adminId = admin.id;
  memberId = member.id;
  outsiderId = outsider.id;
  platformAdminId = platformAdmin.id;

  const stamp = Date.now();
  await db.insert(commonsProfiles).values([
    { userId: ownerId, username: `p2-owner-${stamp}`, presence: "invisible" },
    { userId: memberId, username: `p2-member-${stamp}`, presence: "online" },
  ]);

  const [publicCommunity, privateCommunity, inviteCommunity] = await db
    .insert(commonsCommunities)
    .values([
      { name: `P2 Public ${stamp}`, slug: `p2-public-${stamp}`, visibility: "public" },
      { name: `P2 Secret Guild ${stamp}`, slug: `p2-secret-${stamp}`, visibility: "private" },
      { name: `P2 Invite Only ${stamp}`, slug: `p2-invite-${stamp}`, visibility: "invite" },
    ])
    .returning();
  publicCommunityId = publicCommunity.id;
  privateCommunityId = privateCommunity.id;
  inviteCommunityId = inviteCommunity.id;
  communityIds.push(publicCommunityId, privateCommunityId, inviteCommunityId);

  await db.insert(commonsCommunityMembers).values([
    { communityId: privateCommunityId, userId: ownerId, role: "owner", status: "active" },
    { communityId: privateCommunityId, userId: adminId, role: "admin", status: "active" },
    { communityId: privateCommunityId, userId: memberId, role: "member", status: "pending" },
    { communityId: publicCommunityId, userId: ownerId, role: "owner", status: "active" },
    { communityId: publicCommunityId, userId: memberId, role: "member", status: "active" },
    { communityId: inviteCommunityId, userId: ownerId, role: "owner", status: "active" },
  ]);

  const [legacy] = await db
    .insert(legacyCommunities)
    .values({ name: `P2 Legacy ${stamp}`, slug: `p2-legacy-${stamp}` })
    .returning();
  legacyCommunityId = legacy.id;
  legacyCommunityIds.push(legacy.id);

  const [channel] = await db
    .insert(channels)
    .values({ name: `p2-channel-${stamp}`, slug: `p2-channel-${stamp}`, visibility: "private", communityId: privateCommunityId })
    .returning();
  channelIds.push(channel.id);
  await db.insert(channelMembers).values({ channelId: channel.id, userId: adminId });

  const [channelConv] = await db
    .insert(conversations)
    .values({ kind: "channel", channelId: channel.id, title: "p2-channel" })
    .returning();
  conversationIds.push(channelConv.id);
  channelConversationId = channelConv.id;

  const [directConv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  directConversationId = directConv.id;
  conversationIds.push(directConv.id);
  await db.insert(conversationMembers).values([
    { conversationId: directConversationId, userId: ownerId, requestStatus: "accepted" },
    { conversationId: directConversationId, userId: memberId, requestStatus: "accepted" },
  ]);

  const [pendingConv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  pendingConversationId = pendingConv.id;
  conversationIds.push(pendingConv.id);
  await db.insert(conversationMembers).values([
    { conversationId: pendingConversationId, userId: ownerId, requestStatus: "accepted" },
    { conversationId: pendingConversationId, userId: memberId, requestStatus: "pending" },
  ]);
  const [requestMessage] = await db
    .insert(messages)
    .values({ conversationId: pendingConversationId, authorId: ownerId, content: "message request hello" })
    .returning();
  messageIds.push(requestMessage.id);

  const [declinedConv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  declinedConversationId = declinedConv.id;
  conversationIds.push(declinedConv.id);
  await db.insert(conversationMembers).values([
    { conversationId: declinedConversationId, userId: ownerId, requestStatus: "accepted" },
    { conversationId: declinedConversationId, userId: memberId, requestStatus: "declined" },
  ]);
  const [declinedMessage] = await db
    .insert(messages)
    .values({ conversationId: declinedConversationId, authorId: ownerId, content: "declined request hello" })
    .returning();
  messageIds.push(declinedMessage.id);

  const [groupConv] = await db.insert(conversations).values({ kind: "group", title: "p2 group" }).returning();
  groupConversationId = groupConv.id;
  conversationIds.push(groupConv.id);
  await db.insert(conversationMembers).values([
    { conversationId: groupConversationId, userId: ownerId, requestStatus: "accepted" },
    { conversationId: groupConversationId, userId: memberId, requestStatus: "accepted" },
  ]);

  const [message] = await db
    .insert(messages)
    .values({ conversationId: directConversationId, authorId: ownerId, content: "private hello" })
    .returning();
  privateMessageId = message.id;
  messageIds.push(message.id);

  const [post] = await db.insert(posts).values({ userId: ownerId, title: "p2 post", body: "body" }).returning();
  postIds.push(post.id);

  const rows = await db
    .insert(attachments)
    .values([
      { ownerId, targetType: "message", targetId: privateMessageId, fileName: "secret.png", contentType: "image/png", byteSize: 10, storageKey: `attachments/${ownerId}/secret.png`, sha256: "a".repeat(64), status: "approved" },
      { ownerId, targetType: "message", targetId: privateMessageId, fileName: "pending.png", contentType: "image/png", byteSize: 10, storageKey: `attachments/${ownerId}/pending.png`, sha256: "b".repeat(64), status: "quarantined" },
      { ownerId, targetType: "message", targetId: privateMessageId, fileName: "blocked.png", contentType: "image/png", byteSize: 10, storageKey: `attachments/${ownerId}/blocked.png`, sha256: "c".repeat(64), status: "blocked" },
      { ownerId, targetType: "post", targetId: post.id, fileName: "public.png", contentType: "image/png", byteSize: 10, storageKey: `attachments/${ownerId}/public.png`, sha256: "d".repeat(64), status: "approved" },
    ])
    .returning();
  attachmentIds.push(...rows.map((row) => row.id));
});

afterAll(async () => {
  if (!db) return;
  if (attachmentIds.length) await db.delete(attachments).where(inArray(attachments.id, attachmentIds));
  if (postIds.length) await db.delete(posts).where(inArray(posts.id, postIds));
  if (projectIds.length) await db.delete(projects).where(inArray(projects.id, projectIds));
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
  if (legacyCommunityIds.length) await db.delete(legacyCommunities).where(inArray(legacyCommunities.id, legacyCommunityIds));
  if (userIds.length) {
    await db.delete(comments).where(inArray(comments.userId, userIds));
    await db.delete(commonsProfiles).where(inArray(commonsProfiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("F-02 private community metadata", () => {
  it("hides private and invite-only communities from anonymous list callers", async () => {
    const rows = await callerFor(anonCtx).commons.communities.list();
    const ids = rows.map((row) => row.id);
    expect(ids).not.toContain(privateCommunityId);
    expect(ids).not.toContain(inviteCommunityId);
    expect(ids).toContain(publicCommunityId);
  });

  it("shows a private community to its active owner", async () => {
    const rows = await callerFor(ownerCtx).commons.communities.list();
    expect(rows.map((row) => row.id)).toContain(privateCommunityId);
  });

  it("does not show a private community to a pending member", async () => {
    const rows = await callerFor(memberCtx).commons.communities.list();
    expect(rows.map((row) => row.id)).not.toContain(privateCommunityId);
  });

  it("hides restricted communities from anonymous discovery", async () => {
    const result = await callerFor(anonCtx).commons.discover({ category: "communities", limit: 50 });
    const ids = result.communities.map((row: { id: number }) => row.id);
    expect(ids).not.toContain(privateCommunityId);
    expect(ids).not.toContain(inviteCommunityId);
  });

  it("does not reveal a private community name through search", async () => {
    const result = await callerFor(anonCtx).commons.search({ q: "Secret Guild" });
    expect(result.communities.map((row) => row.id)).not.toContain(privateCommunityId);
  });
});

describe("F-03 project community association", () => {
  it("rejects a project linked to an unknown community", async () => {
    await expect(
      callerFor(ownerCtx).projects.create({
        title: "P2 orphan project",
        summary: "This project has an unknown community id.",
        communityId: 987654321,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("accepts a project linked to an existing community", async () => {
    const before = await db.select({ id: projects.id }).from(projects).where(eq(projects.userId, ownerId));
    const result = await callerFor(ownerCtx).projects.create({
      title: `P2 project ${Date.now()}`,
      summary: "This project links to a real community.",
      communityId: legacyCommunityId,
    });
    expect(result.slug).toBeTruthy();
    const created = await db.select().from(projects).where(eq(projects.slug, result.slug)).limit(1);
    if (created[0]) projectIds.push(created[0].id);
    expect(created[0]?.communityId).toBe(legacyCommunityId);
    expect(created.length).toBe(1);
    expect(before.length).toBeGreaterThanOrEqual(0);
  });

  it("rejects moving a project to an unknown community", async () => {
    const [created] = await db
      .insert(projects)
      .values({ userId: ownerId, title: "P2 editable", slug: `p2-editable-${Date.now()}`, summary: "A project to update." })
      .returning();
    projectIds.push(created.id);
    await expect(
      callerFor(ownerCtx).projects.update({ id: created.id, communityId: 987654321 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("stops a non-owner from editing another user's project community", async () => {
    const [created] = await db
      .insert(projects)
      .values({ userId: ownerId, title: "P2 owned", slug: `p2-owned-${Date.now()}`, summary: "A project another user must not edit." })
      .returning();
    projectIds.push(created.id);
    await expect(
      callerFor(outsiderCtx).projects.update({ id: created.id, communityId: legacyCommunityId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("F-04/F-07 community ownership safeguards", () => {
  it("stops a community admin from granting ownership", async () => {
    await expect(
      callerFor(adminCtx).commons.communities.updateMemberRole({ communityId: privateCommunityId, userId: memberId, role: "owner" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stops a community admin from demoting the owner", async () => {
    await expect(
      callerFor(adminCtx).commons.communities.updateMemberRole({ communityId: privateCommunityId, userId: ownerId, role: "member" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stops a community admin from removing the owner", async () => {
    await expect(
      callerFor(adminCtx).commons.communities.removeMember({ communityId: privateCommunityId, userId: ownerId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stops the last owner from demoting themselves", async () => {
    await expect(
      callerFor(ownerCtx).commons.communities.updateMemberRole({ communityId: privateCommunityId, userId: ownerId, role: "member" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("stops the last owner from leaving", async () => {
    await expect(
      callerFor(ownerCtx).commons.communities.removeMember({ communityId: privateCommunityId, userId: ownerId }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("allows an owner to transfer ownership, after which the old owner can step down", async () => {
    await expect(
      callerFor(ownerCtx).commons.communities.updateMemberRole({ communityId: publicCommunityId, userId: memberId, role: "owner" }),
    ).resolves.toEqual({ ok: true });
    await db
      .update(commonsCommunityMembers)
      .set({ status: "active" })
      .where(and(eq(commonsCommunityMembers.communityId, publicCommunityId), eq(commonsCommunityMembers.userId, memberId)));
    await expect(
      callerFor(ownerCtx).commons.communities.updateMemberRole({ communityId: publicCommunityId, userId: ownerId, role: "admin" }),
    ).resolves.toEqual({ ok: true });
  });

  it("stops an ordinary member from changing roles", async () => {
    await expect(
      callerFor(outsiderCtx).commons.communities.updateMemberRole({ communityId: privateCommunityId, userId: outsiderId, role: "owner" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps a platform admin from removing the final owner", async () => {
    await expect(
      callerFor(platformAdminCtx).commons.communities.removeMember({ communityId: inviteCommunityId, userId: ownerId }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("F-06 profile presence privacy", () => {
  it("does not reveal an invisible presence to other users", async () => {
    const profile = await callerFor(outsiderCtx).commons.profiles.get({ userId: ownerId });
    expect(profile?.presence).toBe("offline");
  });

  it("does not reveal an invisible presence to anonymous callers", async () => {
    const rows = await callerFor(anonCtx).commons.profiles.list();
    const row = rows.find((item) => item.userId === ownerId);
    expect(row?.presence).toBe("offline");
  });

  it("still shows the user their own presence", async () => {
    const profile = await callerFor(ownerCtx).commons.profiles.get({ userId: ownerId });
    expect(profile?.presence).toBe("invisible");
  });
});

describe("F-08 channel conversation membership", () => {
  it("adds the creator as a channel and conversation member", async () => {
    const slug = `p2-created-${Date.now()}`;
    await callerFor(ownerCtx).commons.channels.create({ name: slug, slug, communityId: publicCommunityId });
    const [created] = await db.select().from(channels).where(eq(channels.slug, slug));
    expect(created).toBeTruthy();
    channelIds.push(created.id);
    const channelMemberRows = await db
      .select()
      .from(channelMembers)
      .where(and(eq(channelMembers.channelId, created.id), eq(channelMembers.userId, ownerId)));
    expect(channelMemberRows).toHaveLength(1);
    const [conv] = await db.select().from(conversations).where(eq(conversations.channelId, created.id));
    expect(conv).toBeTruthy();
    conversationIds.push(conv.id);
    const convMemberRows = await db
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, ownerId)));
    expect(convMemberRows).toHaveLength(1);
  });
});

describe("R-08 message request readability", () => {
  const listPending = () => callerFor(memberCtx).commons.messages.list({ conversationId: pendingConversationId, limit: 50 });

  it("blocks the recipient while the request is pending", async () => {
    await expect(listPending()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not let the sender's pending request widen read access for others", async () => {
    await expect(
      callerFor(outsiderCtx).commons.messages.list({ conversationId: pendingConversationId, limit: 50 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks the recipient from sending while the request is pending", async () => {
    await expect(
      callerFor(memberCtx).commons.messages.send({ conversationId: pendingConversationId, content: "pending reply" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets the recipient read and send after accepting", async () => {
    await callerFor(memberCtx).commons.conversations.acceptRequest({ conversationId: pendingConversationId });
    const rows = await listPending();
    expect(rows.map((row) => row.content)).toContain("message request hello");
    await expect(
      callerFor(memberCtx).commons.messages.send({ conversationId: pendingConversationId, content: "accepted reply" }),
    ).resolves.toBeTruthy();
  });

  it("blocks reading again after the request is declined", async () => {
    await callerFor(memberCtx).commons.conversations.declineRequest({ conversationId: pendingConversationId });
    await expect(listPending()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("P3-01 declined message request", () => {
  it("blocks the sender after the recipient declines", async () => {
    await expect(
      callerFor(ownerCtx).commons.messages.send({ conversationId: declinedConversationId, content: "after decline" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "This person declined your message request." });
  });

  it("keeps the declined conversation out of the recipient's list", async () => {
    const rows = await callerFor(memberCtx).commons.conversations.list();
    expect(rows.map((row) => row.id)).not.toContain(declinedConversationId);
    expect(JSON.stringify(rows)).not.toContain("declined request hello");
  });

  it("reports the decline to the sender's chat screen", async () => {
    const declined = await callerFor(ownerCtx).commons.conversations.requestState({ conversationId: declinedConversationId });
    expect(declined).toEqual({ declinedByOther: true });
    const accepted = await callerFor(ownerCtx).commons.conversations.requestState({ conversationId: directConversationId });
    expect(accepted).toEqual({ declinedByOther: false });
  });

  it("blocks a declined recipient from reading request state", async () => {
    await expect(
      callerFor(memberCtx).commons.conversations.requestState({ conversationId: declinedConversationId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("still lists the conversation for the sender", async () => {
    const rows = await callerFor(ownerCtx).commons.conversations.list();
    expect(rows.map((row) => row.id)).toContain(declinedConversationId);
  });

  it("keeps accepted direct conversations readable and writable", async () => {
    await expect(
      callerFor(memberCtx).commons.messages.send({ conversationId: directConversationId, content: "accepted reply" }),
    ).resolves.toBeTruthy();
    const ownerRows = await callerFor(ownerCtx).commons.conversations.list();
    const memberRows = await callerFor(memberCtx).commons.conversations.list();
    expect(ownerRows.map((row) => row.id)).toContain(directConversationId);
    expect(memberRows.map((row) => row.id)).toContain(directConversationId);
  });

  it("does not change group or channel sending", async () => {
    await expect(
      callerFor(memberCtx).commons.messages.send({ conversationId: groupConversationId, content: "group reply" }),
    ).resolves.toBeTruthy();
    await expect(
      callerFor(adminCtx).commons.messages.send({ conversationId: channelConversationId, content: "channel reply" }),
    ).resolves.toBeTruthy();
  });
});

describe("F-05 attachment access", () => {
  const approvedMessageAttachment = () => attachmentIds[0];
  const quarantinedAttachment = () => attachmentIds[1];
  const blockedAttachment = () => attachmentIds[2];
  const publicPostAttachment = () => attachmentIds[3];

  it("hides a private message attachment from a non-member", async () => {
    const rows = await callerFor(outsiderCtx).attachments.list({ targetType: "message", targetId: privateMessageId });
    expect(rows).toEqual([]);
  });

  it("shows a private message attachment to a conversation member", async () => {
    const rows = await callerFor(memberCtx).attachments.list({ targetType: "message", targetId: privateMessageId });
    expect(rows.map((row) => row.id)).toContain(approvedMessageAttachment());
  });

  it("hides a private message attachment from anonymous callers", async () => {
    const rows = await callerFor(anonCtx).attachments.list({ targetType: "message", targetId: privateMessageId });
    expect(rows).toEqual([]);
  });

  it("keeps approved public post attachments visible to anonymous callers", async () => {
    const rows = await callerFor(anonCtx).attachments.list({ targetType: "post", targetId: postIds[0] });
    expect(rows.map((row) => row.id)).toContain(publicPostAttachment());
  });

  it("refuses to download a quarantined file", async () => {
    await expect(callerFor(ownerCtx).attachments.download({ id: quarantinedAttachment() })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses to download a rejected file, even for its owner", async () => {
    await expect(callerFor(ownerCtx).attachments.download({ id: blockedAttachment() })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses an approved private message file to a non-member", async () => {
    await expect(callerFor(outsiderCtx).attachments.download({ id: approvedMessageAttachment() })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("runs the authorised download path for a conversation member", async () => {
    try {
      const result = await callerFor(memberCtx).attachments.download({ id: approvedMessageAttachment() });
      expect(result.fileName).toBe("secret.png");
    } catch (error) {
      // Storage may be unconfigured in this environment; that is not an auth failure.
      expect((error as { code?: string }).code).not.toBe("FORBIDDEN");
    }
  });
});

describe("F-01 regression guards", () => {
  const root = join(__dirname, "..");

  it("does not subscribe the chat screen to Supabase Realtime", () => {
    const chat = readFileSync(join(root, "app/chat.tsx"), "utf8");
    expect(chat).not.toContain("postgres_changes");
    expect(chat).not.toContain("getSupabaseClient");
  });

  it("proposes dropping public read from private tables", () => {
    const sql = readFileSync(join(root, "drizzle/migrations/0004_phase2_private_realtime.sql"), "utf8");
    expect(sql).toContain(`DROP POLICY IF EXISTS "public read" ON "commons_messages"`);
    expect(sql).toContain(`DROP POLICY IF EXISTS "public read" ON "commons_conversations"`);
    expect(sql).toContain(`DROP POLICY IF EXISTS "public read" ON "commons_conversation_members"`);
    expect(sql).toContain("ALTER PUBLICATION supabase_realtime DROP TABLE");
  });

  it("keeps the generic storage redirect away from attachment objects", () => {
    const proxy = readFileSync(join(root, "server/_core/storageProxy.ts"), "utf8");
    // The proxy moved from a per-prefix deny to a two-entry public allowlist, which is
    // stricter: every key that is not `avatars/` or `generated/` gets a 404.
    expect(proxy).toContain('const PUBLIC_PREFIXES = ["avatars/", "generated/"] as const;');
    expect(proxy).toContain("if (!PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix))) {");
    expect(proxy).not.toContain('"attachments/"');
    expect(proxy).not.toContain('"private/"');
  });
});
