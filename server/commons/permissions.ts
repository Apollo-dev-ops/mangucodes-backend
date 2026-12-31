import { and, eq, inArray, ne, or } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import { getDb } from "../db";
import { withServiceAccess } from "../_core/userScope";
import {
  commonsCommunities,
  commonsCommunityMembers,
  channels,
  channelMembers,
  conversations,
  conversationMembers,
  messages,
  userBlocks,
  users,
} from "../../drizzle/schema";

export type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type PlatformRole = "user" | "admin";

export const COMMUNITY_MANAGE_ROLES = ["owner", "admin"] as const;
export const COMMUNITY_MODERATE_ROLES = ["owner", "admin", "moderator"] as const;

/**
 * Phase 5: one list of permission scopes for the three authorities in Commons.
 * Procedures call the assertions below instead of repeating role checks.
 */
export const PERMISSION_SCOPES = {
  platform: [
    "platform.admin",
    "platform.analytics.read",
    "platform.integrations.manage",
    "platform.moderation.resolve",
    "platform.audit.read",
  ],
  community: [
    "community.view",
    "community.manage",
    "community.home.manage",
    "community.members.manage",
    "community.moderate",
    "community.channels.manage",
    "community.appeals.resolve",
  ],
  channel: ["channel.read", "channel.write", "channel.moderate", "channel.manage"],
} as const;

export type PlatformScope = (typeof PERMISSION_SCOPES.platform)[number];
export type CommunityScope = (typeof PERMISSION_SCOPES.community)[number];
export type ChannelScope = (typeof PERMISSION_SCOPES.channel)[number];

type Actor = { id: number; role: string } | null | undefined;

export function hasPlatformPermission(user: Actor, scope: PlatformScope): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return false;
}

export async function hasCommunityPermission(db: Db, communityId: number, user: Actor, scope: CommunityScope): Promise<boolean> {
  if (!user) return false;
  if (hasPlatformPermission(user, "platform.admin")) return true;
  if (scope === "community.view") {
    const rows = await withServiceAccess(async () => await db
      .select({ visibility: commonsCommunities.visibility, id: commonsCommunities.id })
      .from(commonsCommunities)
      .where(eq(commonsCommunities.id, communityId))
      .limit(1));
    if (!rows[0]) return false;
    if (rows[0].visibility === "public") return true;
    return hasCommunityRole(db, communityId, user.id, ["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"]);
  }
  if (scope === "community.manage" || scope === "community.home.manage" || scope === "community.members.manage" || scope === "community.channels.manage") {
    return canManageCommunity(db, communityId, user.id, user.role);
  }
  if (scope === "community.moderate" || scope === "community.appeals.resolve") {
    return canModerateCommunity(db, communityId, user.id, user.role);
  }
  return false;
}

export async function assertCommunityPermission(db: Db, communityId: number, user: Actor, scope: CommunityScope): Promise<void> {
  const allowed = await hasCommunityPermission(db, communityId, user, scope);
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: `Missing permission: ${scope}.` });
}

export async function hasChannelPermission(db: Db, channelId: number, user: Actor, scope: ChannelScope): Promise<boolean> {
  if (!user) return false;
  const channel = await getChannel(db, channelId);
  if (!channel) return false;
  if (hasPlatformPermission(user, "platform.admin")) return true;
  const manager = channel.communityId ? await canManageCommunity(db, channel.communityId, user.id, user.role) : false;
  const moderator = channel.communityId ? await canModerateCommunity(db, channel.communityId, user.id, user.role) : false;
  const member = await isChannelMember(db, channel.id, user.id);
  if (scope === "channel.manage") return manager;
  if (scope === "channel.moderate") return manager || moderator;
  if (scope === "channel.write") return channel.visibility === "public" || member || moderator || manager;
  if (scope === "channel.read") return channel.visibility === "public" || member || manager;
  return false;
}

