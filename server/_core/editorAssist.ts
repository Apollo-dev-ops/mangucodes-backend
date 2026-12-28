import type { Request, Response } from "express";
import { z } from "zod";
import { sanitizeCode, containsInjection } from "./aiGuard";
import { checkRateLimit, checkTokenBudget, recordTokenUsage } from "./aiGuard";
import { setRetryAfterHeader } from "./retryAfter";
import { sdk } from "./sdk";
import { AiFailure } from "./aiClient";
import { generateCodeHelp } from "../codeHelp";
import type { CodeHelpMode } from "../codeHelp";

export const editorAssistSchema = z.object({
  language: z.string().min(1).max(24),
  code: z.string().min(1).max(20000),
  mode: z.enum(["explain", "debug", "optimise", "refactor", "hint", "solution"]),
});

const MODE_MAP: Record<string, CodeHelpMode> = {
  explain: "explain",
  debug: "debug",
  optimise: "optimise",
  refactor: "guided",
  hint: "hint",
  solution: "solution",
};

export async function handleEditorAssistStream(req: Request, res: Response): Promise<void> {
  let user: Awaited<ReturnType<typeof sdk.authenticateRequest>> | null = null;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    if (!res.headersSent) res.status(401).json({ error: "Sign in to use the AI assistant." });
    return;
  }

  const parsed = editorAssistSchema.safeParse(req.body);
  if (!parsed.success) {
    if (!res.headersSent) res.status(400).json({ error: "The assist request is not valid." });
    return;
  }
  const input = parsed.data;

  const rate = await checkRateLimit(user.id);
  if (!rate.ok) {
    setRetryAfterHeader(res, rate.retryAfterMs ?? 0);
    if (!res.headersSent) res.status(429).json({ error: `Rate limit exceeded. Try again in ${Math.ceil((rate.retryAfterMs ?? 0) / 1000)}s.` });
    return;
  }
  if (!checkTokenBudget(user.id).ok) {
    if (!res.headersSent) res.status(429).json({ error: "You reached the daily AI limit. Try again tomorrow." });
    return;
  }

  const code = sanitizeCode(input.code);
  if (code.length < 3) {
    if (!res.headersSent) res.status(400).json({ error: "Write a little code first." });
    return;
  }
  if (containsInjection(code)) {
    if (!res.headersSent) res.status(400).json({ error: "That request contains text the safety filter blocks." });
    return;
  }

  const mode = MODE_MAP[input.mode] ?? "explain";

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.on("close", onClose);

  send("start", { mode: input.mode });

  try {
    const outcome = await generateCodeHelp({
      mode,
      language: input.language,
      code,
      problem: null,
      evidence: null,
      signal: controller.signal,
      onDelta: (_delta, cumulative) => {
        if (!controller.signal.aborted) send("delta", { content: cumulative });
      },
    });
    recordTokenUsage(user.id, outcome.usage.totalTokens);
    if (!controller.signal.aborted) {
      send("done", { content: outcome.content, fallback: outcome.fallbackUsed });
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error instanceof AiFailure) {
      send("error", { message: error.message });
    } else {
      send("error", { message: "The AI assistant could not finish. Please try again." });
    }
  } finally {
    req.off("close", onClose);
    if (!res.writableEnded) res.end();
  }
}