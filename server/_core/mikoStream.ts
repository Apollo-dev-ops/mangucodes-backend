/**
 * Streaming Miko chat.
 *
 * This is a plain Express route, like `/api/coach/assist`, because tRPC cannot
 * write a response chunk by chunk. It reuses the same services as the buffered
 * `miko.chat` procedure: the session from `sdk.authenticateRequest`, the global
 * and per-user governors, the conversation store, the safety gateway inside
 * `runAssistant`, and the approved knowledge retrieval in `buildMikoContext`.
 *
 * Events:
 *  - `start`: conversation id, title, mode, model. Sent before any slow work.
 *  - `user`: the stored user message, so the client can place it at once.
 *  - `activity`: one real processing step, with id, status and duration.
 *  - `delta`: the answer text so far. Private reasoning is never sent.
 *  - `done`: the stored assistant message, usage, model, activity, error.
 *  - `error`: a safe message. The http status was already 200 by then.
 *
 * If the user closes the stream, the provider call stops and the partial answer
 * is stored with an error note, so the conversation never keeps a half turn.
 */

import type { Request, Response } from "express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { sdk } from "./sdk";
import { withUserDb } from "./userScope";
import { getDb } from "../db";
import { checkRateLimit, checkTokenBudget } from "./aiGuard";
import { setRetryAfterHeader } from "./retryAfter";
import { checkGlobalLimits, acquireGlobalSlot, releaseGlobalSlot } from "../ai/governor/globalGovernor";
import { checkUserLimits } from "../ai/governor/userGovernor";
import { recordUsage } from "../ai/usage/usageTracker";
import { attachments } from "../../drizzle/schema";
import {
  appendMessage,
  createConversation,
  deleteMessagesAfter,
  findAssistantByIdempotencyKey,
  getConversation,
  renameConversation,
  titleFromMessage,
  updateUserMessage,
} from "../miko/conversations";
import { runMikoChat } from "../miko/mikoChat";
import { resolveMikoModel } from "../miko/models";
import { routeModelWithFallback } from "../ai/providerManager";

export const mikoStreamSchema = z.object({
  conversationId: z.number().int().positive().optional(),
  mode: z.enum(["chat", "regenerate", "edit"]).default("chat"),
  message: z.string().max(4000).optional(),
  editMessageId: z.number().int().positive().optional(),
  attachmentIds: z.array(z.number().int().positive()).max(5).optional(),
  currentRoute: z.string().max(200).optional(),
  model: z.string().max(120).optional(),
  idempotencyKey: z.string().max(128).optional(),
});

export type MikoStreamInput = z.infer<typeof mikoStreamSchema>;

type SendEvent = (event: string, data: unknown) => void;

/**
 * Drizzle reports only its own wrapper message. The driver cause carries the
 * real reason (a missing table, a closed connection), so read it out for the
 * log. Nothing here is sent to the client.
 */
function describeCause(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const message = current instanceof Error ? current.message : String(current);
    const code = (current as { code?: unknown }).code;
    parts.push(typeof code === "string" ? `${code}: ${message}` : message);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(" <- ");
}

/** The Miko tables were never created in this database. */
function missingChatStore(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if ((current as { code?: string }).code === "42P01") return true;
    if (current instanceof Error && /relation .* does not exist/i.test(current.message)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function sendError(res: Response, status: number, message: string, retryAfterMs?: number) {
  if (res.headersSent) return;
  if (status === 429 && typeof retryAfterMs === "number") setRetryAfterHeader(res, retryAfterMs);
  res.status(status).json({ error: message });
}

/**
 * The upload may happen before a new chat exists: the composer has no
 * conversation id yet, so the row is stored with no target. Take only those
 * owned rows into this conversation, by id. Another chat's file keeps its
 * target and is refused below.
 */
async function adoptOrphanAttachments(userId: number, conversationId: number, ids: number[]) {
  if (ids.length === 0) return;
  const db = await getDb();
  if (!db) return;
  await db
    .update(attachments)
    .set({ targetId: conversationId })
    .where(
      and(
        inArray(attachments.id, ids),
        eq(attachments.ownerId, userId),
        eq(attachments.targetType, "miko"),
        isNull(attachments.targetId),
      ),
    );
}

async function attachmentRows(userId: number, conversationId: number, ids: number[]) {
  if (ids.length === 0) return [];
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(attachments)
    .where(
      and(
        inArray(attachments.id, ids),
        eq(attachments.ownerId, userId),
        eq(attachments.targetType, "miko"),
        eq(attachments.targetId, conversationId),
      ),
    );
}

export async function handleMikoChatStream(req: Request, res: Response): Promise<void> {
  let user: Awaited<ReturnType<typeof sdk.authenticateRequest>>;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    sendError(res, 401, "Sign in to talk to Miko.");
    return;
  }

  const parsed = mikoStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, "The chat request is not valid.");
    return;
  }
  const input = parsed.data;

  // The owner policies on the Miko tables read `app.user_id`, and this plain
  // Express route has no tRPC middleware to set it. Every query below must run
  // inside the user transaction, as a tRPC procedure does, or the database
  // refuses the first insert and the answer is never stored.
  await withUserDb(user.id, () => streamAnswer(req, res, user, input));
}

