/**
 * AI Platform control plane.
 *
 * Every procedure here is admin-only. The platform shows what the database
 * and configuration actually hold. When a value is not recorded, the response
 * says so instead of inventing a number.
 */

import { and, desc, eq, gte, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import {
  aiDailyUsage,
  aiFeedback,
  aiSecurityIncidents,
  evalRuns,
  integrationEvents,
  judgeAppeals,
  judgeEvaluations,
  judgeReviewDecisions,
  knowledgeDocuments,
  mikoConversations,
  mikoMessages,
  modelVersions,
  roleAuditLog,
  sandboxExecutions,
  toolAuditLog,
} from "../drizzle/schema";
import { MODEL_REGISTRY, setModelEnabled, persistModelEnabled } from "./ai/modelRegistry";
import { isNvidiaConfigured } from "./_core/nvidia";
import { isGroqConfigured } from "./_core/groq";
import { isToolAllowed } from "./aiSecurity";
import { getAllTools } from "./miko/tools";
import { LOCAL_EMBED_MODEL, nvidiaEmbedModelName } from "./embeddings";

async function db() {
  const instance = await getDb();
  if (!instance) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return instance;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const platformRouter = router({
  /** Everything the overview needs, in one round trip. */
  overview: adminProcedure.query(async () => {
    const d = await db();
    const since = new Date(Date.now() - 7 * DAY_MS);
    const [knowledge, feedback, incidents, pendingEvents, evals, judgePending, appealsOpen, conversations, executions, activeModels] =
      await Promise.all([
        d.select({ total: sql<number>`count(*)`, verified: sql<number>`count(*) filter (where ${knowledgeDocuments.verified})` }).from(knowledgeDocuments),
        d.select({ total: sql<number>`count(*)`, unhelpful: sql<number>`count(*) filter (where ${aiFeedback.rating} = 'unhelpful')` }).from(aiFeedback),
        d.select({ total: sql<number>`count(*)` }).from(aiSecurityIncidents),
        d.select({ total: sql<number>`count(*)` }).from(integrationEvents).where(eq(integrationEvents.status, "pending")),
        d.select({ total: sql<number>`count(*)` }).from(evalRuns).where(gte(evalRuns.createdAt, since)),
        d.select({ total: sql<number>`count(*)` }).from(judgeEvaluations).where(eq(judgeEvaluations.reviewStatus, "pending")),
        d.select({ total: sql<number>`count(*)` }).from(judgeAppeals).where(eq(judgeAppeals.status, "open")),
        d.select({ total: sql<number>`count(*)` }).from(mikoConversations),
        d.select({ total: sql<number>`count(*)` }).from(sandboxExecutions),
        d.select({ total: sql<number>`count(*)` }).from(modelVersions).where(eq(modelVersions.active, true)),
      ]);

    return {
      counts: {
        knowledgeDocuments: Number(knowledge[0]?.total ?? 0),
        knowledgeVerified: Number(knowledge[0]?.verified ?? 0),
        feedback: Number(feedback[0]?.total ?? 0),
        feedbackUnhelpful: Number(feedback[0]?.unhelpful ?? 0),
        incidents: Number(incidents[0]?.total ?? 0),
        pendingIntegrationEvents: Number(pendingEvents[0]?.total ?? 0),
        evalRuns7d: Number(evals[0]?.total ?? 0),
        judgePendingReview: Number(judgePending[0]?.total ?? 0),
        judgeOpenAppeals: Number(appealsOpen[0]?.total ?? 0),
        mikoConversations: Number(conversations[0]?.total ?? 0),
        sandboxExecutions: Number(executions[0]?.total ?? 0),
        activeModelVersions: Number(activeModels[0]?.total ?? 0),
      },
      providers: await providerStatus(),
      judge0: judge0Status(),
    };
  }),

  /** Provider state. A key being present is reported as "configured", not healthy. */
  providers: adminProcedure.query(() => providerStatus()),

  models: adminProcedure.query(async () => {
    const d = await db();
    const versions = await d.select().from(modelVersions).orderBy(desc(modelVersions.createdAt)).limit(50);
    return {
      registry: MODEL_REGISTRY.map((m) => ({
        id: m.id,
        provider: m.provider,
        role: m.role,
        enabled: m.enabled,
        maxTokens: m.limits.maxTokens,
        contextWindow: m.limits.contextWindow,
        requestsPerMinute: m.limits.requestsPerMinute,
        timeoutMs: m.limits.timeoutMs,
        providerConfigured: m.provider === "nvidia" ? isNvidiaConfigured() : isGroqConfigured(),
      })),
      versions,
    };
  }),

  modelToggle: adminProcedure
    .input(z.object({ id: z.string(), enabled: z.boolean() }))
    .mutation(async ({ input }) => {
      const ok = setModelEnabled(input.id, input.enabled);
      if (!ok) throw new TRPCError({ code: "NOT_FOUND", message: "Model not found." });
      await persistModelEnabled(input.id, input.enabled);
      return { ok: true, id: input.id, enabled: input.enabled };
    }),

  usage: adminProcedure.query(async () => {
    const d = await db();
    const days = await d
      .select({
        day: aiDailyUsage.day,
        tokens: sql<number>`sum(${aiDailyUsage.tokens})`,
        requests: sql<number>`sum(${aiDailyUsage.requests})`,
        users: sql<number>`count(distinct ${aiDailyUsage.userId})`,
      })
      .from(aiDailyUsage)
      .groupBy(aiDailyUsage.day)
      .orderBy(desc(aiDailyUsage.day))
      .limit(14);

    const today = new Date().toISOString().slice(0, 10);
    const top = await d
      .select({ userId: aiDailyUsage.userId, tokens: aiDailyUsage.tokens, requests: aiDailyUsage.requests })
      .from(aiDailyUsage)
      .where(eq(aiDailyUsage.day, today))
      .orderBy(desc(aiDailyUsage.tokens))
      .limit(10);

    const totals = days.reduce(
      (acc, row) => ({ tokens: acc.tokens + Number(row.tokens ?? 0), requests: acc.requests + Number(row.requests ?? 0) }),
      { tokens: 0, requests: 0 },
    );

    return {
      days: days.map((r) => ({ day: r.day, tokens: Number(r.tokens ?? 0), requests: Number(r.requests ?? 0), users: Number(r.users ?? 0) })),
      today: top.map((r) => ({ userId: r.userId, tokens: r.tokens, requests: r.requests })),
      totals,
      // Cost is not instrumented: no provider price list or billing data is stored.
      costTracked: false,
      latencyTracked: false,
    };
  }),

  knowledge: router({
    list: adminProcedure.query(async () => {
      const d = await db();
      const rows = await d.select().from(knowledgeDocuments).orderBy(desc(knowledgeDocuments.createdAt)).limit(200);
      return rows.map((r) => {
        const vector = Array.isArray(r.embedding) ? (r.embedding as number[]) : [];
        return {
          id: r.id,
          title: r.title,
          source: r.source,
          verified: r.verified,
          embeddingModel: r.embeddingModel,
          dimensions: vector.length,
          embedState: vector.length === 0 ? ("missing" as const) : r.embeddingModel === LOCAL_EMBED_MODEL ? ("local_fallback" as const) : ("model" as const),
          createdAt: r.createdAt,
          excerpt: r.content.slice(0, 200),
        };
      });
    }),
    verify: adminProcedure
      .input(z.object({ id: z.number().int().positive(), verified: z.boolean() }))
      .mutation(async ({ input }) => {
        const d = await db();
        const [row] = await d
          .update(knowledgeDocuments)
          .set({ verified: input.verified, updatedAt: new Date() })
          .where(eq(knowledgeDocuments.id, input.id))
          .returning({ id: knowledgeDocuments.id });
        if (!row) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),
    remove: adminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const d = await db();
      const [row] = await d.delete(knowledgeDocuments).where(eq(knowledgeDocuments.id, input.id)).returning({ id: knowledgeDocuments.id });
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return { ok: true };
    }),
    embeddingInfo: adminProcedure.query(() => ({
      nvidiaModel: nvidiaEmbedModelName(),
      localFallbackModel: LOCAL_EMBED_MODEL,
      nvidiaConfigured: isNvidiaConfigured(),
      storage: "jsonb" as const,
    })),
  }),

  feedback: adminProcedure
    .input(z.object({ rating: z.enum(["helpful", "unhelpful"]).optional() }).optional())
    .query(async ({ input }) => {
      const d = await db();
      const rows = await d
        .select()
        .from(aiFeedback)
        .where(input?.rating ? eq(aiFeedback.rating, input.rating) : undefined)
        .orderBy(desc(aiFeedback.createdAt))
        .limit(200);
      return rows;
    }),

  security: adminProcedure.query(async () => {
    const d = await db();
    return d.select().from(aiSecurityIncidents).orderBy(desc(aiSecurityIncidents.createdAt)).limit(200);
  }),

  integrations: router({
    list: adminProcedure
      .input(z.object({ status: z.enum(["pending", "done", "failed"]).optional() }).optional())
      .query(async ({ input }) => {
        const d = await db();
        return d
          .select()
          .from(integrationEvents)
          .where(input?.status ? eq(integrationEvents.status, input.status) : undefined)
          .orderBy(desc(integrationEvents.createdAt))
          .limit(100);
      }),
    /** Put a failed or stuck event back in the queue. The unique key prevents copies. */
    retry: adminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const d = await db();
      const [row] = await d
        .update(integrationEvents)
        .set({ status: "pending", processedAt: null })
        .where(eq(integrationEvents.id, input.id))
        .returning({ id: integrationEvents.id });
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return { ok: true };
    }),
    /** Close an event after a person handled it outside the queue. */
    resolve: adminProcedure
      .input(z.object({ id: z.number().int().positive(), status: z.enum(["done", "failed"]), note: z.string().max(500).optional() }))
      .mutation(async ({ input }) => {
        const d = await db();
        const [row] = await d
          .update(integrationEvents)
          .set({ status: input.status, processedAt: new Date(), result: { handledBy: "admin", note: input.note ?? null } })
          .where(eq(integrationEvents.id, input.id))
          .returning({ id: integrationEvents.id });
        if (!row) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),
  }),

  tools: adminProcedure.query(async () => {
    const d = await db();
    const audit = await d.select().from(toolAuditLog).orderBy(desc(toolAuditLog.createdAt)).limit(100);
    return {
      tools: getAllTools().map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        permissionClass: t.permissionClass,
        requiresConfirmation: t.requiresConfirmation,
        adminOnly: Boolean(t.adminOnly),
        allowlisted: isToolAllowed(t.id),
      })),
      audit,
      // server/miko/tools/index.ts writes one row per executeTool call.
      auditWriterConnected: true,
    };
  }),

  audit: adminProcedure.query(async () => {
    const d = await db();
    const [roles, reviews, tools, models] = await Promise.all([
      d
        .select({ id: roleAuditLog.id, action: roleAuditLog.action, actorId: roleAuditLog.actorId, createdAt: roleAuditLog.createdAt })
        .from(roleAuditLog)
        .orderBy(desc(roleAuditLog.createdAt))
        .limit(50),
      d.select().from(judgeReviewDecisions).orderBy(desc(judgeReviewDecisions.createdAt)).limit(50),
      d.select().from(toolAuditLog).orderBy(desc(toolAuditLog.createdAt)).limit(50),
      d.select().from(modelVersions).orderBy(desc(modelVersions.createdAt)).limit(50),
    ]);
    return { roles, reviews, tools, models };
  }),

  judge: router({
    summary: adminProcedure.query(async () => {
      const d = await db();
      const [evals, pending, appeals, runs] = await Promise.all([
        d.select({ total: sql<number>`count(*)` }).from(judgeEvaluations),
        d.select({ total: sql<number>`count(*)` }).from(judgeEvaluations).where(eq(judgeEvaluations.reviewStatus, "pending")),
        d.select({ total: sql<number>`count(*)` }).from(judgeAppeals).where(eq(judgeAppeals.status, "open")),
        d.select().from(sandboxExecutions).orderBy(desc(sandboxExecutions.createdAt)).limit(10),
      ]);
      return {
        evaluations: Number(evals[0]?.total ?? 0),
        pendingReview: Number(pending[0]?.total ?? 0),
        openAppeals: Number(appeals[0]?.total ?? 0),
        judge0: judge0Status(),
        recentRuns: runs.map((row) => ({
          id: row.id,
          submissionId: row.submissionId,
          language: row.language,
          status: row.status,
          durationMs: row.durationMs,
          createdAt: row.createdAt,
        })),
      };
    }),
    appeals: adminProcedure.query(async () => {
      const d = await db();
      return d.select().from(judgeAppeals).orderBy(desc(judgeAppeals.createdAt)).limit(100);
    }),
    resolveAppeal: adminProcedure
      .input(z.object({ id: z.number().int().positive(), status: z.enum(["reviewing", "resolved", "dismissed"]) }))
      .mutation(async ({ input }) => {
        const d = await db();
        const [row] = await d
          .update(judgeAppeals)
          .set({ status: input.status, resolvedAt: input.status === "reviewing" ? null : new Date() })
          .where(eq(judgeAppeals.id, input.id))
          .returning({ id: judgeAppeals.id });
        if (!row) throw new TRPCError({ code: "NOT_FOUND" });
        return { ok: true };
      }),
  }),

  miko: adminProcedure.query(async () => {
    const d = await db();
    const since = new Date(Date.now() - 7 * DAY_MS);
    const [conversations, messages, activeUsers, feedback] = await Promise.all([
      d.select({ total: sql<number>`count(*)` }).from(mikoConversations),
      d.select({ total: sql<number>`count(*)` }).from(mikoMessages).where(gte(mikoMessages.createdAt, since)),
      d.select({ total: sql<number>`count(distinct "userId")` }).from(mikoConversations),
      d.select({ total: sql<number>`count(*)` }).from(aiFeedback).where(and(eq(aiFeedback.rating, "unhelpful"), gte(aiFeedback.createdAt, since))),
    ]);
    return {
      conversations: Number(conversations[0]?.total ?? 0),
      messages7d: Number(messages[0]?.total ?? 0),
      users: Number(activeUsers[0]?.total ?? 0),
      unhelpful7d: Number(feedback[0]?.total ?? 0),
      model: MODEL_REGISTRY.find((m) => m.role === "companion") ?? null,
      providerConfigured: isNvidiaConfigured(),
    };
  }),

  /** Placeholder-only documentation entry. Fine-tuning has no pipeline. */
  fineTuning: adminProcedure.query(() => ({
    implemented: false,
    note: "Fine-tuning is a separate controlled process. No automatic pipeline exists.",
  })),
});

async function providerStatus() {
  const now = new Date().toISOString();
  return [
    {
      provider: "nvidia" as const,
      label: "NVIDIA NIM",
      configured: isNvidiaConfigured(),
      // No live connectivity probe runs here.
      connectivityTested: false,
      health: isNvidiaConfigured() ? ("configured" as const) : ("not_configured" as const),
      checkedAt: now,
    },
    {
      provider: "groq" as const,
      label: "Groq",
      configured: isGroqConfigured(),
      connectivityTested: false,
      health: isGroqConfigured() ? ("configured" as const) : ("not_configured" as const),
      checkedAt: now,
    },
  ];
}

function judge0Status() {
  const url = process.env.JUDGE0_URL ?? "https://ce.judge0.com";
  return {
    label: "Judge0 CE",
    configured: true,
    urlHost: (() => {
      try {
        return new URL(url).host;
      } catch {
        return "invalid";
      }
    })(),
    // No timed probe runs from this procedure.
    connectivityTested: false,
    health: "external" as const,
    timeoutMs: 20_000,
  };
}
