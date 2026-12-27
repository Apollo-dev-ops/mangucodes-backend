import { invokeNvidiaChat, isNvidiaConfigured, type AssistantResult, type AssistantUsage } from "./nvidia";
import { invokeGroqChat, isGroqConfigured } from "./groq";
import { sanitizeOutput } from "./aiGuard";
import { detectInjection, classifyPolicy, sanitizeForModel } from "../aiSecurity";
import type { Message } from "./messageTypes";

export type AiFailureCode =
  | "not_configured"
  | "rate_limited"
  | "blocked"
  | "unavailable"
  | "empty_response"
  | "truncated";

export class AiFailure extends Error {
  code: AiFailureCode;
  retryable: boolean;
  status?: number;

  constructor(code: AiFailureCode, message: string, options: { retryable?: boolean; status?: number } = {}) {
    super(message);
    this.name = "AiFailure";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.status = options.status;
  }
}

/** Shown when every recovery attempt fails. Never an empty bubble. */
export const AI_FALLBACK_MESSAGE =
  "The AI coach could not finish an answer this time. Your code and judge result are safe. " +
  "Please try again in a moment.";

export type AssistantOutcome = {
  content: string;
  model: string;
  usage: AssistantUsage;
  truncated: boolean;
  /** True when the fallback text above was used instead of a model answer. */
  fallbackUsed: boolean;
  attempts: number;
  latencyMs: number;
};

export type AssistantRequest = {
  messages: Message[];
  maxTokens?: number;
  enableThinking?: boolean;
  temperature?: number;
  /** Label used in server logs. Never contains user content. */
  label: string;
  /** Receive the sanitised answer text as it arrives. Reasoning is never sent here. */
  onDelta?: (delta: string, cumulative: string) => void;
  /** Stop the model call when the user presses Stop. */
  signal?: AbortSignal;
  /** Keep tool-call markup in the answer so the Miko loop can parse it. */
  preserveToolCalls?: boolean;
  /** A registered model id. The server checks it before the call. */
  model?: string;
};

/**
 * Run one assistant turn. Empty or blocked answers become the fallback message
 * so the UI never shows a blank reply. Private reasoning is dropped here.
 */
export async function runAssistant(request: AssistantRequest): Promise<AssistantOutcome> {
  if (!isNvidiaConfigured() && !isGroqConfigured()) {
    throw new AiFailure("not_configured", "The AI assistant is not configured yet.");
  }

  // Security gateway: inspect untrusted input only. Our own system prompt
  // talks about "system prompts" and must never trip the filter.
  const userInput = request.messages
    .filter((m) => m.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
  if (detectInjection(userInput) || classifyPolicy(userInput) === "block") {
    throw new AiFailure("blocked", "This request is not allowed.", { retryable: false });
  }

  let result: AssistantResult;
  let usedGroqFallback = false;
  const invokeArgs = {
    messages: request.messages,
    maxTokens: request.maxTokens,
    enableThinking: request.enableThinking,
    temperature: request.temperature,
    signal: request.signal,
    onDelta: request.onDelta
      ? (delta: string, cumulative: string) => request.onDelta?.(sanitizeOutput(delta, { preserveToolCalls: request.preserveToolCalls }), sanitizeOutput(cumulative, { preserveToolCalls: request.preserveToolCalls }))
      : undefined,
  };
  try {
    if (isNvidiaConfigured()) {
      try {
        result = await invokeNvidiaChat({ ...invokeArgs, model: request.model });
      } catch (error) {
        if (!isGroqConfigured()) {
          throw new AiFailure("unavailable", "The AI service is unavailable right now.", {
            retryable: true,
            status: (error as Error & { status?: number }).status,
          });
        }
        result = await invokeGroqChat({ ...invokeArgs, model: undefined });
        usedGroqFallback = true;
      }
    } else {
      result = await invokeGroqChat({ ...invokeArgs, model: undefined });
      usedGroqFallback = true;
    }
  } catch (error) {
    if (error instanceof AiFailure) throw error;
    throw new AiFailure("unavailable", "The AI service is unavailable right now.", {
      retryable: true,
      status: (error as Error & { status?: number }).status,
    });
  }

  let content = sanitizeOutput(result.content, { preserveToolCalls: request.preserveToolCalls }).trim();

  // NVIDIA's free endpoints occasionally return an empty answer. Try Groq once
  // before surfacing the fallback message, so the user still gets a reply.
  if (!content && isGroqConfigured() && !usedGroqFallback) {
    try {
      result = await invokeGroqChat({ ...invokeArgs, model: undefined });
      usedGroqFallback = true;
      content = sanitizeOutput(result.content, { preserveToolCalls: request.preserveToolCalls }).trim();
    } catch {
      // Keep the original empty result; the fallback message is used below.
    }
  }

  if (!content) {
    console.warn("[ai] no usable answer", {
      label: request.label,
      finishReason: result.finishReason,
      truncated: result.truncated,
      attempts: result.attempts,
      completionTokens: result.usage.completionTokens,
      reasoningTokens: result.usage.reasoningTokens,
      latencyMs: result.latencyMs,
    });
    return {
      content: AI_FALLBACK_MESSAGE,
      model: result.model,
      usage: result.usage,
      truncated: result.truncated,
      fallbackUsed: true,
      attempts: result.attempts,
      latencyMs: result.latencyMs,
    };
  }

  console.info("[ai] reply", {
    label: request.label,
    model: result.model,
    attempts: result.attempts,
    promptTokens: result.usage.promptTokens,
    completionTokens: result.usage.completionTokens,
    reasoningTokens: result.usage.reasoningTokens,
    truncated: result.truncated,
    latencyMs: result.latencyMs,
  });

  return {
    content,
    model: result.model,
    usage: result.usage,
    truncated: result.truncated,
    fallbackUsed: usedGroqFallback,
    attempts: result.attempts,
    latencyMs: result.latencyMs,
  };
}
