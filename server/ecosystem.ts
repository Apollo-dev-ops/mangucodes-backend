import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, or } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  attachments,
  channels,
  comments,
  discordBridges,
  discordConnections,
  discordOAuthStates,
  discordRelayQueue,
  slackBridges,
  slackConnections,
  slackOAuthStates,
  slackRelayQueue,
  githubIssues,
  githubPullRequests,
  githubWebhookDeliveries,
  kanbanCards,
  messages,
  mikoConversations,
  posts,
  profiles,
  projects,
  supportTickets,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { getGithubConfigurationStatus, getGithubConnectionStatus, encryptGithubSecret, decryptGithubSecret } from "./_core/github";
import { getSlackConfigurationStatus, startSlackConnect } from "./_core/slack";
import { isNvidiaConfigured } from "./_core/nvidia";
import { judgeProvider } from "./judge";
import { getDb } from "./db";
import {
  checkDownloadRate,
  checkUploadRate,
  deletePrimaryObject,
  isStorageError,
  missingPrimaryVariables,
  primaryStorageConfigured,
  storageBudgets,
  storageStatus,
} from "./storage";
// service: an attachment list, a download and the admin review queue read
// files that belong to other members.
import { withServiceAccess } from "./_core/userScope";
import { assertConversationRead } from "./commons/permissions";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// Files travel as base64 inside a JSON body capped at 50 MB, so a 30 MB file
// (about 40 MB after base64) still fits. Videos and audio need this extra room.
const MAX_MEDIA_UPLOAD_BYTES = 30 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/3gpp",
  "video/x-m4v",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "audio/3gpp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/csv",
  "application/json",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/zip",
]);

function isMediaType(contentType: string) {
  return contentType.startsWith("video/") || contentType.startsWith("audio/");
}

function maxBytesFor(contentType: string) {
  return isMediaType(contentType) ? MAX_MEDIA_UPLOAD_BYTES : MAX_UPLOAD_BYTES;
}

function storageConfigured() {
  return primaryStorageConfigured();
}

/**
 * Map a storage refusal to one clear API error. A cost-protection block is
 * never hidden behind a generic server error.
 */
function storageTrpcError(error: unknown, fallback: string): TRPCError {
  if (isStorageError(error)) {
    switch (error.code) {
      case "file-too-large":
        return new TRPCError({ code: "BAD_REQUEST", message: error.message });
      case "quota-exceeded":
        return new TRPCError({ code: "FORBIDDEN", message: error.message });
      case "budget-exhausted":
      case "rate-limited":
        return new TRPCError({ code: "TOO_MANY_REQUESTS", message: error.message });
      case "usage-unavailable":
      case "not-configured":
      case "bucket-mismatch":
        return new TRPCError({ code: "PRECONDITION_FAILED", message: error.message });
      case "invalid-key":
      case "recovery-protected":
        return new TRPCError({ code: "BAD_REQUEST", message: error.message });
      default:
        break;
    }
  }
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: fallback });
}

type AttachmentRow = typeof attachments.$inferSelect;
type Viewer = { id: number; role: string } | null;

/**
 * Attachment access follows the target's own visibility rules. Approved files
 * on public posts and projects stay public. Files on private messages require
 * conversation membership, and support or lesson files are restricted.
 */
async function canAccessAttachmentTarget(db: Db, row: AttachmentRow, viewer: Viewer): Promise<boolean> {
  if (!row.targetId) return !!viewer && (viewer.id === row.ownerId || viewer.role === "admin");
  switch (row.targetType) {
    case "message": {
      if (!viewer) return false;
      const rows = await withServiceAccess(async () => await db.select({ conversationId: messages.conversationId }).from(messages).where(eq(messages.id, row.targetId as number)).limit(1));
      if (!rows[0]) return false;
      try {
        await assertConversationRead(db, rows[0].conversationId, viewer.id, viewer.role);
        return true;
      } catch {
        return false;
      }
    }
    case "support":
      return !!viewer && (viewer.id === row.ownerId || viewer.role === "admin");
    case "miko": {
      // A Miko chat file belongs to the chat owner. The target id is the
      // conversation id, so the conversation owner must match the file owner.
      if (!viewer) return false;
      if (viewer.role === "admin") return true;
      if (viewer.id !== row.ownerId) return false;
      const rows = await db
        .select({ userId: mikoConversations.userId })
        .from(mikoConversations)
        .where(eq(mikoConversations.id, row.targetId))
        .limit(1);
      return rows[0]?.userId === viewer.id;
    }
    case "lesson":
      return !!viewer && viewer.role === "admin";
    default:
      // post, comment and project attachments are public once approved.
      return true;
  }
}

