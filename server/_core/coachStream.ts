import type { Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { problems, practiceSubmissions } from "../../drizzle/schema";
import { getDb } from "../db";
// service: the coach reads one attempt by id, before it knows whose it is.
import { withServiceAccess } from "./userScope";
import { judgeCode, SUPPORTED_LANGUAGES } from "../judge";
import { CODE_HELP_MODES, generateCodeHelp, publicJudgeEvidence, type JudgeEvidence } from "../codeHelp";
import { AiFailure } from "./aiClient";
import { checkRateLimit, checkTokenBudget, recordTokenUsage } from "./aiGuard";
import { setRetryAfterHeader } from "./retryAfter";
import { sdk } from "./sdk";

export const coachAssistSchema = z.object({
  problemId: z.number().int(),
  language: z.string().min(1).max(24),
  code: z.string().min(1).max(20000),
  mode: z.enum(CODE_HELP_MODES),
  submissionId: z.number().int().optional(),
});

export type CoachAssistInput = z.infer<typeof coachAssistSchema>;

const assistJudgeCooldowns = new Map<string, number>();

type SendEvent = (event: string, data: unknown) => void;

/** M1: a 429 also sets `Retry-After`, like the auth routes and tRPC errors. */
function sendError(res: Response, status: number, message: string, retryAfterMs?: number) {
  if (res.headersSent) return;
  if (status === 429 && typeof retryAfterMs === "number") setRetryAfterHeader(res, retryAfterMs);
  res.status(status).json({ error: message });
}

/**
 * Streams a coach answer as server-sent events.
 *
 * Events: "start" (judge facts), "delta" (answer text so far), "done"
 * (final answer, fallback flag, judge facts), "error" (safe message).
 * Private model thinking is never written here. If every model attempt
 * fails, the final event carries the fallback text, so the app never
 * shows an empty bubble.
 */
export async function handleCoachAssistStream(req: Request, res: Response): Promise<void> {
  let user: Awaited<ReturnType<typeof sdk.authenticateRequest>> | null = null;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    sendError(res, 401, "Sign in to use the AI coach.");
    return;
  }

  const parsed = coachAssistSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, "The coach request is not valid.");
    return;
  }
  const input = parsed.data;

  const rate = await checkRateLimit(user.id);
  if (!rate.ok) {
    sendError(res, 429, `Rate limit exceeded. Try again in ${Math.ceil((rate.retryAfterMs ?? 0) / 1000)}s.`, rate.retryAfterMs ?? 0);
    return;
  }
  if (!checkTokenBudget(user.id).ok) {
    sendError(res, 429, "You reached the daily AI limit. Try again tomorrow.");
    return;
  }
  if (!SUPPORTED_LANGUAGES.includes(input.language)) {
    sendError(res, 400, "That language is not supported.");
    return;
  }

  const db = await getDb();
  if (!db) {
    sendError(res, 500, "Database is not available.");
    return;
  }

  const rows = await db.select().from(problems).where(eq(problems.id, input.problemId)).limit(1);
  const problem = rows[0];
  if (!problem) {
    sendError(res, 404, "Problem not found.");
    return;
  }
  if (problem.platform !== "mangucodes") {
    sendError(res, 400, "The coach only reviews problems you can solve here.");
    return;
  }

  let evidence: JudgeEvidence | null = null;
  if (input.submissionId) {
    const submissionId = input.submissionId;
    const [submission] = await withServiceAccess(() =>
      db
        .select({
          userId: practiceSubmissions.userId,
          problemId: practiceSubmissions.problemId,
          judgeResult: practiceSubmissions.judgeResult,
        })
        .from(practiceSubmissions)
        .where(eq(practiceSubmissions.id, submissionId))
        .limit(1),
    );
    if (submission && submission.userId === user.id && submission.problemId === problem.id) {
      evidence = (submission.judgeResult as JudgeEvidence | null) ?? null;
    }
  }

  const needsRun = !evidence && input.mode !== "hint" && input.mode !== "explain";
  if (needsRun) {
    const key = `${user.id}:${problem.id}`;
    const last = assistJudgeCooldowns.get(key) ?? 0;
    if (Date.now() - last < 15_000) {
      sendError(res, 429, "The coach just checked this code. Wait a few seconds.");
      return;
    }
    assistJudgeCooldowns.set(key, Date.now());
    evidence = publicJudgeEvidence(
      await judgeCode({ language: input.language, code: input.code, testCases: problem.testCases }),
    );
  }

  const evidenceSummary = evidence
    ? { verdict: evidence.verdict, passed: evidence.passed, total: evidence.total, summary: evidence.summary }
    : null;

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const send: SendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  send("start", { mode: input.mode, evidence: evidenceSummary });

  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.on("close", onClose);

  try {
    const outcome = await generateCodeHelp({
      mode: input.mode,
      language: input.language,
      code: input.code,
      problem: {
        title: problem.title,
        topic: problem.topic,
        difficulty: problem.difficulty,
        statement: problem.statement,
        inputSpec: problem.inputSpec,
        outputSpec: problem.outputSpec,
        constraints: problem.constraints,
        examples: problem.examples,
      },
      evidence,
      signal: controller.signal,
      onDelta: (_delta, cumulative) => {
        if (!controller.signal.aborted) send("delta", { content: cumulative });
      },
    });
    recordTokenUsage(user.id, outcome.usage.totalTokens);
    if (!controller.signal.aborted) {
      send("done", {
        content: outcome.content,
        mode: input.mode,
        fallback: outcome.fallbackUsed,
        truncated: outcome.truncated,
        evidence: evidenceSummary,
      });
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error instanceof AiFailure && error.code === "blocked") {
      send("error", { message: error.message });
    } else if (error instanceof AiFailure && error.code === "not_configured") {
      send("error", { message: error.message });
    } else {
      send("error", { message: "The AI coach could not finish an answer this time. Please try again." });
    }
  } finally {
    req.off("close", onClose);
    if (!res.writableEnded) res.end();
  }
}

/** Keep the shared cooldown map reachable for tests that import this module. */
export function resetCoachStreamCooldowns() {
  assistJudgeCooldowns.clear();
}

export { and };
