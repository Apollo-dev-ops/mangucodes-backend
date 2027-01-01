/**
 * Miko memory store.
 *
 * A memory is a short fact the user saved on purpose, for example "I learn best
 * with small examples". It is not a transcript. Every read and write takes the
 * owner id first, so one user can never see or remove another user's memory.
 *
 * The user can turn memory off. When it is off, saved rows stay in the database
 * but they are not sent to the model, and the screen says so.
 */

import { and, desc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { mikoMemories, mikoPreferences } from "../../drizzle/schema";

export const MAX_MEMORY_LENGTH = 500;
export const MAX_MEMORIES_PER_USER = 50;
/** How many memories one chat turn may send to the model. */
export const MAX_MEMORIES_IN_CONTEXT = 20;

export type MemoryRow = {
  id: number;
  content: string;
  createdAt: Date;
};

export async function listMemories(userId: number): Promise<MemoryRow[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ id: mikoMemories.id, content: mikoMemories.content, createdAt: mikoMemories.createdAt })
    .from(mikoMemories)
    .where(eq(mikoMemories.userId, userId))
    .orderBy(desc(mikoMemories.createdAt))
    .limit(MAX_MEMORIES_PER_USER);
  return rows;
}

export async function addMemory(userId: number, content: string): Promise<MemoryRow | null> {
  const db = await getDb();
  if (!db) return null;
  const clean = content.replace(/\s+/g, " ").trim().slice(0, MAX_MEMORY_LENGTH);
  if (!clean) return null;
  const existing = await db.select({ id: mikoMemories.id }).from(mikoMemories).where(eq(mikoMemories.userId, userId));
  if (existing.length >= MAX_MEMORIES_PER_USER) {
    throw new Error(`You can save up to ${MAX_MEMORIES_PER_USER} memories. Remove one first.`);
  }
  const [row] = await db
    .insert(mikoMemories)
    .values({ userId, content: clean })
    .returning({ id: mikoMemories.id, content: mikoMemories.content, createdAt: mikoMemories.createdAt });
  return row;
}

/** Returns false when the memory does not exist or belongs to another user. */
export async function deleteMemory(userId: number, id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const removed = await db
    .delete(mikoMemories)
    .where(and(eq(mikoMemories.id, id), eq(mikoMemories.userId, userId)))
    .returning({ id: mikoMemories.id });
  return removed.length > 0;
}

export async function clearMemories(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const removed = await db.delete(mikoMemories).where(eq(mikoMemories.userId, userId)).returning({ id: mikoMemories.id });
  return removed.length;
}

/** Memory is on unless the user turned it off. */
export async function isMemoryEnabled(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [row] = await db
    .select({ memoryEnabled: mikoPreferences.memoryEnabled })
    .from(mikoPreferences)
    .where(eq(mikoPreferences.userId, userId))
    .limit(1);
  return row?.memoryEnabled ?? true;
}

export async function setMemoryEnabled(userId: number, enabled: boolean): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  await db
    .insert(mikoPreferences)
    .values({ userId, memoryEnabled: enabled })
    .onConflictDoUpdate({ target: mikoPreferences.userId, set: { memoryEnabled: enabled, updatedAt: new Date() } });
  return enabled;
}

/**
 * The memory lines for one chat turn. Returns an empty list when memory is off,
 * so a disabled setting really stops the data from reaching the provider.
 */
export async function memoryLinesForContext(userId: number): Promise<string[]> {
  if (!(await isMemoryEnabled(userId))) return [];
  const rows = await listMemories(userId);
  return rows.slice(0, MAX_MEMORIES_IN_CONTEXT).map((row) => row.content);
}