/* -------------------------------------------------------------- Attachments */

export const attachmentsRouter = router({
  config: publicProcedure.query(() => {
    const budgets = storageBudgets();
    return {
      configured: storageConfigured(),
      maxBytes: Math.min(MAX_UPLOAD_BYTES, budgets.maxFileBytes),
      maxMediaBytes: Math.min(MAX_MEDIA_UPLOAD_BYTES, budgets.maxMediaBytes),
      userQuotaBytes: budgets.userBytes,
      contentTypes: Array.from(ALLOWED_CONTENT_TYPES),
      scanning: "none",
      note: "A file you attach to your own Miko chat is read for that chat only. No virus scanner is connected, and files on public posts still wait for an administrator.",
    };
  }),

  /** Admin view of both buckets. It never returns a credential. */
  storageStatus: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can see storage usage." });
    return storageStatus();
  }),

  upload: protectedProcedure
    .input(
      z.object({
        targetType: z.enum(["post", "comment", "message", "project", "lesson", "support", "miko"]),
        targetId: z.number().int().optional(),
        fileName: z.string().trim().min(1).max(255),
        contentType: z.string().trim().min(3).max(120),
        dataBase64: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      if (!storageConfigured()) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "File storage is not configured. Ask an administrator to set the storage keys." });
      }
      if (!ALLOWED_CONTENT_TYPES.has(input.contentType)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "That file type is not allowed. Use an image, video, audio, PDF, Word, Excel, CSV, plain text, markdown, JSON or ZIP file.",
        });
      }
      let buffer: Buffer;
      try {
        buffer = Buffer.from(input.dataBase64, "base64");
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The file data is not valid." });
      }
      if (!buffer.length) throw new TRPCError({ code: "BAD_REQUEST", message: "The file is empty." });
      const limitBytes = maxBytesFor(input.contentType);
      if (buffer.length > limitBytes) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: isMediaType(input.contentType) ? "The video or audio file is larger than 30 MB." : "The file is larger than 20 MB.",
        });
      }

      // Only the owner of the target may attach a file to it.
      if (input.targetType === "post" && input.targetId) {
        const rows = await db.select({ userId: posts.userId }).from(posts).where(eq(posts.id, input.targetId)).limit(1);
        if (!rows[0] || rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own post." });
      } else if (input.targetType === "project" && input.targetId) {
        const rows = await db.select({ userId: projects.userId }).from(projects).where(eq(projects.id, input.targetId)).limit(1);
        if (!rows[0] || rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own project." });
      } else if (input.targetType === "comment" && input.targetId) {
        const rows = await db.select({ userId: comments.userId }).from(comments).where(eq(comments.id, input.targetId)).limit(1);
        if (!rows[0] || rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own comment." });
      } else if (input.targetType === "message" && input.targetId) {
        const rows = await withServiceAccess(async () => await db.select({ authorId: messages.authorId }).from(messages).where(eq(messages.id, input.targetId as number)).limit(1));
        if (!rows[0] || rows[0].authorId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own message." });
      } else if (input.targetType === "support" && input.targetId) {
        const rows = await db.select({ userId: supportTickets.userId }).from(supportTickets).where(eq(supportTickets.id, input.targetId)).limit(1);
        if (!rows[0] || rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own ticket." });
      } else if (input.targetType === "miko" && input.targetId) {
        const rows = await db
          .select({ userId: mikoConversations.userId })
          .from(mikoConversations)
          .where(eq(mikoConversations.id, input.targetId))
          .limit(1);
        if (!rows[0] || rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only add files to your own chat." });
      } else if (input.targetType === "lesson") {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can attach lesson files." });
      }

      // A burst of uploads is refused before any bytes are booked.
      try {
        await checkUploadRate(ctx.user.id);
      } catch (error) {
        throw storageTrpcError(error, "The file could not be stored. Try again later.");
      }

      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const safeName = input.fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
      // Malware scan before storage (best-effort; blocks only on a positive detection).
      try {
        const { scanBuffer } = await import("./malwareScan");
        const scan = await scanBuffer(buffer, safeName);
        if (!scan.clean) throw new TRPCError({ code: "BAD_REQUEST", message: `File rejected by malware scan: ${scan.threat || "threat detected"}.` });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
      }
      let stored: { key: string };
      try {
        const { storagePut } = await import("./storage");
        stored = await storagePut(
          `attachments/${ctx.user.id}/${sha256.slice(0, 16)}-${safeName}`,
          buffer,
          input.contentType,
          { ownerId: ctx.user.id },
        );
      } catch (error) {
        throw storageTrpcError(error, "The file could not be stored. Try again later.");
      }
      let inserted: AttachmentRow;
      try {
        [inserted] = await db
          .insert(attachments)
          .values({
            ownerId: ctx.user.id,
            targetType: input.targetType,
            targetId: input.targetId ?? null,
            fileName: input.fileName.slice(0, 255),
            contentType: input.contentType,
            byteSize: buffer.length,
            storageKey: stored.key,
            sha256,
            status: "quarantined",
          })
          .returning();
      } catch (error) {
        // An object without a row can never be found or removed again, so it is
        // removed now and its bytes go back to the budget.
        await deletePrimaryObject(stored.key, { bytes: buffer.length, ownerId: ctx.user.id }).catch(() => undefined);
        throw error;
      }
      return { id: inserted.id, status: inserted.status };
    }),

  list: publicProcedure.input(z.object({ targetType: z.enum(["post", "comment", "message", "project", "lesson", "support", "miko"]), targetId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const viewer = ctx.user ? { id: ctx.user.id, role: ctx.user.role } : null;
    const rows = await withServiceAccess(() =>
      db
        .select()
        .from(attachments)
        .where(and(eq(attachments.targetType, input.targetType), eq(attachments.targetId, input.targetId), or(eq(attachments.status, "approved"), eq(attachments.ownerId, ctx.user?.id ?? -1))!))
        .orderBy(asc(attachments.createdAt)),
    );
    const visible = [];
    for (const row of rows) {
      if (!(await canAccessAttachmentTarget(db, row, viewer))) continue;
      visible.push({
        id: row.id,
        fileName: row.fileName,
        contentType: row.contentType,
        byteSize: row.byteSize,
        status: row.status,
        mine: row.ownerId === ctx.user?.id,
        createdAt: row.createdAt,
      });
    }
    return visible;
  }),

  reviewQueue: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can review files." });
    const db = await requireDb();
    return withServiceAccess(() =>
      db.select().from(attachments).where(eq(attachments.status, "quarantined")).orderBy(asc(attachments.createdAt)).limit(100),
    );
  }),

  review: protectedProcedure.input(z.object({ id: z.number().int(), approve: z.boolean() })).mutation(async ({ ctx, input }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can review files." });
    const db = await requireDb();
    const rows = await withServiceAccess(() =>
      db.select().from(attachments).where(eq(attachments.id, input.id)).limit(1),
    );
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "File not found." });
    await withServiceAccess(() =>
      db.update(attachments).set({ status: input.approve ? "approved" : "blocked", reviewedBy: ctx.user.id, reviewedAt: new Date() }).where(eq(attachments.id, input.id)),
    );
    if (!input.approve) {
      // A rejected file is removed at once: it can never be downloaded, and its
      // bytes must not stay booked against the owner's quota.
      await deletePrimaryObject(rows[0].storageKey, { bytes: rows[0].byteSize, ownerId: rows[0].ownerId }).catch(
        (error: unknown) => {
          console.warn("[attachments] rejected file could not be removed", isStorageError(error) ? error.code : "unknown");
        },
      );
    }
    return { status: input.approve ? "approved" : "blocked" };
  }),

  download: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await withServiceAccess(() =>
      db.select().from(attachments).where(eq(attachments.id, input.id)).limit(1),
    );
    const row = rows[0];
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "File not found." });
    const admin = ctx.user.role === "admin";
    if (row.status !== "approved" && !admin) throw new TRPCError({ code: "FORBIDDEN", message: "This file is still under review." });
    if (!(await canAccessAttachmentTarget(db, row, { id: ctx.user.id, role: ctx.user.role }))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this file." });
    }
    if (!storageConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "File storage is not configured." });
    try {
      await checkDownloadRate(ctx.user.id);
      const { storageGetSignedUrl } = await import("./storage");
      const url = await storageGetSignedUrl(row.storageKey);
      return { url, fileName: row.fileName, contentType: row.contentType };
    } catch (error) {
      throw storageTrpcError(error, "The file could not be opened. Try again later.");
    }
  }),
});

