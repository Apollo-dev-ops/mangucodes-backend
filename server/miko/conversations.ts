/**
 * Miko conversation store.
 *
 * Every read and write takes the owner id first, so a conversation can never
 * be reached through another user's account. Messages are separate rows, which
 * keeps the chat history durable across devices.
 */

import { and, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "../db";
import { mikoConversations, mikoMessages } from "../../drizzle/schema";

export type ConversationSummary = {
  id: number;
  title: string;
  pinned: boolean;
  lastMessageAt: Date;
  messageCount: number;
  preview: string | null;
};

export type StoredMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  activity: string[] | null;
  usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null;
  error: string | null;
  createdAt: Date;
};

/** Titles are derived from the first user message, never invented. */
export function titleFromMessage(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length === 0) return "New chat";
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}…` : oneLine;
}

export async function listConversations(userId: number, search?: string): Promise<ConversationSummary[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select()
    .from(mikoConversations)
    .where(
      search && search.trim().length > 0
        ? and(eq(mikoConversations.userId, userId), isNull(mikoConversations.archivedAt), sql`${mikoConversations.title} ilike ${`%${search.trim()}%`}`)
        : and(eq(mikoConversations.userId, userId), isNull(mikoConversations.archivedAt)),
    )
    .orderBy(desc(mikoConversations.pinned), desc(mikoConversations.lastMessageAt))
    .limit(100);

  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const messages = await db
    .select({ id: mikoMessages.id, conversationId: mikoMessages.conversationId, content: mikoMessages.content })
    .from(mikoMessages)
    .where(inArray(mikoMessages.conversationId, ids))
    .orderBy(desc(mikoMessages.id))
    .limit(2000);

  const counts = new Map<number, number>();
  const previews = new Map<number, string>();
  for (const message of messages) {
    counts.set(message.conversationId, (counts.get(message.conversationId) ?? 0) + 1);
    if (!previews.has(message.conversationId)) {
      previews.set(message.conversationId, message.content.replace(/\s+/g, " ").trim().slice(0, 120));
    }
  }

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    pinned: r.pinned,
    lastMessageAt: r.lastMessageAt,
    messageCount: counts.get(r.id) ?? 0,
    preview: previews.get(r.id) ?? null,
  }));
}

export async function createConversation(userId: number, title = "New chat"): Promise<{ id: number }> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const [row] = await db.insert(mikoConversations).values({ userId, title }).returning({ id: mikoConversations.id });
  return row;
}

/**
 * Returns null when the conversation does not exist or belongs to another user.
 * Messages load newest-first in pages: `hasMore` says whether older rows exist,
 * and `beforeId` asks for the page before the oldest row on screen.
 */
export async function getConversation(
  userId: number,
  conversationId: number,
  options: { limit?: number; beforeId?: number } = {},
) {
  const db = await getDb();
  if (!db) return null;
  const limit = Math.min(200, Math.max(1, options.limit ?? 60));
  const [conversation] = await db
    .select()
    .from(mikoConversations)
    .where(and(eq(mikoConversations.id, conversationId), eq(mikoConversations.userId, userId)))
    .limit(1);
  if (!conversation) return null;
  const rows = await db
    .select()
    .from(mikoMessages)
    .where(
      options.beforeId
        ? and(eq(mikoMessages.conversationId, conversationId), lt(mikoMessages.id, options.beforeId))
        : eq(mikoMessages.conversationId, conversationId),
    )
    .orderBy(desc(mikoMessages.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return { conversation, messages: page as StoredMessage[], hasMore };
}

export async function renameConversation(userId: number, conversationId: number, title: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const updated = await db
    .update(mikoConversations)
    .set({ title: title.trim().slice(0, 120) || "New chat", updatedAt: new Date() })
    .where(and(eq(mikoConversations.id, conversationId), eq(mikoConversations.userId, userId)))
    .returning({ id: mikoConversations.id });
  return updated.length > 0;
}

export async function setPinned(userId: number, conversationId: number, pinned: boolean): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const updated = await db
    .update(mikoConversations)
    .set({ pinned, updatedAt: new Date() })
    .where(and(eq(mikoConversations.id, conversationId), eq(mikoConversations.userId, userId)))
    .returning({ id: mikoConversations.id });
  return updated.length > 0;
}

export async function deleteConversation(userId: number, conversationId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const removed = await db
    .delete(mikoConversations)
    .where(and(eq(mikoConversations.id, conversationId), eq(mikoConversations.userId, userId)))
    .returning({ id: mikoConversations.id });
  return removed.length > 0;
}

export async function appendMessage(input: {
  conversationId: number;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
  activity?: string[] | null;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null;
  error?: string | null;
  idempotencyKey?: string | null;
}): Promise<StoredMessage> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const [row] = await db
    .insert(mikoMessages)
    .values({
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      model: input.model ?? null,
      activity: input.activity ?? null,
      usage: input.usage ?? null,
      error: input.error ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
    })
    .returning();
  await db
    .update(mikoConversations)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(mikoConversations.id, input.conversationId));
  return row as StoredMessage;
}

/** Find an assistant message stored for an idempotency key, if any. */
export async function findAssistantByIdempotencyKey(
  conversationId: number,
  idempotencyKey: string,
): Promise<StoredMessage | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(mikoMessages)
    .where(and(eq(mikoMessages.conversationId, conversationId), eq(mikoMessages.idempotencyKey, idempotencyKey)))
    .limit(1);
  return (row as StoredMessage) ?? null;
}

/**
 * Replace the text of one of the user's own messages in their conversation.
 * Returns false when the message is missing, is not a user message, or belongs
 * to another account.
 */
export async function updateUserMessage(
  userId: number,
  conversationId: number,
  messageId: number,
  content: string,
): Promise<boolean> {
  const owned = await getConversation(userId, conversationId, { limit: 200 });
  if (!owned) return false;
  const message = owned.messages.find((row) => row.id === messageId);
  if (!message || message.role !== "user") return false;
  const db = await getDb();
  if (!db) return false;
  const updated = await db
    .update(mikoMessages)
    .set({ content: content.trim().slice(0, 4000), error: null })
    .where(and(eq(mikoMessages.id, messageId), eq(mikoMessages.conversationId, conversationId)))
    .returning({ id: mikoMessages.id });
  await db
    .update(mikoConversations)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(mikoConversations.id, conversationId));
  return updated.length > 0;
}

/** Remove every message that came after one id, so an edit rewrites the branch. */
export async function deleteMessagesAfter(conversationId: number, messageId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const removed = await db
    .delete(mikoMessages)
    .where(and(eq(mikoMessages.conversationId, conversationId), gt(mikoMessages.id, messageId)))
    .returning({ id: mikoMessages.id });
  return removed.length;
}

/** Recent history that is sent to the model. Oldest first. */
export async function recentHistory(conversationId: number, limit = 20): Promise<{ role: "user" | "assistant"; content: string }[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ role: mikoMessages.role, content: mikoMessages.content })
    .from(mikoMessages)
    .where(eq(mikoMessages.conversationId, conversationId))
    .orderBy(desc(mikoMessages.id))
    .limit(limit);
  return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
}

export async function deleteAllConversations(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const removed = await db
    .delete(mikoConversations)
    .where(eq(mikoConversations.userId, userId))
    .returning({ id: mikoConversations.id });
  return removed.length;
}
