import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { getDb } from "./db";
import { reminders, notifications } from "../drizzle/schema";
import { notifyUser } from "./notifications";
import { withServiceAccess } from "./_core/userScope";

export type CreateReminderInput = {
  userId: number;
  kind: string;
  title: string;
  body?: string;
  link?: string;
  dueAt: Date;
  idempotencyKey: string;
};

export async function createReminder(input: CreateReminderInput): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    return await withServiceAccess(async () => {
      await db.insert(reminders).values({
        userId: input.userId,
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 1000) ?? null,
        link: input.link?.slice(0, 200) ?? null,
        dueAt: input.dueAt,
        idempotencyKey: input.idempotencyKey,
      }).onConflictDoNothing();
      return true;
    });
  } catch {
    return false;
  }
}

export async function cancelReminder(idempotencyKey: string): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await withServiceAccess(async () => {
      await db.update(reminders).set({ status: "cancelled" }).where(eq(reminders.idempotencyKey, idempotencyKey));
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelRemindersForUser(userId: number, kind?: string): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await withServiceAccess(async () => {
      const conditions = [eq(reminders.userId, userId), eq(reminders.status, "pending")];
      if (kind) conditions.push(eq(reminders.kind, kind));
      await db.update(reminders).set({ status: "cancelled" }).where(and(...conditions));
    });
  } catch {
    /* ignore */
  }
}

/** Process all due reminders, creating notifications once per idempotency key. */
export async function processDueReminders(now: Date = new Date()): Promise<number> {
  let processed = 0;
  try {
    const db = await getDb();
    if (!db) return 0;
    const due = await withServiceAccess(async () =>
      db.select().from(reminders).where(and(eq(reminders.status, "pending"), lte(reminders.dueAt, now))).limit(100),
    );
    for (const r of due) {
      // Claim the row to prevent duplicate processing.
      const claimed = await withServiceAccess(async () => {
        const res = await db.update(reminders).set({ status: "processing" }).where(and(eq(reminders.id, r.id), eq(reminders.status, "pending"))).returning();
        return res.length > 0;
      });
      if (!claimed) continue;
      try {
        await notifyUser({ userId: r.userId, kind: "system", title: r.title, body: r.body ?? undefined, link: r.link ?? undefined, actorId: 0 });
        await withServiceAccess(async () => {
          await db.update(reminders).set({ status: "done", processedAt: new Date() }).where(eq(reminders.id, r.id));
        });
        processed += 1;
      } catch {
        await withServiceAccess(async () => {
          await db.update(reminders).set({ status: "failed" }).where(eq(reminders.id, r.id));
        });
      }
    }
  } catch {
    /* ignore */
  }
  return processed;
}
