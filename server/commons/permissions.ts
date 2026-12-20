import { and, eq, inArray, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import { getDb } from "../db";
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
  const rows = await db
    .select()
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.communityId, communityId), eq(commonsCommunityMembers.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function hasCommunityRole(db: Db, communityId: number, userId: number, roles: readonly string[]): Promise<boolean> {
  if (roles.length === 0) return false;
  const member = await getCommunityMembership(db, communityId, userId);
  // Pending, rejected or otherwise inactive members have no management rights.
  return !!member && member.status === "active" && roles.includes(member.role);
}

/** Community ids where the user is an active member. Used for visibility filters. */
export async function activeCommunityIds(db: Db, userId: number): Promise<number[]> {
  const rows = await db
    .select({ communityId: commonsCommunityMembers.communityId })
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.userId, userId), eq(commonsCommunityMembers.status, "active")));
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
  const rows = await db
    .select()
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

export async function getChannel(db: Db, channelId: number) {
  const rows = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1);
  return rows[0] ?? null;
}

export async function isConversationMember(db: Db, conversationId: number, userId: number): Promise<boolean> {
  const rows = await db
    .select()
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

export async function getConversation(db: Db, conversationId: number) {
  const rows = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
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
  const rows = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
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
  const rows = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
  if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
  // Block check
  const blocks = await db.select().from(userBlocks).where(
    // imported lazily to avoid circular? userBlocks already in schema; import below
    and(eq(userBlocks.blockerId, targetId), eq(userBlocks.blockedId, actorId)),
  ).limit(1);
  if (blocks[0]) throw new TRPCError({ code: "FORBIDDEN", message: "You cannot message this user." });
}

