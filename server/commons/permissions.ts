import { and, eq, inArray } from "drizzle-orm";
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
 * - Direct/group: must be a member.
 * - Channel: public channels readable by any authenticated user; private channels require channel membership or community manage role.
 */
export async function assertConversationRead(db: Db, conversationId: number, userId: number, platformRole?: string): Promise<void> {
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
  const member = await isConversationMember(db, conversationId, userId);
  if (!member) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this conversation." });
}

export async function assertConversationWrite(db: Db, conversationId: number, userId: number, platformRole?: string): Promise<void> {
  // Same rule as read for now; write additionally requires membership for channels.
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
  const member = await isConversationMember(db, conversationId, userId);
  if (!member) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this conversation." });
}

export async function assertMessageAccess(db: Db, messageId: number, userId: number, platformRole?: string): Promise<{ conversationId: number }> {
  const rows = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Message not found." });
  const conversationId = rows[0].conversationId;
  await assertConversationRead(db, conversationId, userId, platformRole);
  return { conversationId };
}

/**
 * Channel conversations carry their membership on the channel, not on the
 * conversation. Settings that live on the conversation membership row (mute,
 * archive, read marker) need that row to exist, so create it on demand.
 */
export async function ensureConversationMembership(db: Db, conversationId: number, userId: number): Promise<void> {
  const conv = await getConversation(db, conversationId);
  if (!conv) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
  if (conv.kind !== "channel") return;
  const rows = await db
    .select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  if (rows.length > 0) return;
  await db.insert(conversationMembers).values({ conversationId, userId, requestStatus: "accepted" });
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

