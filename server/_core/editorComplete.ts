import type { Request, Response } from "express";
import { z } from "zod";
import { getDb } from "../db";
import { sanitizeCode, containsInjection, checkRateLimit, checkTokenBudget, recordTokenUsage } from "./aiGuard";
import { setRetryAfterHeader } from "./retryAfter";
import { sdk } from "./sdk";
import { AiFailure, runAssistant } from "./aiClient";
import type { Message } from "./messageTypes";

export const editorCompleteSchema = z.object({
  language: z.string().min(1).max(24),
  code: z.string().min(1).max(20000),
  cursor: z.number().int().min(0).max(20000).optional(),
  context: z.enum(["practice", "snippet", "commons", "live", "free"]).optional(),
});

export async function handleEditorComplete(req: Request, res: Response): Promise<void> {
  let user: Awaited<ReturnType<typeof sdk.authenticateRequest>> | null = null;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    res.status(401).json({ error: "Sign in to use inline completion." });
    return;
  }

  const parsed = editorCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "The completion request is not valid." });
    return;
  }
  const input = parsed.data;

  // Practice never gets inline AI in the editor.
  if (input.context === "practice") {
    res.status(403).json({ error: "Inline completion is not available in practice." });
    return;
  }

  const code = sanitizeCode(input.code);
  if (code.length < 3) {
    res.status(400).json({ error: "Write a little code first." });
    return;
  }
  if (containsInjection(code)) {
    res.status(400).json({ error: "That request contains text the safety filter blocks." });
    return;
  }

  const rate = await checkRateLimit(user.id);
  if (!rate.ok) {
    setRetryAfterHeader(res, rate.retryAfterMs ?? 0);
    res.status(429).json({ error: `Rate limit exceeded. Try again in ${Math.ceil((rate.retryAfterMs ?? 0) / 1000)}s.` });
    return;
  }
  if (!checkTokenBudget(user.id).ok) {
    res.status(429).json({ error: "You reached the daily AI limit. Try again tomorrow." });
    return;
  }

  const cursor = Math.min(input.cursor ?? code.length, code.length);
  const prefix = code.slice(0, cursor);
  const suffix = code.slice(cursor);

  const messages: Message[] = [
    {
      role: "system",
      content:
        "You are a code completion engine. Return ONLY the short text that should be inserted at the cursor to continue the code. " +
        "No explanations, no markdown fences, no full solution. At most 4 lines. Match the existing style and indentation.",
    },
    {
      role: "user",
      content: `<language>${input.language}</language>\n<prefix>\n${prefix}\n</prefix>\n<suffix>\n${suffix}\n</suffix>\nReturn the completion only.`,
    },
  ];

  try {
    const outcome = await runAssistant({
      label: "editor:complete",
      messages,
      maxTokens: 256,
      enableThinking: false,
      temperature: 0.2,
    });
    recordTokenUsage(user.id, outcome.usage.totalTokens);
    const cleaned = (outcome.content ?? "")
      .replace(/^```[a-zA-Z0-9_-]*\s*\n?/, "")
      .replace(/\n?```\s*$/, "")
      .trim();
    res.status(200).json({ completion: cleaned });
  } catch (error) {
    if (error instanceof AiFailure) {
      const status = error.code === "not_configured" ? 503 : error.code === "blocked" ? 400 : 502;
      res.status(status).json({ error: error.message });
      return;
    }
    res.status(502).json({ error: "The completion service is unavailable right now." });
  }
}