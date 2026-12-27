/**
 * Miko Chat Service
 *
 * Main entry point for a Miko chat turn. Builds context, runs the model,
 * streams deltas, tracks real activity, and returns a user-friendly result.
 *
 * Request routing: a short, direct question does not need the slow private
 * reasoning pass. A measured simple question took about 5.7 s to its first
 * token with reasoning on, and about 0.2 s with it off. Long, analytical or
 * file-based questions keep reasoning, so answer quality is not traded away.
 */

import { runAssistant, type AssistantOutcome } from "../_core/aiClient";
import { AiFailure } from "../_core/aiClient";
import { recordTokenUsage } from "../_core/aiGuard";
import { recordSecurityIncident } from "../ai/incidents";
import { MikoActivity, type MikoActivityEvent } from "./activity";
import { buildMikoContext, type MikoTurnInput } from "./mikoContext";
import { defaultMikoModel, resolveMikoModel } from "./models";
import { routeModelWithFallback } from "../ai/providerManager";

export type MikoChatInput = MikoTurnInput & {
  onDelta?: (delta: string, cumulative: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  /** A registered model id, already checked by the router. */
  model?: string;
};

export type MikoTimings = {
  contextMs: number;
  /** Milliseconds from the start of the turn to the first answer token. */
  firstTokenMs: number | null;
  providerMs: number;
  totalMs: number;
};

export type MikoChatResult = {
  content: string;
  model: string;
  fallback: boolean;
  truncated: boolean;
  activity: string[];
  activityEvents: MikoActivityEvent[];
  usage: AssistantOutcome["usage"];
  timings: MikoTimings;
  error?: string;
};

const FRIENDLY_ERRORS: Record<string, string> = {
  not_configured: "Miko is not configured yet. Ask an administrator to set up the AI provider.",
  rate_limited: "You are sending messages too quickly. Please wait a moment and try again.",
  blocked: "That request was blocked by the safety filter.",
  unavailable: "Miko could not reach the AI service right now. Please try again in a moment.",
  empty_response: "Miko could not produce an answer. Please try rephrasing.",
  truncated: "Miko's answer was cut short. You can ask it to continue.",
};

/** A question that needs the reasoning model, or one that only needs a reply. */
export function needsDeepReasoning(message: string, hasFiles = false): boolean {
  if (hasFiles) return true;
  const text = message.trim();
  if (text.length > 320) return true;
  if (text.split(/\s+/).length > 40) return true;
  return /```|function |class |error|traceback|why|compare|analys|design|debug|prove|step by step|explain in detail|algorithm|complexity|optimi[sz]e|architect|refactor|calculate|derive|mismatch|bug/i.test(
    text,
  );
}

export async function runMikoChat(input: MikoChatInput): Promise<MikoChatResult> {
  const { onDelta, signal, maxTokens, model, onActivity, ...turnInput } = input;
  // Resolve the requested model and fall back to another registered companion
  // model when it is missing or unavailable. Never switch silently: record it.
  let resolvedModelId = model;
  if (!resolvedModelId) resolvedModelId = defaultMikoModel()?.id;
  const resolved = resolvedModelId ? resolveMikoModel(resolvedModelId) : null;
  if (resolved && !resolved.available) {
    const fallback = routeModelWithFallback("companion", resolved.id);
    if (fallback) resolvedModelId = fallback.id;
  }
  const providerFallbackUsed = Boolean(resolvedModelId && resolvedModelId !== model);
  const startedAt = Date.now();
  const activity = new MikoActivity(onActivity);
  const timings: MikoTimings = { contextMs: 0, firstTokenMs: null, providerMs: 0, totalMs: 0 };

  const hasFiles = (turnInput.attachments?.length ?? 0) > 0;
  const deep = needsDeepReasoning(turnInput.userMessage, hasFiles);

  const context = await buildMikoContext({ ...turnInput, activity });
  timings.contextMs = context.contextMs;

  const generate = activity.add(deep ? "Thinking through the answer" : "Writing the answer", "generate");
  activity.start(generate);
  const providerStartedAt = Date.now();

  let outcome: AssistantOutcome;
  try {
    outcome = await runAssistant({
      label: "miko:chat",
      messages: context.messages,
      model: resolvedModelId,
      maxTokens: maxTokens ?? (deep ? 4096 : 900),
      // The private reasoning pass is the long wait on a simple question.
      enableThinking: deep,
      temperature: 0.3,
      signal,
      onDelta: (delta, cumulative) => {
        if (timings.firstTokenMs === null) timings.firstTokenMs = Date.now() - startedAt;
        onDelta?.(delta, cumulative);
      },
    });
    activity.finish(generate);
    const check = activity.add("Checking the answer", "generate");
    activity.finish(check);
  } catch (error) {
    activity.finish(generate, "failed");
    const aiFailure = error instanceof AiFailure ? error : null;
    const code = aiFailure?.code ?? "unavailable";
    if (code === "blocked") {
      // Store the fact of the block, not the message itself.
      await recordSecurityIncident({
        kind: "policy_violation",
        severity: "low",
        actorId: turnInput.userId,
        detail: `Miko chat message blocked by the safety gateway (length ${turnInput.userMessage.length} characters).`,
        blocked: true,
      });
    }
    const friendly = FRIENDLY_ERRORS[code] ?? "Miko could not complete the request. Please try again.";
    timings.providerMs = Date.now() - providerStartedAt;
    timings.totalMs = Date.now() - startedAt;
    activity.settle("failed");
    return {
      content: friendly,
      model: resolvedModelId ?? "",
      fallback: true,
      truncated: false,
      activity: activity.snapshot(),
      activityEvents: activity.list(),
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, reasoningTokens: 0 },
      timings,
      error: friendly,
    };
  }

  timings.providerMs = Date.now() - providerStartedAt;
  timings.totalMs = Date.now() - startedAt;
  recordTokenUsage(turnInput.userId, outcome.usage.totalTokens);

  console.info("[miko] turn", {
    deep,
    contextMs: timings.contextMs,
    firstTokenMs: timings.firstTokenMs,
    providerMs: timings.providerMs,
    totalMs: timings.totalMs,
    files: turnInput.attachments?.length ?? 0,
    promptTokens: outcome.usage.promptTokens,
    completionTokens: outcome.usage.completionTokens,
  });

  return {
    content: outcome.content,
    model: outcome.model,
    fallback: outcome.fallbackUsed || providerFallbackUsed,
    truncated: outcome.truncated,
    activity: activity.snapshot(),
    activityEvents: activity.list(),
    usage: outcome.usage,
    timings,
  };
}

export default runMikoChat;