async function streamAnswer(
  req: Request,
  res: Response,
  user: Awaited<ReturnType<typeof sdk.authenticateRequest>>,
  input: MikoStreamInput,
): Promise<void> {
  const rate = await checkRateLimit(user.id);
  if (!rate.ok) {
    sendError(res, 429, `You are sending messages too quickly. Try again in ${Math.ceil((rate.retryAfterMs ?? 0) / 1000)}s.`, rate.retryAfterMs ?? 0);
    return;
  }
  if (!checkTokenBudget(user.id).ok) {
    sendError(res, 429, "You reached the daily AI limit. Try again tomorrow.");
    return;
  }
  const globalCheck = await checkGlobalLimits();
  if (!globalCheck.ok) {
    sendError(res, 429, globalCheck.reason ?? "The AI service is busy. Try again shortly.");
    return;
  }
  const userCheck = await checkUserLimits(user.id, 1);
  if (!userCheck.ok) {
    sendError(res, 429, userCheck.reason ?? "You reached your request limit. Try again shortly.");
    return;
  }

  let model = resolveMikoModel(input.model);
  // Provider/model fallback: if the requested model is missing or unavailable,
  // try another registered companion model before failing the request.
  if (!model || !model.available) {
    const fallback = routeModelWithFallback("companion", input.model);
    if (fallback) model = resolveMikoModel(fallback.id);
  }
  if (!model) {
    sendError(res, 400, "That model is not available.");
    return;
  }
  if (!model.available) {
    sendError(res, 503, "The AI provider is not configured. Ask an administrator to set it up.");
    return;
  }

  const db = await getDb();
  if (!db) {
    sendError(res, 500, "Database is not available.");
    return;
  }

  let conversationId = input.conversationId;
  let conversationTitle = "New chat";
  let isFirstMessage = false;
  if (conversationId) {
    const owned = await getConversation(user.id, conversationId, { limit: 200 });
    if (!owned) {
      sendError(res, 404, "Conversation not found.");
      return;
    }
    conversationTitle = owned.conversation.title;
    isFirstMessage = owned.messages.length === 0;
  } else {
    if (input.mode !== "chat" || !input.message?.trim()) {
      sendError(res, 400, "A new chat needs a message.");
      return;
    }
    const created = await createConversation(user.id, titleFromMessage(input.message));
    conversationId = created.id;
    conversationTitle = titleFromMessage(input.message);
    isFirstMessage = true;
  }

  const conversationKey = conversationId;
  if (!conversationKey) {
    sendError(res, 400, "The chat could not be opened.");
    return;
  }

  const attachmentIds = input.attachmentIds ?? [];
  await adoptOrphanAttachments(user.id, conversationKey, attachmentIds);
  const files = await attachmentRows(user.id, conversationKey, attachmentIds);
  if (files.length !== new Set(attachmentIds).size) {
    sendError(res, 403, "One of those files is not attached to this chat. Remove it and add it again.");
    return;
  }
  if (files.some((file) => file.status === "blocked")) {
    sendError(res, 403, "One of those files was blocked. Remove it and add another.");
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  let clientClosed = false;
  const send: SendEvent = (event, data) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // The response container can open before the history and the model run.
  send("start", {
    conversationId,
    title: conversationTitle,
    userMessageId: null,
    mode: input.mode,
    model: model.id,
    activity: [],
  });

  const turnStartedAt = Date.now();

  const controller = new AbortController();
  const onClose = () => {
    // A normal end also emits close; only a connection that went away before
    // the response finished is a Stop or a closed tab.
    if (res.writableEnded) return;
    clientClosed = true;
    controller.abort();
  };
  req.on("close", onClose);
  res.on("close", onClose);

  let latest = "";
  await acquireGlobalSlot();
  try {
    let userMessage: string;
    let history: { role: "user" | "assistant"; content: string }[] = [];
    let userMessageId: number | null = null;

    if (input.mode === "chat") {
      const text = input.message?.trim() ?? "";
      if (!text) {
        send("error", { message: "Type a message first." });
        return;
      }
      const owned = await getConversation(user.id, conversationKey, { limit: 200 });
      history = (owned?.messages ?? []).map((row) => ({ role: row.role, content: row.content })).slice(-20);
      const stored = await appendMessage({ conversationId: conversationKey, role: "user", content: text });
      userMessageId = stored.id;
      userMessage = text;
      send("user", { message: stored, userMessageId });
    } else if (input.mode === "edit") {
      const text = input.message?.trim() ?? "";
      if (!text || !input.editMessageId) {
        send("error", { message: "Choose a message and type the new text." });
        return;
      }
      const owned = await getConversation(user.id, conversationKey, { limit: 200 });
      const index = owned?.messages.findIndex((row) => row.id === input.editMessageId) ?? -1;
      if (!owned || index < 0) {
        send("error", { message: "That message is not in this chat." });
        return;
      }
      if (!(await updateUserMessage(user.id, conversationKey, input.editMessageId, text))) {
        send("error", { message: "Only your own message can be edited." });
        return;
      }
      await deleteMessagesAfter(conversationKey, input.editMessageId);
      history = owned.messages.slice(0, index).map((row) => ({ role: row.role, content: row.content })).slice(-20);
      userMessageId = input.editMessageId;
      userMessage = text;
    } else {
      const owned = await getConversation(user.id, conversationKey, { limit: 200 });
      const messages = owned?.messages ?? [];
      let lastUserIndex = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "user") {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex < 0) {
        send("error", { message: "There is no message to answer again." });
        return;
      }
      history = messages.slice(0, lastUserIndex).map((row) => ({ role: row.role, content: row.content })).slice(-20);
      userMessage = messages[lastUserIndex].content;
      userMessageId = messages[lastUserIndex].id;
    }

    // Regenerate replaces the previous answer: drop any assistant messages that
    // followed the reused user message, so the new one does not sit beside it.
    if (input.mode === "regenerate" && userMessageId) {
      await deleteMessagesAfter(conversationKey, userMessageId);
    }

    // Idempotency: a dropped stream that is retried with the same key returns
    // the already stored answer instead of running the model again.
    if (input.idempotencyKey) {
      const existing = await findAssistantByIdempotencyKey(conversationKey, input.idempotencyKey);
      if (existing) {
        send("done", {
          conversationId: conversationKey,
          title: conversationTitle,
          userMessageId,
          message: existing,
          model: existing.model || model.id,
          usage: existing.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          activity: existing.activity || [],
          activityEvents: [],
          timings: { contextMs: 0, firstTokenMs: null, providerMs: 0, persistMs: 0, totalMs: 0 },
          error: existing.error,
        });
        return;
      }
    }

    const result = await runMikoChat({
      userId: user.id,
      userRole: user.role ?? "user",
      userMessage,
      conversationHistory: history,
      currentRoute: input.currentRoute,
      attachments: files.map((file) => ({ fileName: file.fileName, contentType: file.contentType, storageKey: file.storageKey })),
      model: model.id,
      maxTokens: Math.min(model.maxTokens, 4096),
      signal: controller.signal,
      onActivity: (event) => send("activity", event),
      onDelta: (_delta, cumulative) => {
        latest = cumulative;
        send("delta", { content: cumulative });
      },
    });

    const stopped = controller.signal.aborted;
    const content = stopped ? latest.trim() || "Answer stopped." : result.content;
    const error = stopped ? "You stopped this answer." : result.error ?? null;
    const navigatedTo = stopped ? null : (result.navigatedTo ?? null);

    const saveStartedAt = Date.now();
    send("activity", {
      id: "save-answer",
      description: "Saving the answer",
      status: "running",
      category: "store",
      at: saveStartedAt,
    });
    const persistStartedAt = Date.now();
    const stored = await appendMessage({
      conversationId: conversationKey,
      role: "assistant",
      content,
      model: result.model || model.id,
      activity: result.activity,
      usage: result.usage,
      error,
      idempotencyKey: input.idempotencyKey ?? null,
    });
    const savedEvent = {
      id: "save-answer",
      description: "Saving the answer",
      status: "completed" as const,
      category: "store",
      at: saveStartedAt,
      durationMs: Date.now() - saveStartedAt,
    };
    send("activity", savedEvent);
    const activityEvents = [...result.activityEvents, savedEvent];
    const activityLines = [...result.activity, "Saving the answer"];

    if (!error && result.usage.totalTokens > 0) {
      await recordUsage(user.id, result.usage.totalTokens, 1);
    }

    if (isFirstMessage && input.mode === "chat") {
      const title = titleFromMessage(userMessage);
      if (title !== "New chat") {
        await renameConversation(user.id, conversationKey, title);
        conversationTitle = title;
      }
    }

    const timings = {
      ...result.timings,
      persistMs: Date.now() - persistStartedAt,
      totalMs: Date.now() - turnStartedAt,
    };
    console.info("[miko] stream done", {
      conversationId,
      stopped,
      contextMs: timings.contextMs,
      firstTokenMs: timings.firstTokenMs,
      providerMs: timings.providerMs,
      persistMs: timings.persistMs,
      totalMs: timings.totalMs,
    });

    send("done", {
      conversationId,
      title: conversationTitle,
      userMessageId,
      message: stored,
      model: result.model,
      usage: result.usage,
      activity: activityLines,
      activityEvents,
      timings,
      error,
      navigatedTo,
    });
  } catch (caught) {
    console.error("[miko] stream failed", describeCause(caught));
    const message = missingChatStore(caught)
      ? "The chat store is not ready yet. Ask an administrator to apply migrations 0031 and 0032."
      : "Miko could not finish an answer this time. Please try again.";
    send("error", { message });
  } finally {
    req.off("close", onClose);
    res.off("close", onClose);
    await releaseGlobalSlot();
    if (!res.writableEnded) res.end();
  }
}
