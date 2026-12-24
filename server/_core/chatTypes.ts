import type { Message } from "./messageTypes";

/**
 * The contract every chat provider client implements.
 *
 * NVIDIA and Groq speak the same OpenAI-style chat API, so one request type and
 * one result type cover both. A caller that holds a `ChatProviderRequest` can
 * send it to either client and get the same shape back.
 *
 * `reasoning` is returned for logging and inspection only. It must never be
 * sent to end users.
 */

export type AssistantUsage = {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
};

export type AssistantResult = {
  /** Final answer text. Empty string when the model produced no usable answer. */
  content: string;
  /** Private chain of thought. Never shown to users. */
  reasoning: string;
  model: string;
  finishReason: string | null;
  /** True when generation stopped at the token limit. */
  truncated: boolean;
  usage: AssistantUsage;
  attempts: number;
  latencyMs: number;
};

export type ChatProviderRequest = {
  messages: Message[];
  /**
   * Model id for this call. Omit to use the provider's configured default, so
   * one client can serve several models, which is what a council needs.
   */
  model?: string;
  /** Completion allowance. Clamped to the provider-supported range. */
  maxTokens?: number;
  /** Extended thinking, where the provider supports it. */
  enableThinking?: boolean;
  temperature?: number;
  /** Per-attempt timeout. Defaults to the provider's configured timeout. */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Ask the provider for a JSON object response. */
  jsonMode?: boolean;
  /**
   * Receive final answer text as it arrives. Private thinking is never passed
   * to this callback. A call that is truncated mid-answer is retried, so the
   * buffered text can be replaced by the retry text. The caller must treat
   * streamed text as a draft until the final result arrives.
   */
  onDelta?: (delta: string, cumulative: string) => void;
};
