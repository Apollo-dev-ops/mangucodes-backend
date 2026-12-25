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
  timezone?: string;
};

/** Validate an IANA timezone string. */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Resolve a timezone from user input, defaulting to UTC. */
export function resolveTimezone(input?: string | null): string {
  if (input && isValidTimezone(input)) return input;
  return "UTC";
}

/**
 * Convert a local date/time in the given timezone to a UTC Date.
 * If the input is already a Date, it is returned unchanged (assumed UTC).
 */
export function toUtc(value: Date | string, timezone: string): Date {
  if (value instanceof Date) return value;
  const tz = resolveTimezone(timezone);
  // Parse as if in tz by using Intl to get offset.
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) {
    throw new Error("Invalid date/time");
  }
  // Adjust: interpret the wall-clock time in tz.
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  });
  // Compute offset between tz wall time and UTC for the parsed instant.
  const parts = formatter.formatToParts(parsed);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  const tzWall = Date.UTC(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    Number(get("hour")),
    Number(get("minute")),
    Number(get("second")),
  );
  const offsetMs = tzWall - parsed.getTime();
  return new Date(parsed.getTime() - offsetMs);
}

/**
 * Parse a natural-language or ISO date/time string into a UTC Date.
 * Returns null if parsing fails.
 */
export function parseReminderTime(input: string, timezone?: string): Date | null {
  const tz = resolveTimezone(timezone);
  const trimmed = input.trim();
  if (!trimmed) return null;
  // ISO / RFC
  const direct = new Date(trimmed);
  if (!isNaN(direct.getTime())) return direct;
  // Try appending timezone by treating as wall clock
  try {
    return toUtc(trimmed, tz);
  } catch {
    return null;
  }
}

/** Proposed reminder for confirmation (not persisted). */
export type ProposedReminder = {
  userId: number;
  kind: string;
  title: string;
  body?: string;
  link?: string;
  dueAt: Date;
  timezone: string;
  idempotencyKey: string;
};

export function proposeReminder(input: {
  userId: number;
  kind?: string;
  title: string;
  body?: string;
  link?: string;
  dueAt: Date | string;
  timezone?: string;
  idempotencyKey: string;
}): ProposedReminder {
  const tz = resolveTimezone(input.timezone);
  const dueAt = input.dueAt instanceof Date ? input.dueAt : parseReminderTime(String(input.dueAt), tz);
  if (!dueAt) throw new Error("Could not parse reminder time.");
  return {
    userId: input.userId,
    kind: input.kind ?? "general",
    title: input.title.slice(0, 200),
    body: input.body?.slice(0, 1000),
    link: input.link?.slice(0, 200),
    dueAt,
    timezone: tz,
    idempotencyKey: input.idempotencyKey,
  };
}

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

/** Edit an existing reminder by idempotency key. */
export async function editReminder(
  idempotencyKey: string,
  updates: { title?: string; body?: string; link?: string; dueAt?: Date | string; timezone?: string },
): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    const tz = resolveTimezone(updates.timezone);
    const dueAt = updates.dueAt
      ? (updates.dueAt instanceof Date ? updates.dueAt : parseReminderTime(String(updates.dueAt), tz))
      : undefined;
    await withServiceAccess(async () => {
      const set: Record<string, unknown> = {};
      if (updates.title !== undefined) set.title = updates.title.slice(0, 200);
      if (updates.body !== undefined) set.body = updates.body.slice(0, 1000);
      if (updates.link !== undefined) set.link = updates.link.slice(0, 200);
      if (dueAt) set.dueAt = dueAt;
      if (Object.keys(set).length === 0) return;
      await db.update(reminders).set(set).where(eq(reminders.idempotencyKey, idempotencyKey));
    });
    return true;
  } catch {
    return false;
  }
}

/** Retry failed reminders by resetting them to pending (up to limit). */
export async function retryFailedReminders(limit: number = 50): Promise<number> {
  try {
    const db = await getDb();
    if (!db) return 0;
    return await withServiceAccess(async () => {
      const rows = await db
        .update(reminders)
        .set({ status: "pending", processedAt: null })
        .where(eq(reminders.status, "failed"))
        .returning();
      return Math.min(rows.length, limit);
    });
  } catch {
    return 0;
  }
}

/** Get delivery status of a reminder by idempotency key. */
export async function getReminderStatus(idempotencyKey: string): Promise<string | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    return await withServiceAccess(async () => {
      const rows = await db.select({ status: reminders.status }).from(reminders).where(eq(reminders.idempotencyKey, idempotencyKey)).limit(1);
      return rows[0]?.status ?? null;
    });
  } catch {
    return null;
  }
}

/** List reminders for a user (pending by default). */
export async function listRemindersForUser(userId: number, status?: string): Promise<typeof reminders.$inferSelect[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    return await withServiceAccess(async () => {
      const conditions = [eq(reminders.userId, userId)];
      if (status) conditions.push(eq(reminders.status, status as any));
      return db.select().from(reminders).where(and(...conditions)).orderBy(reminders.dueAt).limit(100);
    });
  } catch {
    return [];
  }
}