export async function assertChannelPermission(db: Db, channelId: number, user: Actor, scope: ChannelScope): Promise<void> {
  const allowed = await hasChannelPermission(db, channelId, user, scope);
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: `Missing permission: ${scope}.` });
}

/** Resolve the community a moderation target belongs to, when there is one. */
export async function moderationCommunityId(db: Db, targetType: string, targetId: number): Promise<number | null> {
  if (targetType === "community") return targetId;
  if (targetType === "channel") {
    const rows = await withServiceAccess(async () => await db
      .select({ communityId: channels.communityId })
      .from(channels)
      .where(eq(channels.id, targetId))
      .limit(1));
    return rows[0]?.communityId ?? null;
  }
  if (targetType === "message") {
    const rows = await withServiceAccess(async () => await db
      .select({ channelId: conversations.channelId })
      .from(messages)
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .where(eq(messages.id, targetId))
      .limit(1));
    const channelId = rows[0]?.channelId ?? null;
    if (!channelId) return null;
    const ch = await getChannel(db, channelId);
    return ch?.communityId ?? null;
  }
  return null;
}

/** Author of a message report target, used to decide who may appeal. */
export async function moderationTargetAuthorId(db: Db, targetType: string, targetId: number): Promise<number | null> {
  if (targetType !== "message") return null;
  const rows = await withServiceAccess(async () => await db
    .select({ authorId: messages.authorId })
    .from(messages)
    .where(eq(messages.id, targetId))
    .limit(1));
  return rows[0]?.authorId ?? null;
}

/**
 * Batch 1, item 9: the fixed maximum number of people in a group conversation,
 * the creator included. A group is created in one transaction, so a larger
 * group is refused before any write. Raise this value here only, and keep the
 * client hint and the security document in step.
 */
export const MAX_GROUP_PARTICIPANTS = 50;

export function isPlatformAdmin(user: { role: string } | null | undefined): boolean {
  return user?.role === "admin";
}

/**
 * P3-02: a private profile is hidden from the Commons member directory.
 *
 * `isPrivate` comes from the legacy `profiles` row with the same `userId`.
 * A user always sees their own row, so profile management keeps working. A
 * user with no legacy profile row has no privacy setting, so the schema
 * default (public) applies. There is no administrator exception, because none
 * exists for profile privacy anywhere else in the app.
 */
export function isCommonsProfileVisible(
  row: { userId: number; isPrivate: boolean | null | undefined },
  viewerId: number | null,
): boolean {
  if (row.isPrivate !== true) return true;
  return viewerId !== null && row.userId === viewerId;
}

export async function getCommunityMembership(db: Db, communityId: number, userId: number) {
  const rows = await withServiceAccess(async () => await db
    .select()
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.communityId, communityId), eq(commonsCommunityMembers.userId, userId)))
    .limit(1));
  return rows[0] ?? null;
}

export async function hasCommunityRole(db: Db, communityId: number, userId: number, roles: readonly string[]): Promise<boolean> {
  if (roles.length === 0) return false;
  const member = await getCommunityMembership(db, communityId, userId);
  // Pending, rejected or otherwise inactive members have no management rights.
  if (!member || member.status !== "active" || !roles.includes(member.role)) return false;
  // Temporary assignments expire immediately at authorization time.
  if (member.expiresAt && new Date(member.expiresAt).getTime() <= Date.now()) return false;
  if (member.revokedAt) return false;
  return true;
}

/** Community ids where the user is an active member. Used for visibility filters. */
export async function activeCommunityIds(db: Db, userId: number): Promise<number[]> {
  const rows = await withServiceAccess(async () => await db
    .select({ communityId: commonsCommunityMembers.communityId })
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.userId, userId), eq(commonsCommunityMembers.status, "active"))));
  return rows.map((row) => row.communityId);
}

export async function canManageCommunity(db: Db, communityId: number, userId: number, platformRole?: string): Promise<boolean> {
  if (platformRole === "admin") return true;
  return hasCommunityRole(db, communityId, userId, COMMUNITY_MANAGE_ROLES);
}

