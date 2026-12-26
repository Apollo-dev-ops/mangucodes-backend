import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import { judgeAppeals, judgeEvaluations, practiceSubmissions } from "../drizzle/schema";
import { executeTool } from "../server/miko/tools";
import { toolAuditLog } from "../drizzle/schema";

const OWNER = 601;
const OTHER = 602;

function makeCtx(role: "user" | "admin" | null, id = OWNER): TrpcContext {
  const user = role
    ? ({
        id,
        openId: `open-${id}`,
        email: `u${id}@example.com`,
        name: "Test user",
        loginMethod: "email/password",
        role,
        isBot: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      } as TrpcContext["user"])
    : null;
  return {
    user,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

let submissionId = 0;
let evaluationId = 0;

async function clearFixtures() {
  const db = await getDb();
  if (!db) return;
  const subs = await db
    .select({ id: practiceSubmissions.id })
    .from(practiceSubmissions)
    .where(sql`${practiceSubmissions.userId} in (${OWNER}, ${OTHER})`);
  for (const sub of subs) {
    const evals = await db.select({ id: judgeEvaluations.id }).from(judgeEvaluations).where(eq(judgeEvaluations.submissionId, sub.id));
    for (const evaluation of evals) {
      await db.delete(judgeAppeals).where(eq(judgeAppeals.evaluationId, evaluation.id));
    }
    await db.delete(judgeEvaluations).where(eq(judgeEvaluations.submissionId, sub.id));
  }
  await db.delete(practiceSubmissions).where(sql`${practiceSubmissions.userId} in (${OWNER}, ${OTHER})`);
}

beforeAll(async () => {
  const db = await getDb();
  if (!db) return;
  await clearFixtures();
  const [submission] = await db
    .insert(practiceSubmissions)
    .values({
      userId: OWNER,
      problemId: 9001,
      problemTitle: "Two sum",
      language: "python",
      code: "print(1)",
      status: "needs_revision",
      feedback: "1/2 hidden tests passed.",
      score: 50,
      passed: 1,
      total: 2,
    })
    .returning({ id: practiceSubmissions.id });
  submissionId = submission.id;

  const [evaluation] = await db
    .insert(judgeEvaluations)
    .values({
      submissionId,
      questionId: 9001,
      evaluationVersion: "test-1",
      modelIdentifier: "judge0",
      questionType: "coding",
      route: "deterministic",
      deterministicResults: [{ index: 1, ok: true, expected: "2", got: "2" }],
      totalScore: 50,
      maxScore: 100,
      reviewStatus: "none",
    })
    .returning({ id: judgeEvaluations.id });
  evaluationId = evaluation.id;
});

afterAll(async () => {
  await clearFixtures();
});

describe("judge evaluation report", () => {
  it("shows the report to the owner", async () => {
    const caller = appRouter.createCaller(makeCtx("user", OWNER));
    const report = await caller.judge.forSubmission({ submissionId });
    expect(report.submission.problemTitle).toBe("Two sum");
    expect(report.evaluation?.id).toBe(evaluationId);
    expect(report.appeal).toBeNull();
  });

  it("hides the report from another user", async () => {
    const caller = appRouter.createCaller(makeCtx("user", OTHER));
    await expect(caller.judge.forSubmission({ submissionId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets an administrator read any report", async () => {
    const caller = appRouter.createCaller(makeCtx("admin", OTHER));
    const report = await caller.judge.forSubmission({ submissionId });
    expect(report.evaluation?.id).toBe(evaluationId);
  });

  it("refuses an anonymous caller", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(caller.judge.forSubmission({ submissionId })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("judge appeals", () => {
  it("stores one appeal and refuses a second open appeal", async () => {
    const db = await getDb();
    if (!db) return;
    const caller = appRouter.createCaller(makeCtx("user", OWNER));
    const first = await caller.judge.appeal({ evaluationId, reason: "Case 2 expected 3, not 4." });
    expect(first.status).toBe("open");

    await expect(
      caller.judge.appeal({ evaluationId, reason: "Again, please look." }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const stored = await db.select().from(judgeAppeals).where(eq(judgeAppeals.evaluationId, evaluationId));
    expect(stored.length).toBe(1);

    const report = await caller.judge.forSubmission({ submissionId });
    expect(report.appeal?.id).toBe(first.id);
  });

  it("refuses an appeal from a user who does not own the submission", async () => {
    const caller = appRouter.createCaller(makeCtx("user", OTHER));
    await expect(
      caller.judge.appeal({ evaluationId, reason: "Not mine." }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows a new appeal after the first one is resolved", async () => {
    const db = await getDb();
    if (!db) return;
    await db.update(judgeAppeals).set({ status: "resolved", resolvedAt: new Date() }).where(eq(judgeAppeals.evaluationId, evaluationId));
    const caller = appRouter.createCaller(makeCtx("user", OWNER));
    const second = await caller.judge.appeal({ evaluationId, reason: "A second look, with the case number." });
    expect(second.status).toBe("open");
  });
});

describe("tool audit writer", () => {
  it("writes a denied row for a tool that is not allowlisted", async () => {
    const db = await getDb();
    if (!db) return;
    const toolId = `not_a_tool_${Date.now()}`;
    const result = await executeTool(toolId, { userId: OWNER, userRole: "user" }, {});
    expect(result.ok).toBe(false);
    const rows = await db.select().from(toolAuditLog).where(eq(toolAuditLog.toolId, toolId));
    expect(rows.length).toBe(1);
    expect(rows[0].result).toBe("denied");
    expect(rows[0].actorId).toBe(OWNER);
  });

  it("writes an ok row when a real tool runs", async () => {
    const db = await getDb();
    if (!db) return;
    const before = await db.select({ count: sql<number>`count(*)` }).from(toolAuditLog);
    const result = await executeTool("tool_count_probe", { userId: OWNER, userRole: "user" }, {});
    expect(result.ok).toBe(false);

    const allowed = await executeTool("routes_by_tab", { userId: OWNER, userRole: "user" }, { tab: "practice" });
    expect(allowed.ok).toBe(true);
    const after = await db.select({ count: sql<number>`count(*)` }).from(toolAuditLog);
    expect(Number(after[0].count)).toBe(Number(before[0].count) + 2);
  });
});
