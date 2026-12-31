import { router, protectedProcedure, adminProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { withServiceAccess } from "./_core/userScope";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq, desc, and, inArray } from "drizzle-orm";
import {
  judgeEvaluations,
  judgeRubricVersions,
  judgeAppeals,
  judgeReviewDecisions,
  practiceSubmissions,
} from "../drizzle/schema";
import { buildAuditRecord } from "./judge/judgeAudit";
import { checkEvaluationIntegrity } from "./judge/dataIntegrity";

export const judgeRouter = router({
  listEvaluations: protectedProcedure
    .input(z.object({ submissionId: z.number().int().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const isAdmin = ctx.user.role === "admin";
      if (input?.submissionId) {
        // Non-admins may only view evaluations for their own submissions.
        if (!isAdmin) {
          const [sub] = await withServiceAccess(async () => await db.select().from(practiceSubmissions).where(eq(practiceSubmissions.id, input.submissionId!)).limit(1));
          if (!sub || sub.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN" });
        }
        return db.select().from(judgeEvaluations).where(eq(judgeEvaluations.submissionId, input.submissionId));
      }
      if (!isAdmin) throw new TRPCError({ code: "FORBIDDEN", message: "Admin access required." });
      return db.select().from(judgeEvaluations).orderBy(desc(judgeEvaluations.createdAt)).limit(50);
    }),

  getEvaluation: protectedProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [row] = await db.select().from(judgeEvaluations).where(eq(judgeEvaluations.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      const isAdmin = ctx.user.role === "admin";
      if (!isAdmin) {
        const [sub] = await withServiceAccess(async () => await db.select().from(practiceSubmissions).where(eq(practiceSubmissions.id, row.submissionId)).limit(1));
        if (!sub || sub.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN" });
      }
      return row;
    }),

  /**
   * The evaluation report for one of the caller's own submissions, with the
   * appeal already sent for it, if any.
   */
  forSubmission: protectedProcedure
    .input(z.object({ submissionId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [sub] = await withServiceAccess(async () => await db.select().from(practiceSubmissions).where(eq(practiceSubmissions.id, input.submissionId!)).limit(1));
      if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Submission not found." });
      if (sub.userId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });

      const [evaluation] = await db
        .select()
        .from(judgeEvaluations)
        .where(eq(judgeEvaluations.submissionId, input.submissionId))
        .orderBy(desc(judgeEvaluations.createdAt))
        .limit(1);

      const [appeal] = evaluation
        ? await db
            .select()
            .from(judgeAppeals)
            .where(eq(judgeAppeals.evaluationId, evaluation.id))
            .orderBy(desc(judgeAppeals.createdAt))
            .limit(1)
        : [];

      return {
        submission: {
          id: sub.id,
          problemId: sub.problemId,
          problemTitle: sub.problemTitle,
          language: sub.language,
          status: sub.status,
          feedback: sub.feedback,
          score: sub.score,
          passed: sub.passed,
          total: sub.total,
          createdAt: sub.createdAt,
        },
        evaluation: evaluation ?? null,
        appeal: appeal ?? null,
      };
    }),

  appeal: protectedProcedure
    .input(z.object({ evaluationId: z.number().int(), reason: z.string().min(1).max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [evalRow] = await db.select().from(judgeEvaluations).where(eq(judgeEvaluations.id, input.evaluationId)).limit(1);
      if (!evalRow) throw new TRPCError({ code: "NOT_FOUND", message: "Evaluation not found." });
      const [sub] = await withServiceAccess(async () => await db.select().from(practiceSubmissions).where(eq(practiceSubmissions.id, evalRow.submissionId)).limit(1));
      if (!sub || sub.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN" });

      // One open appeal per evaluation and user. Resolved appeals may be reopened
      // only through a new appeal after the first one is closed.
      const [open] = await db
        .select({ id: judgeAppeals.id })
        .from(judgeAppeals)
        .where(
          and(
            eq(judgeAppeals.evaluationId, input.evaluationId),
            eq(judgeAppeals.userId, ctx.user.id),
            inArray(judgeAppeals.status, ["open", "reviewing"]),
          ),
        )
        .limit(1);
      if (open) throw new TRPCError({ code: "CONFLICT", message: "You already have an open appeal for this result." });

      const [inserted] = await db.insert(judgeAppeals).values({
        evaluationId: input.evaluationId,
        userId: ctx.user.id,
        reason: input.reason,
      }).returning();
      return inserted;
    }),

  review: adminProcedure
    .input(z.object({
      evaluationId: z.number().int(),
      decision: z.enum(["uphold", "override", "refer"]),
      score: z.number().int().optional(),
      notes: z.string().max(4000).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [inserted] = await db.insert(judgeReviewDecisions).values({
        evaluationId: input.evaluationId,
        reviewerId: ctx.user.id,
        decision: input.decision,
        score: input.score ?? null,
        notes: input.notes ?? null,
      }).returning();
      await db.update(judgeEvaluations).set({ reviewStatus: "reviewed" }).where(eq(judgeEvaluations.id, input.evaluationId));
      return inserted;
    }),

  integrity: adminProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [row] = await db.select().from(judgeEvaluations).where(eq(judgeEvaluations.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return checkEvaluationIntegrity({
        submissionId: row.submissionId,
        questionId: row.questionId,
        totalScore: row.totalScore,
        maxScore: row.maxScore,
        criterionScores: row.criterionScores,
        route: row.route,
      });
    }),
});