export async function canModerateCommunity(db: Db, communityId: number, userId: number, platformRole?: string): Promise<boolean> {
  if (platformRole === "admin") return true;
  return hasCommunityRole(db, communityId, userId, COMMUNITY_MODERATE_ROLES);
}

export async function isChannelMember(db: Db, channelId: number, userId: number): Promise<boolean> {
  const rows = await withServiceAccess(async () => await db
    .select()
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)))
    .limit(1));
  return rows.length > 0;
}

export async function getChannel(db: Db, channelId: number) {
  const rows = await withServiceAccess(async () => await db.select().from(channels).where(eq(channels.id, channelId)).limit(1));
  return rows[0] ?? null;
}

/**
 * Keep the two membership models in step. A channel member must also have a
 * conversation row, or mute, archive and unread counts do nothing for them.
 *
 * H2: both inserts use `on conflict do nothing`, so a repeated join, a double
 * tap or two instances joining at the same time stay a success instead of
 * surfacing the unique index (`23505`) introduced by migration `0005`. Both
 * rows are written in one transaction: a failure leaves neither row behind.
 */
export async function addChannelMembership(db: Db, channelId: number, userId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(channelMembers).values({ channelId, userId }).onConflictDoNothing();
    const convRows = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.channelId, channelId), eq(conversations.kind, "channel")));
    for (const conversation of convRows) {
      await tx
        .insert(conversationMembers)
        .values({ conversationId: conversation.id, userId, requestStatus: "accepted" })
        .onConflictDoNothing();
    }
  });
}

/** Remove both membership rows for a channel. */
export async function removeChannelMembership(db: Db, channelId: number, userId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(channelMembers).where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)));
    const convRows = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.channelId, channelId), eq(conversations.kind, "channel")));
    for (const conversation of convRows) {
      await tx
        .delete(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, conversation.id), eq(conversationMembers.userId, userId)));
    }
  });
}

/**
 * P3-13: the canonical identity of one direct conversation between two users.
 * The lower id comes first, so `a -> b` and `b -> a` produce the same key. The
 * key is stored in `commons_conversations.dmKey`, which has a unique index, so
 * the database itself refuses a second conversation for the same pair.
 */
export function directConversationKey(a: number, b: number): string {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return `${low}:${high}`;
}

/** The single direct conversation for a participant pair, or null. */
export async function getDirectConversation(db: Db, a: number, b: number) {
  const rows = await withServiceAccess(async () => await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.kind, "direct"), eq(conversations.dmKey, directConversationKey(a, b))))
    .limit(1));
  return rows[0] ?? null;
}

export async function isConversationMember(db: Db, conversationId: number, userId: number): Promise<boolean> {
  const rows = await withServiceAccess(async () => await db
    .select()
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1));
  return rows.length > 0;
}

export async function getConversation(db: Db, conversationId: number) {
  const rows = await withServiceAccess(async () => await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1));
  return rows[0] ?? null;
}

/**
 * Enforce that a user can read a conversation.
 * - Direct/group: must be a member, and a message request must be accepted.
 * - Channel: public channels readable by any authenticated user; private channels require channel membership or community manage role.
 *
 * `allowPendingRequest` is for the recipient acting on their own request
 * (accept, decline); it does not open the conversation to reading.
 */
export async function assertConversationRead(db: Db, conversationId: number, userId: number, platformRole?: string, options: { allowPendingRequest?: boolean } = {}): Promise<void> {
  const conv = await getConversation(db, conversationId);
  if (!conv) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
  if (conv.kind === "channel" && conv.channelId) {
    const ch = await getChannel(db, conv.channelId);
    if (!ch) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
    if (ch.visibility === "public") return;
    const member = await isChannelMember(db, ch.id, userId);
    if (member) return;
    if (ch.communityId && (await canManageCommunity(db, ch.communityId, userId, platformRole))) return;
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this conversation." });
  }
  await assertAcceptedMembership(db, conversationId, userId, "read", options);
}