/* ------------------------------------------------------- GitHub Developer Hub */

async function projectForViewer(db: Db, projectId: number, userId: number | null) {
  const rows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  const project = rows[0];
  if (!project) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
  const isOwner = userId === project.userId;
  const isPublicRepo = project.githubRepoVisibility === "public";
  if (!isOwner && !isPublicRepo) throw new TRPCError({ code: "FORBIDDEN", message: "This repository board belongs to the project owner." });
  return { project, isOwner };
}

export const developerRouter = router({
  overview: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.userId, ctx.user.id)))
      .orderBy(desc(projects.updatedAt));
    const linked = rows.filter((row) => row.githubRepoId);
    if (!linked.length) return { projects: [], webhook: { configured: Boolean(process.env.GITHUB_WEBHOOK_SECRET?.trim()) } };
    const ids = linked.map((row) => row.id);
    const [prs, issues, cards, deliveries] = await Promise.all([
      db.select({ projectId: githubPullRequests.projectId, c: count() }).from(githubPullRequests).where(inArray(githubPullRequests.projectId, ids)).groupBy(githubPullRequests.projectId),
      db.select({ projectId: githubIssues.projectId, c: count() }).from(githubIssues).where(inArray(githubIssues.projectId, ids)).groupBy(githubIssues.projectId),
      db.select({ projectId: kanbanCards.projectId, c: count() }).from(kanbanCards).where(inArray(kanbanCards.projectId, ids)).groupBy(kanbanCards.projectId),
      db.select({ projectId: githubWebhookDeliveries.projectId, c: count() }).from(githubWebhookDeliveries).where(inArray(githubWebhookDeliveries.projectId, ids)).groupBy(githubWebhookDeliveries.projectId),
    ]);
    const asMap = (rows: Array<{ projectId: number | null; c: number }>) => new Map(rows.filter((row) => row.projectId !== null).map((row) => [row.projectId as number, Number(row.c)]));
    const prMap = asMap(prs);
    const issueMap = asMap(issues);
    const cardMap = asMap(cards);
    const deliveryMap = asMap(deliveries);
    return {
      projects: linked.map((project) => ({
        id: project.id,
        slug: project.slug,
        title: project.title,
        repoOwner: project.githubRepoOwner,
        repoName: project.githubRepoName,
        visibility: project.githubRepoVisibility,
        pullRequests: prMap.get(project.id) ?? 0,
        issues: issueMap.get(project.id) ?? 0,
        cards: cardMap.get(project.id) ?? 0,
        deliveries: deliveryMap.get(project.id) ?? 0,
      })),
      webhook: { configured: Boolean(process.env.GITHUB_WEBHOOK_SECRET?.trim()) },
    };
  }),

  pullRequests: protectedProcedure.input(z.object({ projectId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    await projectForViewer(db, input.projectId, ctx.user.id);
    return db.select().from(githubPullRequests).where(eq(githubPullRequests.projectId, input.projectId)).orderBy(desc(githubPullRequests.number)).limit(50);
  }),

  issues: protectedProcedure.input(z.object({ projectId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    await projectForViewer(db, input.projectId, ctx.user.id);
    return db.select().from(githubIssues).where(eq(githubIssues.projectId, input.projectId)).orderBy(desc(githubIssues.number)).limit(50);
  }),

  deliveries: protectedProcedure.input(z.object({ projectId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const access = await projectForViewer(db, input.projectId, ctx.user.id);
    if (!access.isOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only the project owner can see webhook deliveries." });
    return db.select().from(githubWebhookDeliveries).where(eq(githubWebhookDeliveries.projectId, input.projectId)).orderBy(desc(githubWebhookDeliveries.createdAt)).limit(30);
  }),

  kanban: protectedProcedure.input(z.object({ projectId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const access = await projectForViewer(db, input.projectId, ctx.user.id);
    const cards = await db.select().from(kanbanCards).where(eq(kanbanCards.projectId, input.projectId)).orderBy(asc(kanbanCards.sortOrder), asc(kanbanCards.id));
    return { isOwner: access.isOwner, cards };
  }),

  createCard: protectedProcedure
    .input(z.object({ projectId: z.number().int(), title: z.string().trim().min(2).max(200), body: z.string().trim().max(2000).optional(), column: z.enum(["backlog", "todo", "in_progress", "review", "done"]).default("backlog") }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const access = await projectForViewer(db, input.projectId, ctx.user.id);
      if (!access.isOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only the project owner can add cards." });
      const existing = await db.select({ c: count() }).from(kanbanCards).where(eq(kanbanCards.projectId, input.projectId));
      const [inserted] = await db
        .insert(kanbanCards)
        .values({ projectId: input.projectId, title: input.title, body: input.body ?? null, column: input.column, sortOrder: Number(existing[0]?.c ?? 0), createdBy: ctx.user.id })
        .returning();
      return { id: inserted.id };
    }),

  moveCard: protectedProcedure
    .input(z.object({ id: z.number().int(), column: z.enum(["backlog", "todo", "in_progress", "review", "done"]) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(kanbanCards).where(eq(kanbanCards.id, input.id)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Card not found." });
      const access = await projectForViewer(db, rows[0].projectId, ctx.user.id);
      if (!access.isOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only the project owner can move cards." });
      await db.update(kanbanCards).set({ column: input.column, updatedAt: new Date() }).where(eq(kanbanCards.id, input.id));
      return { ok: true };
    }),

  deleteCard: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(kanbanCards).where(eq(kanbanCards.id, input.id)).limit(1);
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Card not found." });
    const access = await projectForViewer(db, rows[0].projectId, ctx.user.id);
    if (!access.isOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only the project owner can remove cards." });
    await db.delete(kanbanCards).where(eq(kanbanCards.id, input.id));
    return { ok: true };
  }),
});

/* ------------------------------------------------------------------ Discord */

function discordConfig() {
  const missing: string[] = [];
  if (!(process.env.DISCORD_CLIENT_ID ?? "").trim()) missing.push("DISCORD_CLIENT_ID");
  if (!(process.env.DISCORD_CLIENT_SECRET ?? "").trim()) missing.push("DISCORD_CLIENT_SECRET");
  if (!(process.env.DISCORD_OAUTH_CALLBACK_URL ?? "").trim()) missing.push("DISCORD_OAUTH_CALLBACK_URL");
  if (!discordEncryptionKey()) missing.push("DISCORD_TOKEN_ENCRYPTION_KEY");
  return { configured: missing.length === 0, missing };
}

function discordEncryptionKey(): Buffer | null {
  const encoded = (process.env.DISCORD_TOKEN_ENCRYPTION_KEY ?? "").trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  try {
    const key = Buffer.from(encoded, "base64");
    return key.length === 32 && key.toString("base64") === encoded ? key : null;
  } catch {
    return null;
  }
}

export function discordTokenKey(): Buffer | null {
  return discordEncryptionKey();
}

export const discordRouter = router({
  status: protectedProcedure.query(async ({ ctx }) => {
    const configuration = discordConfig();
    const db = await requireDb();
    const rows = await db.select().from(discordConnections).where(eq(discordConnections.userId, ctx.user.id)).limit(1);
    return {
      configured: configuration.configured,
      missing: configuration.missing,
      botConfigured: Boolean((process.env.DISCORD_BOT_TOKEN ?? "").trim()),
      connected: Boolean(rows[0]),
      username: rows[0]?.username ?? null,
      guildName: rows[0]?.guildName ?? null,
      isAdmin: ctx.user.role === "admin",
    };
  }),

  startConnect: protectedProcedure.mutation(async ({ ctx }) => {
    const configuration = discordConfig();
    if (!configuration.configured) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Discord is not configured yet. Missing: " + configuration.missing.join(", ") + "." });
    }
    const db = await requireDb();
    const state = randomBytes(24).toString("base64url");
    await db.insert(discordOAuthStates).values({
      stateHash: createHash("sha256").update(state).digest("hex"),
      userId: ctx.user.id,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const url = new URL("https://discord.com/oauth2/authorize");
    url.searchParams.set("client_id", (process.env.DISCORD_CLIENT_ID ?? "").trim());
    url.searchParams.set("redirect_uri", (process.env.DISCORD_OAUTH_CALLBACK_URL ?? "").trim());
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "identify");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "consent");
    return { url: url.toString() };
  }),

  unlink: protectedProcedure.mutation(async ({ ctx }) => {
    const db = await requireDb();
    await db.delete(discordConnections).where(eq(discordConnections.userId, ctx.user.id));
    return { ok: true };
  }),

  bridges: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Discord bridges." });
    const db = await requireDb();
    const rows = await db
      .select({ bridge: discordBridges, channel: { id: channels.id, name: channels.name, slug: channels.slug } })
      .from(discordBridges)
      .innerJoin(channels, eq(discordBridges.channelId, channels.id))
      .orderBy(asc(channels.name));
    return rows;
  }),

  upsertBridge: protectedProcedure
    .input(z.object({ channelId: z.number().int(), discordChannelId: z.string().trim().regex(/^\d{5,32}$/, "Use the numeric Discord channel ID."), enabled: z.boolean().default(true) }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Discord bridges." });
      const db = await requireDb();
      await db
        .insert(discordBridges)
        .values({ channelId: input.channelId, discordChannelId: input.discordChannelId, createdBy: ctx.user.id, enabled: input.enabled })
        .onConflictDoUpdate({ target: discordBridges.channelId, set: { discordChannelId: input.discordChannelId, enabled: input.enabled } });
      return { ok: true };
    }),

  removeBridge: protectedProcedure.input(z.object({ channelId: z.number().int() })).mutation(async ({ ctx, input }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Discord bridges." });
    const db = await requireDb();
    await db.delete(discordBridges).where(eq(discordBridges.channelId, input.channelId));
    return { ok: true };
  }),

});

/** Queue one outgoing Discord message when a bridged channel gets a new message. */
export async function enqueueDiscordRelay(db: Db, channelId: number, messageId: number) {
  const bridges = await db.select().from(discordBridges).where(and(eq(discordBridges.channelId, channelId), eq(discordBridges.enabled, true))).limit(1);
  if (!bridges[0]) return;
  await db.insert(discordRelayQueue).values({ bridgeId: bridges[0].id, messageId }).onConflictDoNothing();
}

/**
 * Send queued Commons messages to bridged Discord channels with a bot token.
 * Rows are retried up to five times, then marked failed. When
 * DISCORD_BOT_TOKEN is not set this does nothing and returns skipped: true.
 */
export async function processDiscordRelayQueue(limit = 20) {
  const token = (process.env.DISCORD_BOT_TOKEN ?? "").trim();
  if (!token) return { sent: 0, failed: 0, skipped: true };
  const db = await getDb();
  if (!db) return { sent: 0, failed: 0, skipped: true };
  const rows = await withServiceAccess(async () => await db
    .select({
      id: discordRelayQueue.id,
      attempts: discordRelayQueue.attempts,
      discordChannelId: discordBridges.discordChannelId,
      content: messages.content,
      authorName: profiles.displayName,
    })
    .from(discordRelayQueue)
    .innerJoin(discordBridges, eq(discordRelayQueue.bridgeId, discordBridges.id))
    .innerJoin(messages, eq(discordRelayQueue.messageId, messages.id))
    .leftJoin(profiles, eq(messages.authorId, profiles.userId))
    .where(and(eq(discordRelayQueue.status, "pending"), eq(discordBridges.enabled, true)))
    .orderBy(asc(discordRelayQueue.id))
    .limit(limit));
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const content = `**${row.authorName ?? "Member"}**: ${row.content}`.slice(0, 2000);
    try {
      const response = await fetch(`https://discord.com/api/v10/channels/${row.discordChannelId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 200);
        throw new Error(`Discord returned ${response.status}. ${detail}`.slice(0, 300));
      }
      await db.update(discordRelayQueue).set({ status: "sent", attempts: row.attempts + 1, detail: null }).where(eq(discordRelayQueue.id, row.id));
      sent += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      const status = attempts >= 5 ? "failed" : "pending";
      await db
        .update(discordRelayQueue)
        .set({ status, attempts, detail: error instanceof Error ? error.message.slice(0, 300) : "Unknown error" })
        .where(eq(discordRelayQueue.id, row.id));
      failed += 1;
    }
  }
  return { sent, failed, skipped: false };
}

export const discordCrypto = { encrypt: encryptGithubSecret, decrypt: decryptGithubSecret };

/* ------------------------------------------------------------------ Slack */

function slackConfig() {
  const missing: string[] = [];
  if (!(process.env.SLACK_CLIENT_ID ?? "").trim()) missing.push("SLACK_CLIENT_ID");
  if (!(process.env.SLACK_CLIENT_SECRET ?? "").trim()) missing.push("SLACK_CLIENT_SECRET");
  if (!(process.env.SLACK_OAUTH_CALLBACK_URL ?? "").trim()) missing.push("SLACK_OAUTH_CALLBACK_URL");
  if (!decodeSlackEncryptionKey()) missing.push("SLACK_TOKEN_ENCRYPTION_KEY");
  return { configured: missing.length === 0, missing };
}

function decodeSlackEncryptionKey(): Buffer | null {
  const encoded = (process.env.SLACK_TOKEN_ENCRYPTION_KEY ?? process.env.GITHUB_TOKEN_ENCRYPTION_KEY ?? "").trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  try {
    const key = Buffer.from(encoded, "base64");
    return key.length === 32 && key.toString("base64") === encoded ? key : null;
  } catch {
    return null;
  }
}

export const slackCrypto = { encrypt: encryptGithubSecret, decrypt: decryptGithubSecret };

export const slackRouter = router({
  status: protectedProcedure.query(async ({ ctx }) => {
    const configuration = slackConfig();
    const db = await requireDb();
    const rows = await db.select().from(slackConnections).where(eq(slackConnections.userId, ctx.user.id)).limit(1);
    return {
      configured: configuration.configured,
      connected: rows.length > 0,
      account: rows[0]?.teamName ? `${rows[0].teamName}` : null,
      teamId: rows[0]?.teamId ?? null,
      missing: configuration.missing,
      isAdmin: ctx.user.role === "admin",
    };
  }),

  startConnect: protectedProcedure
    .input(z.object({ platform: z.enum(["web", "native"]) }))
    .mutation(({ ctx, input }) => startSlackConnect(ctx.user.id, ctx.req, input.platform)),

  unlink: protectedProcedure.mutation(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db.select().from(slackConnections).where(eq(slackConnections.userId, ctx.user.id)).limit(1);
    const connection = rows[0];
    if (!connection) return { disconnected: true };
    await db.delete(slackConnections).where(eq(slackConnections.id, connection.id));
    return { disconnected: true };
  }),

  bridges: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Slack bridges." });
    const db = await requireDb();
    return db
      .select({ bridge: slackBridges, channel: { id: channels.id, name: channels.name, slug: channels.slug } })
      .from(slackBridges)
      .innerJoin(channels, eq(slackBridges.channelId, channels.id));
  }),

  upsertBridge: protectedProcedure
    .input(z.object({ channelId: z.number().int(), slackChannelId: z.string().trim().regex(/^[CG][A-Z0-9]{8,12}$/, "Use a Slack channel ID like C0123456789."), enabled: z.boolean().default(true) }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Slack bridges." });
      const db = await requireDb();
      const connections = await db.select().from(slackConnections).where(eq(slackConnections.userId, ctx.user.id)).limit(1);
      const teamId = connections[0]?.teamId ?? null;
      await db
        .insert(slackBridges)
        .values({ channelId: input.channelId, slackChannelId: input.slackChannelId, teamId, createdBy: ctx.user.id, enabled: input.enabled })
        .onConflictDoUpdate({ target: slackBridges.channelId, set: { slackChannelId: input.slackChannelId, teamId, enabled: input.enabled } });
      return { ok: true };
    }),

  removeBridge: protectedProcedure
    .input(z.object({ channelId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can manage Slack bridges." });
      const db = await requireDb();
      await db.delete(slackBridges).where(eq(slackBridges.channelId, input.channelId));
      return { ok: true };
    }),
});

/** Queue one outgoing Slack message when a bridged channel gets a new message. */
export async function enqueueSlackRelay(db: Db, channelId: number, messageId: number) {
  const bridges = await db.select().from(slackBridges).where(and(eq(slackBridges.channelId, channelId), eq(slackBridges.enabled, true))).limit(1);
  if (!bridges[0]) return;
  await db.insert(slackRelayQueue).values({ bridgeId: bridges[0].id, messageId }).onConflictDoNothing();
}

/**
 * Send queued Commons messages to bridged Slack channels. Rows are retried up to
 * five times, then marked failed. When no workspace is connected or no bot token
 * is available this does nothing and returns skipped: true.
 */
export async function processSlackRelayQueue(limit = 20) {
  const db = await getDb();
  if (!db) return { sent: 0, failed: 0, skipped: true };
  const rows = await withServiceAccess(async () => await db
    .select({
      id: slackRelayQueue.id,
      attempts: slackRelayQueue.attempts,
      bridgeId: slackRelayQueue.bridgeId,
      slackChannelId: slackBridges.slackChannelId,
      content: messages.content,
      authorName: profiles.displayName,
      teamId: slackConnections.teamId,
      encryptedBotToken: slackConnections.encryptedBotToken,
    })
    .from(slackRelayQueue)
    .innerJoin(slackBridges, eq(slackRelayQueue.bridgeId, slackBridges.id))
    .innerJoin(messages, eq(slackRelayQueue.messageId, messages.id))
    .leftJoin(profiles, eq(messages.authorId, profiles.userId))
    .leftJoin(slackConnections, eq(slackConnections.teamId, slackBridges.teamId))
    .where(and(eq(slackRelayQueue.status, "pending"), eq(slackBridges.enabled, true)))
    .orderBy(asc(slackRelayQueue.id))
    .limit(limit));
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    if (!row.encryptedBotToken) {
      const attempts = row.attempts + 1;
      const status = attempts >= 5 ? "failed" : "pending";
      await db.update(slackRelayQueue).set({ status, attempts, detail: "No connected Slack workspace for this bridge." }).where(eq(slackRelayQueue.id, row.id));
      failed += 1;
      continue;
    }
    let token: string;
    try {
      token = decryptGithubSecret(row.encryptedBotToken, decodeSlackEncryptionKey()!);
    } catch {
      const attempts = row.attempts + 1;
      const status = attempts >= 5 ? "failed" : "pending";
      await db.update(slackRelayQueue).set({ status, attempts, detail: "Stored Slack token could not be read." }).where(eq(slackRelayQueue.id, row.id));
      failed += 1;
      continue;
    }
    const content = `*${row.authorName ?? "Member"}*: ${row.content}`.slice(0, 3900);
    try {
      const response = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ channel: row.slackChannelId, text: content }),
      });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) {
        throw new Error(`Slack returned ${response.status}. ${result.error ?? ""}`.slice(0, 300));
      }
      await db.update(slackRelayQueue).set({ status: "sent", attempts: row.attempts + 1, detail: null }).where(eq(slackRelayQueue.id, row.id));
      sent += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      const status = attempts >= 5 ? "failed" : "pending";
      await db
        .update(slackRelayQueue)
        .set({ status, attempts, detail: error instanceof Error ? error.message.slice(0, 300) : "Unknown error" })
        .where(eq(slackRelayQueue.id, row.id));
      failed += 1;
    }
  }
  return { sent, failed, skipped: false };
}

/* --------------------------------------------------------- Connected services */

export const servicesRouter = router({
  status: protectedProcedure.query(async ({ ctx }) => {
    const githubConfiguration = getGithubConfigurationStatus();
    const github = await getGithubConnectionStatus(ctx.user.id).catch(() => null);
    const db = await requireDb();
    const judgeInfo = judgeProvider();
    const services = [
      {
        id: "github",
        name: "GitHub",
        description: "Repository access, pull requests, issues and the project Kanban board.",
        configured: githubConfiguration.configured,
        connected: Boolean(github?.connected),
        account: github?.githubLogin ? `@${github.githubLogin}` : null,
        missing: githubConfiguration.missing,
        note: githubConfiguration.configured ? null : "Set the GitHub App keys and the token encryption key.",
        href: "github",
      },
      {
        id: "slack",
        name: "Slack",
        description: "Mirror Commons channel messages into Slack and link your Slack workspace.",
        configured: slackConfig().configured,
        connected: (await db.select().from(slackConnections).where(eq(slackConnections.userId, ctx.user.id)).limit(1)).length > 0,
        account: (await db.select().from(slackConnections).where(eq(slackConnections.userId, ctx.user.id)).limit(1))[0]?.teamName ?? null,
        missing: slackConfig().missing,
        note: slackConfig().configured ? null : "Set the Slack app keys, callback URL, signing secret and token encryption key.",
        href: "slack",
      },
      {
        id: "storage",
        name: "File storage",
        description: "Uploads for post, project, message and lesson attachments.",
        configured: storageConfigured(),
        connected: storageConfigured(),
        account: null,
        missing: storageConfigured() ? [] : missingPrimaryVariables(),
        note: "Cloudflare R2, separate from the encrypted backup bucket. No virus scanner is connected. Uploads wait in quarantine.",
        href: "storage",
      },
      {
        id: "ai",
        name: "AI coach",
        description: "Hint, review and explain modes in Practice and the assistant.",
        configured: isNvidiaConfigured(),
        connected: isNvidiaConfigured(),
        account: null,
        missing: isNvidiaConfigured() ? [] : ["NVIDIA_API_KEY"],
        note: null,
        href: "ai",
      },
      {
        id: "voice",
        name: "Voice rooms",
        description: "Study rooms and pair-programming sessions.",
        configured: Boolean(ENV.livekitUrl && ENV.livekitApiKey && ENV.livekitApiSecret),
        connected: Boolean(ENV.livekitUrl && ENV.livekitApiKey && ENV.livekitApiSecret),
        account: null,
        missing: ENV.livekitUrl ? [] : ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"],
        note: null,
        href: "voice",
      },
      {
        id: "judge",
        name: "Code judge",
        description: "Runs practice submissions against hidden tests.",
        configured: true,
        connected: true,
        account: judgeInfo.baseUrl,
        missing: [],
        note:
          judgeInfo.provider === "onlinecompiler-guest"
            ? "Free OnlineCompiler.io guest API with no key. Runs are limited to 20 per hour per address. Set ONLINECOMPILER_API_KEY for the free 50,000-run plan."
            : null,
        href: "judge",
      },
    ];
    return { services };
  }),
});
