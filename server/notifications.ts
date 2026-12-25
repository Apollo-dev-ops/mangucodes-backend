import { eq } from "drizzle-orm";
import {
  notifications,
  notificationPrefs,
  type notifications as NotificationsTable,
} from "../drizzle/schema";
import { getDb } from "./db";
// service: a notice is written for another member, so the target's rows are
// reached through the explicit service context.
import { withServiceAccess } from "./_core/userScope";

/**
 * Central notification service. Every part of the app sends notices through
 * here, so the rules live in one place:
 *  - a user never gets a notice about their own action,
 *  - reply notices respect the replies preference,
 *  - quiet hours hold a notice until the quiet time ends,
 *  - system notices always go through.
 * If the database is not available, or the insert fails, this service never
 * breaks the action that caused the notice. It returns false instead.
 */

export type NotificationKind = (typeof notifications.$inferInsert)["kind"] & string;

export type NotifyInput = {
  userId: number;
  title: string;
  body?: string;
  kind: NotificationKind;
  link?: string;
  conversationId?: number;
  /** User who caused this notice. A notice to this user is skipped. */
  actorId?: number;
};

export type NotificationPreference = {
  mentions: boolean;
  replies: boolean;
  dms: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreference = {
  mentions: true,
  replies: true,
  dms: true,
  quietHoursStart: null,
  quietHoursEnd: null,
};

function parseHour(value: string | null): number | null {
  if (!value) return null;
  const hour = Number(value.slice(0, 2));
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

/** True when `now` falls inside the quiet window. Supports windows that cross midnight. */
export function isInQuietHours(
  prefs: Pick<NotificationPreference, "quietHoursStart" | "quietHoursEnd">,
  now: Date = new Date(),
): boolean {
  const start = parseHour(prefs.quietHoursStart);
  const end = parseHour(prefs.quietHoursEnd);
  if (start === null || end === null || start === end) return false;
  const hour = now.getHours();
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** True when the notice may be sent now, given the kind and the user choices. */
export function shouldSendNotification(
  kind: string,
  prefs: NotificationPreference,
  now: Date = new Date(),
): boolean {
  if (kind === "reply" && !prefs.replies) return false;
  if (kind === "mention" && !prefs.mentions) return false;
  if (kind === "dm" && !prefs.dms) return false;
  if (kind !== "system" && isInQuietHours(prefs, now)) return false;
  return true;
}

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function prefsFor(db: Db, userId: number): Promise<NotificationPreference> {
  const rows = await db
    .select({
      mentions: notificationPrefs.mentions,
      replies: notificationPrefs.replies,
      dms: notificationPrefs.dms,
      quietHoursStart: notificationPrefs.quietHoursStart,
      quietHoursEnd: notificationPrefs.quietHoursEnd,
    })
    .from(notificationPrefs)
    .where(eq(notificationPrefs.userId, userId))
    .limit(1);
  return rows[0] ?? DEFAULT_NOTIFICATION_PREFS;
}

/** Send one notice. Returns true only when a row was stored. */
export async function notifyUser(input: NotifyInput, now: Date = new Date()): Promise<boolean> {
  if (!input.userId || input.actorId === input.userId) return false;
  const title = input.title.trim().slice(0, 200);
  if (!title) return false;
  try {
    const db = await getDb();
    if (!db) return false;
    return await withServiceAccess(async () => {
      const prefs = await prefsFor(db, input.userId);
      // Kind-level opt-outs: do not store at all.
      if (input.kind === "reply" && !prefs.replies) return false;
      if (input.kind === "mention" && !prefs.mentions) return false;
      if (input.kind === "dm" && !prefs.dms) return false;
      const [inserted] = await db.insert(notifications).values({
        userId: input.userId,
        title,
        body: input.body?.slice(0, 1000) ?? null,
        kind: input.kind as (typeof NotificationsTable.$inferInsert)["kind"],
        link: input.link?.slice(0, 200) ?? null,
      }).returning({ id: notifications.id });
      // Push only outside quiet hours and for non-system-suppressed cases.
      if (shouldSendNotification(input.kind, prefs, now)) {
        const channelId = input.kind === "dm" ? "dm" : input.kind === "mention" || input.kind === "reply" ? "mentions" : input.kind === "event" ? "events" : input.kind === "project" ? "projects" : input.kind === "course" || input.kind === "achievement" || input.kind === "kanban" ? "learning" : input.kind === "system" ? "system" : "community";
        void (async () => {
          try {
            const { sendPushToUser } = await import("./_core/push");
            await sendPushToUser(input.userId, title, input.body?.slice(0, 1000) ?? "", { kind: input.kind, link: input.link, notificationId: inserted?.id, conversationId: input.conversationId }, channelId);
          } catch {
            /* ignore */
          }
        })();
      }
      return true;
    });
  } catch (error) {
    const reason = error instanceof Error
      ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ""}`
      : "unknown error";
    console.warn("[notifications] could not store a notice", reason);
    return false;
  }
}

/** Send the same notice to many users. One bad row never stops the rest. */
export async function notifyUsers(inputs: NotifyInput[], now: Date = new Date()): Promise<number> {
  let sent = 0;
  for (const input of inputs) {
    if (await notifyUser(input, now)) sent += 1;
  }
  return sent;
}
