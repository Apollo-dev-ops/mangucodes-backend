/**
 * Miko Chat Service
 *
 * Main entry point for a Miko chat turn. Builds context, runs the model,
 * streams deltas, tracks activity, and returns a user-friendly result.
 */

import { runAssistant, type AssistantOutcome, type AssistantRequest } from "../_core/aiClient";
import { AiFailure } from "../_core/aiClient";
import { recordTokenUsage } from "../_core/aiGuard";
import { recordSecurityIncident } from "../ai/incidents";
import { buildMikoContext, type MikoTurnInput } from "./mikoContext";

export type MikoChatInput = MikoTurnInput & {
  onDelta?: (delta: string, cumulative: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  /** A registered model id, already checked by the router. */
  model?: string;
};

export type MikoChatResult = {
  content: string;
  model: string;
  fallback: boolean;
  truncated: boolean;
  activity: string[];
  usage: AssistantOutcome["usage"];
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

export async function runMikoChat(input: MikoChatInput): Promise<MikoChatResult> {
  const { onDelta, signal, maxTokens, model, ...turnInput } = input;
  const context = await buildMikoContext(turnInput);
  const activity = [...context.activity];

  let outcome: AssistantOutcome;
  try {
    activity.push("waiting for provider");
    outcome = await runAssistant({
      label: "miko:chat",
      messages: context.messages,
      model,
      maxTokens: maxTokens ?? 4096,
      enableThinking: true,
      temperature: 0.3,
      signal,
      onDelta,
    });
    activity.push("validating");
    activity.push("completed");
  } catch (error) {
    activity.push("failed");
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
    return {
      content: friendly,
      model: "",
      fallback: true,
      truncated: false,
      activity,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, reasoningTokens: 0 },
      error: friendly,
    };
  }

  recordTokenUsage(turnInput.userId, outcome.usage.totalTokens);

  return {
    content: outcome.content,
    model: outcome.model,
    fallback: outcome.fallbackUsed,
    truncated: outcome.truncated,
    activity,
    usage: outcome.usage,
  };
}

export default runMikoChat;