/**
 * Enforce that the user's conversation membership is accepted.
 * A pending or declined request grants no access until it is accepted.
 * `allowPendingRequest` is for the recipient acting on their own request.
 */
async function assertAcceptedMembership(
  db: Db,
  conversationId: number,
  userId: number,
  action: "read" | "write",
  options: { allowPendingRequest?: boolean } = {},
): Promise<void> {
  const rows = await db
    .select({ requestStatus: conversationMembers.requestStatus })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  const membership = rows[0];
  if (!membership) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this conversation." });
  if (membership.requestStatus === "declined") {
    throw new TRPCError({ code: "FORBIDDEN", message: "This message request was declined." });
  }
  if (membership.requestStatus === "pending" && !options.allowPendingRequest) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: action === "write" ? "Accept this message request to send a message." : "Accept this message request to read the conversation.",
    });
  }
}

export async function assertConversationWrite(db: Db, conversationId: number, userId: number, platformRole?: string): Promise<void> {
  // Same rule as read for now; write additionally requires membership for channels.
  // Direct/group members must also have an accepted message request.
  const conv = await getConversation(db, conversationId);
  if (!conv) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
  if (conv.kind === "channel" && conv.channelId) {
    const ch = await getChannel(db, conv.channelId);
    if (!ch) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
    if (ch.visibility === "public") {
      // Public channel: any authenticated user may post.
      return;
    }
    const member = await isChannelMember(db, ch.id, userId);
    if (member) return;
    if (ch.communityId && (await canModerateCommunity(db, ch.communityId, userId, platformRole))) return;
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this conversation." });
  }
  await assertAcceptedMembership(db, conversationId, userId, "write");
  // A declined request closes a direct conversation for the sender too. The
  // recipient cannot read it, so the sender must not keep writing into it.
  if (conv.kind === "direct" && (await hasDeclinedParticipant(db, conversationId, userId))) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This person declined your message request." });
  }
}

/** True when another member of this conversation declined their request. */
export async function hasDeclinedParticipant(db: Db, conversationId: number, userId: number): Promise<boolean> {
  const rows = await db
    .select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        ne(conversationMembers.userId, userId),
        eq(conversationMembers.requestStatus, "declined"),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function assertMessageAccess(db: Db, messageId: number, userId: number, platformRole?: string): Promise<{ conversationId: number }> {
  const rows = await withServiceAccess(async () => await db.select().from(messages).where(eq(messages.id, messageId)).limit(1));
  if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Message not found." });
  const conversationId = rows[0].conversationId;
  await assertConversationRead(db, conversationId, userId, platformRole);
  return { conversationId };
}

export async function assertChannelAccess(db: Db, channelId: number, userId: number, platformRole?: string, requireMember = false): Promise<void> {
  const ch = await getChannel(db, channelId);
  if (!ch) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
  if (ch.visibility === "public" && !requireMember) return;
  const member = await isChannelMember(db, ch.id, userId);
  if (member) return;
  if (ch.communityId && (await canManageCommunity(db, ch.communityId, userId, platformRole))) return;
  throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this channel." });
}

export async function validateDirectTarget(db: Db, actorId: number, targetId: number): Promise<void> {
  if (actorId === targetId) throw new TRPCError({ code: "BAD_REQUEST", message: "Cannot message yourself." });
  const rows = await withServiceAccess(async () => await db.select().from(users).where(eq(users.id, targetId)).limit(1));
  if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
  // Block check in both directions: a user who blocked the actor also cannot
  // be messaged, and a blocker cannot start a conversation either.
  const blocks = await withServiceAccess(async () => await db.select().from(userBlocks).where(
    or(
      and(eq(userBlocks.blockerId, targetId), eq(userBlocks.blockedId, actorId)),
      and(eq(userBlocks.blockerId, actorId), eq(userBlocks.blockedId, targetId)),
    ),
  ).limit(1));
  if (blocks[0]) throw new TRPCError({ code: "FORBIDDEN", message: "You cannot message this user." });
}

