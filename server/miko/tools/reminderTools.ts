/**
 * Miko Application Tools: Reminders
 *
 * Wraps the existing reminder service with Miko tool definitions.
 * Creation and cancellation require confirmation (Class C/D).
 */

import { z } from "zod";
import type { ToolDefinition, ToolContext } from "./types";
import {
  createReminder,
  cancelReminder,
  editReminder,
  listRemindersForUser,
  proposeReminder,
  parseReminderTime,
  resolveTimezone,
} from "../../reminders";
import { createHash } from "node:crypto";

function makeKey(userId: number, title: string): string {
  return createHash("sha256").update(`miko:${userId}:${title}:${Date.now()}`).digest("hex").slice(0, 32);
}

export const reminderTools: ToolDefinition[] = [
  {
    id: "reminder_create",
    name: "Create Reminder",
    description: "Create a reminder for the current user (requires confirmation)",
    inputSchema: z.object({
      title: z.string().min(1).max(200),
      body: z.string().max(1000).optional(),
      link: z.string().max(200).optional(),
      dueAt: z.string().min(1).max(100),
      timezone: z.string().max(60).optional(),
      kind: z.string().max(40).optional(),
    }),
    permissionClass: "C",
    requiresAuth: true,
    requiresConfirmation: true,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async (ctx: ToolContext, input: { title: string; body?: string; link?: string; dueAt: string; timezone?: string; kind?: string }) => {
      const tz = resolveTimezone(input.timezone);
      const due = parseReminderTime(input.dueAt, tz);
      if (!due) return { error: "Could not parse the reminder time." };
      const key = makeKey(ctx.userId, input.title);
      const ok = await createReminder({
        userId: ctx.userId,
        kind: input.kind ?? "general",
        title: input.title,
        body: input.body,
        link: input.link,
        dueAt: due,
        idempotencyKey: key,
        timezone: tz,
      });
      if (!ok) return { error: "Failed to create reminder." };
      return { created: true, idempotencyKey: key, dueAt: due.toISOString(), timezone: tz };
    },
  },
  {
    id: "reminder_list",
    name: "List Reminders",
    description: "List the current user's reminders",
    inputSchema: z.object({ status: z.string().max(20).optional() }),
    permissionClass: "B",
    requiresAuth: true,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (ctx: ToolContext, input: { status?: string }) => {
      const rows = await listRemindersForUser(ctx.userId, input.status);
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        link: r.link,
        dueAt: r.dueAt,
        status: r.status,
        kind: r.kind,
      }));
    },
  },
  {
    id: "reminder_cancel",
    name: "Cancel Reminder",
    description: "Cancel a reminder by idempotency key (requires confirmation)",
    inputSchema: z.object({ idempotencyKey: z.string().min(1).max(64) }),
    permissionClass: "D",
    requiresAuth: true,
    requiresConfirmation: true,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { idempotencyKey: string }) => {
      const ok = await cancelReminder(input.idempotencyKey);
      return { cancelled: ok };
    },
  },
  {
    id: "reminder_edit",
    name: "Edit Reminder",
    description: "Edit a reminder's title, body, or due time (requires confirmation)",
    inputSchema: z.object({
      idempotencyKey: z.string().min(1).max(64),
      title: z.string().min(1).max(200).optional(),
      body: z.string().max(1000).optional(),
      link: z.string().max(200).optional(),
      dueAt: z.string().max(100).optional(),
      timezone: z.string().max(60).optional(),
    }),
    permissionClass: "D",
    requiresAuth: true,
    requiresConfirmation: true,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { idempotencyKey: string; title?: string; body?: string; link?: string; dueAt?: string; timezone?: string }) => {
      const ok = await editReminder(input.idempotencyKey, {
        title: input.title,
        body: input.body,
        link: input.link,
        dueAt: input.dueAt,
        timezone: input.timezone,
      });
      return { edited: ok };
    },
  },
];

// Re-export proposeReminder for callers that want a preview without persistence.
export { proposeReminder };
