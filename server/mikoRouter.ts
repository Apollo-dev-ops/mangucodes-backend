import { router, protectedProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { profiles } from "../drizzle/schema";
import { runMikoChat } from "./miko/mikoChat";
import { getAllTools, executeTool, toolCount, toolRequiresConfirmation } from "./miko/tools";
import { getUserContext } from "./miko/context";
import { listMikoModels } from "./miko/models";
import {
  addMemory,
  clearMemories,
  deleteMemory,
  isMemoryEnabled,
  listMemories,
  setMemoryEnabled,
} from "./miko/memory";
import { checkGlobalLimits, acquireGlobalSlot, releaseGlobalSlot } from "./ai/governor/globalGovernor";
import { checkUserLimits } from "./ai/governor/userGovernor";
import { resolveLocation, recordLocation } from "./miko/context/locationContext";
import { getDailyUsage, recordUsage } from "./ai/usage/usageTracker";
import { allowanceForLevel } from "./ai/usage/allowanceConfig";
import {
  appendMessage,
  findAssistantByIdempotencyKey,
  createConversation,
  deleteAllConversations,
  deleteConversation,
  deleteMessagesAfter,
  getConversation,
  listConversations,
  recentHistory,
  renameConversation,
  setPinned,
  titleFromMessage,
} from "./miko/conversations";

async function staffRoleFor(userId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return p?.staffRole ?? null;
}

export const mikoRouter = router({
  /**
   * One chat turn. The conversation is created on the first message, the turn
   * is stored, and token usage is written to the database so the usage screen
   * shows real numbers after a restart.
   */
  chat: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive().optional(),
        userMessage: z.string().min(1).max(4000),
        currentRoute: z.string().max(200).optional(),
        maxTokens: z.number().int().min(256).max(8192).optional(),
        idempotencyKey: z.string().max(128).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const staffRole = await staffRoleFor(userId);

      let conversationId = input.conversationId;
      if (conversationId) {
        const owned = await getConversation(userId, conversationId);
        if (!owned) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
      } else {
        const created = await createConversation(userId, titleFromMessage(input.userMessage));
        conversationId = created.id;
      }

      const history = await recentHistory(conversationId, 20);
      const isFirstMessage = history.length === 0;

      const globalCheck = await checkGlobalLimits();
      if (!globalCheck.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: globalCheck.reason ?? "global limit" });
      const userCheck = await checkUserLimits(userId, 1);
      if (!userCheck.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: userCheck.reason ?? "user limit" });

      // Idempotency: return the stored answer instead of running again.
      if (input.idempotencyKey) {
        const existing = await findAssistantByIdempotencyKey(conversationId!, input.idempotencyKey);
        if (existing) {
          return { conversationId: conversationId!, message: existing, model: existing.model, usage: existing.usage, activity: existing.activity, error: existing.error ?? null };
        }
      }

      await appendMessage({ conversationId, role: "user", content: input.userMessage });

      await acquireGlobalSlot();
      let result;
      try {
        result = await runMikoChat({
          userId,
          userRole: ctx.user.role ?? "user",
          staffRole,
          userMessage: input.userMessage,
          conversationHistory: history,
          currentRoute: input.currentRoute,
          maxTokens: input.maxTokens,
        });
      } finally {
        await releaseGlobalSlot();
      }

      const stored = await appendMessage({
        conversationId,
        role: "assistant",
        content: result.content,
        model: result.model || null,
        activity: result.activity,
        usage: result.usage,
        error: result.error ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      });

      if (!result.error && result.usage.totalTokens > 0) {
        await recordUsage(userId, result.usage.totalTokens, 1);
      }

      if (isFirstMessage) {
        const title = titleFromMessage(input.userMessage);
        if (title !== "New chat") await renameConversation(userId, conversationId, title);
      }

      return { conversationId, message: stored, model: result.model, usage: result.usage, activity: result.activity, error: result.error ?? null };
    }),

  /**
   * Regenerate the last answer. The last user message is answered again with
   * the history that came before it. A failed answer can be retried this way.
   */
  regenerate: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), currentRoute: z.string().max(200).optional() }))
    .mutation(async ({ ctx, input }) => {
      const owned = await getConversation(ctx.user.id, input.conversationId);
      if (!owned) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
      const messages = owned.messages;
      let lastUserIndex = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "user") {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex < 0) throw new TRPCError({ code: "BAD_REQUEST", message: "There is no message to answer again." });

      const lastUser = messages[lastUserIndex];
      const history = messages.slice(0, lastUserIndex).map((m) => ({ role: m.role, content: m.content }));
      // Replace the previous answer instead of adding a second one beside it.
      await deleteMessagesAfter(input.conversationId, lastUser.id);
      const globalCheck = await checkGlobalLimits();
      if (!globalCheck.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: globalCheck.reason ?? "global limit" });

      await acquireGlobalSlot();
      let result;
      try {
        result = await runMikoChat({
          userId: ctx.user.id,
          userRole: ctx.user.role ?? "user",
          staffRole: await staffRoleFor(ctx.user.id),
          userMessage: lastUser.content,
          conversationHistory: history.slice(-20),
          currentRoute: input.currentRoute,
        });
      } finally {
        await releaseGlobalSlot();
      }

      const stored = await appendMessage({
        conversationId: input.conversationId,
        role: "assistant",
        content: result.content,
        model: result.model || null,
        activity: result.activity,
        usage: result.usage,
        error: result.error ?? null,
      });
      if (!result.error && result.usage.totalTokens > 0) {
        await recordUsage(ctx.user.id, result.usage.totalTokens, 1);
      }
      return { conversationId: input.conversationId, message: stored, error: result.error ?? null };
    }),

  conversations: router({
    list: protectedProcedure
      .input(z.object({ search: z.string().max(120).optional() }).optional())
      .query(({ ctx, input }) => listConversations(ctx.user.id, input?.search)),

    create: protectedProcedure
      .input(z.object({ title: z.string().max(120).optional() }).optional())
      .mutation(({ ctx, input }) => createConversation(ctx.user.id, input?.title ?? "New chat")),

    get: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          beforeId: z.number().int().positive().optional(),
          limit: z.number().int().min(1).max(200).default(60),
        }),
      )
      .query(async ({ ctx, input }) => {
        const found = await getConversation(ctx.user.id, input.id, { beforeId: input.beforeId, limit: input.limit });
        if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "Conversation not found." });
        return found;
      }),

    rename: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), title: z.string().min(1).max(120) }))
      .mutation(async ({ ctx, input }) => {
        const ok = await renameConversation(ctx.user.id, input.id, input.title);
        if (!ok) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),

    pin: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), pinned: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        const ok = await setPinned(ctx.user.id, input.id, input.pinned);
        if (!ok) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),

    remove: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const ok = await deleteConversation(ctx.user.id, input.id);
        if (!ok) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),

    clearAll: protectedProcedure.mutation(async ({ ctx }) => ({ removed: await deleteAllConversations(ctx.user.id) })),
  }),

  /** The model Miko really answers with, and nothing that cannot answer. */
  models: protectedProcedure.query(() => listMikoModels()),

  /** Long-term memory the user controls. It is never filled automatically. */
  memory: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const [enabled, rows] = await Promise.all([isMemoryEnabled(ctx.user.id), listMemories(ctx.user.id)]);
      return { enabled, memories: rows };
    }),
    add: protectedProcedure
      .input(z.object({ content: z.string().trim().min(3).max(500) }))
      .mutation(async ({ ctx, input }) => {
        const row = await addMemory(ctx.user.id, input.content);
        if (!row) throw new TRPCError({ code: "BAD_REQUEST", message: "The memory is empty." });
        return row;
      }),
    remove: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const ok = await deleteMemory(ctx.user.id, input.id);
        if (!ok) throw new TRPCError({ code: "NOT_FOUND", message: "Memory not found." });
        return { ok: true };
      }),
    clear: protectedProcedure.mutation(async ({ ctx }) => ({ removed: await clearMemories(ctx.user.id) })),
    setEnabled: protectedProcedure
      .input(z.object({ enabled: z.boolean() }))
      .mutation(async ({ ctx, input }) => ({ enabled: await setMemoryEnabled(ctx.user.id, input.enabled) })),
  }),

  /** Real usage for the signed-in user: database counter plus rank allowance. */
  usage: protectedProcedure.query(async ({ ctx }) => {
    const daily = await getDailyUsage(ctx.user.id);
    const snapshot = await getUserContext(ctx.user.id, ctx.user.role ?? "user", (await staffRoleFor(ctx.user.id)) ?? undefined);
    const level = snapshot.engagement?.level.n ?? 1;
    const allowance = allowanceForLevel(level);
    return {
      ...daily,
      allowance,
      remainingTokens: Math.max(0, allowance.dailyTokens - daily.tokens),
      remainingRequests: Math.max(0, allowance.dailyRequests - daily.requests),
    };
  }),

  tools: router({
    list: protectedProcedure.query(() =>
      getAllTools().map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        permissionClass: t.permissionClass,
        requiresConfirmation: t.requiresConfirmation,
        adminOnly: Boolean(t.adminOnly),
      })),
    ),
    count: protectedProcedure.query(() => ({ count: toolCount() })),
    execute: protectedProcedure
      .input(
        z.object({
          toolId: z.string(),
          input: z.record(z.string(), z.any()).optional(),
          confirmed: z.boolean().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const staffRole = await staffRoleFor(ctx.user.id);
        const ctxObj = {
          userId: ctx.user.id,
          userRole: ctx.user.role ?? "user",
          staffRole: staffRole ?? undefined,
        };
        return executeTool(input.toolId, ctxObj, input.input ?? {}, { confirmed: input.confirmed });
      }),
    requiresConfirmation: protectedProcedure
      .input(z.object({ toolId: z.string() }))
      .query(({ input }) => ({ requiresConfirmation: toolRequiresConfirmation(input.toolId) })),
  }),

  context: protectedProcedure.query(async ({ ctx }) => {
    const staffRole = await staffRoleFor(ctx.user.id);
    return getUserContext(ctx.user.id, ctx.user.role ?? "user", staffRole);
  }),

  location: router({
    update: protectedProcedure.input(z.object({ route: z.string() })).mutation(({ ctx, input }) => {
      recordLocation(ctx.user.id, input.route);
      return { ok: true };
    }),
    resolve: protectedProcedure
      .input(z.object({ route: z.string() }))
      .query(({ ctx, input }) => resolveLocation(input.route, { id: ctx.user.id, role: ctx.user.role ?? "user" })),
  }),
});
