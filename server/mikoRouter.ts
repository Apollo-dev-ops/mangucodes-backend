import { router, protectedProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { profiles } from "../drizzle/schema";
import { runMikoChat } from "./miko/mikoChat";
import { getAllTools, getTool, executeTool, toolCount, toolRequiresConfirmation } from "./miko/tools";
import { getUserContext } from "./miko/context";
import { checkGlobalLimits, acquireGlobalSlot, releaseGlobalSlot } from "./ai/governor/globalGovernor";
import { checkUserLimits } from "./ai/governor/userGovernor";
import { resolveLocation, recordLocation } from "./miko/context/locationContext";

export const mikoRouter = router({
  chat: protectedProcedure
    .input(z.object({
      userMessage: z.string().min(1).max(4000),
      conversationHistory: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).optional(),
      currentRoute: z.string().optional(),
      maxTokens: z.number().int().min(256).max(8192).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      let staffRole: string | null = null;
      if (db) {
        const [p] = await db.select().from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1);
        staffRole = p?.staffRole ?? null;
      }
      const globalCheck = await checkGlobalLimits();
      if (!globalCheck.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: globalCheck.reason ?? "global limit" });
      const userCheck = await checkUserLimits(ctx.user.id, 1);
      if (!userCheck.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: userCheck.reason ?? "user limit" });
      await acquireGlobalSlot();
      try {
        const result = await runMikoChat({
          userId: ctx.user.id,
          userRole: ctx.user.role ?? "user",
          staffRole,
          userMessage: input.userMessage,
          conversationHistory: input.conversationHistory,
          currentRoute: input.currentRoute,
          maxTokens: input.maxTokens,
        });
        return result;
      } finally {
        await releaseGlobalSlot();
      }
    }),

  tools: router({
    list: protectedProcedure.query(() => {
      return getAllTools().map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        permissionClass: t.permissionClass,
        requiresConfirmation: t.requiresConfirmation,
      }));
    }),
    count: protectedProcedure.query(() => ({ count: toolCount() })),
    execute: protectedProcedure
      .input(z.object({
        toolId: z.string(),
        input: z.record(z.string(), z.any()).optional(),
        confirmed: z.boolean().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        let staffRole: string | null = null;
        if (db) {
          const [p] = await db.select().from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1);
          staffRole = p?.staffRole ?? null;
        }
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
    const db = await getDb();
    let staffRole: string | null = null;
    if (db) {
      const [p] = await db.select().from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1);
      staffRole = p?.staffRole ?? null;
    }
    return getUserContext(ctx.user.id, ctx.user.role ?? "user", staffRole);
  }),

  location: router({
    update: protectedProcedure
      .input(z.object({ route: z.string() }))
      .mutation(({ ctx, input }) => {
        recordLocation(ctx.user.id, input.route);
        return { ok: true };
      }),
    resolve: protectedProcedure
      .input(z.object({ route: z.string() }))
      .query(({ ctx, input }) => {
        return resolveLocation(input.route, { id: ctx.user.id, role: ctx.user.role ?? "user" });
      }),
  }),
});
