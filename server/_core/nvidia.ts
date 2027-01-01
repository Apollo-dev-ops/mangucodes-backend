import { ENV } from "./env";
import type { AssistantResult, ChatProviderRequest } from "./chatTypes";
import type { Message } from "./messageTypes";

/** The shared provider contract lives in `./chatTypes` so Groq can reuse it. */
export type { AssistantResult, AssistantUsage } from "./chatTypes";

/**
 * NVIDIA NIM client for the Nemotron reasoning model.
 *
 * Nemotron writes its private reasoning before the final answer. Both share one
 * generation budget, so a small `max_tokens` can leave `content: null` with
 * `finish_reason: "length"`. This client therefore:
 *  - gives the model a realistic generation allowance,
 *  - separates reasoning tokens from answer tokens,
 *  - retries once with a larger allowance when a reply is truncated before any
 *    answer text exists,
 *  - retries transport failures (429/5xx/network/timeout) with backoff.
 *
 * `reasoning` is returned to the caller for logging/inspection only. It must
 * never be sent to end users.
 */

/** Smallest allowance worth sending to the provider. */
export const MIN_GENERATION_TOKENS = 256;
/**
 * Highest completion allowance verified as accepted by the provider for
 * nvidia/nemotron-3.5-lightning-30b-a3b (HTTP 200 on 2026-12-12).
 */
export const MAX_GENERATION_TOKENS = 8192;
/** Default allowance: leaves room for reasoning plus a long answer. */
export const DEFAULT_GENERATION_TOKENS = 4096;

const MAX_TRANSPORT_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 600;
const MAX_BACKOFF_MS = 20_000;

/** The request and result types are shared with the Groq client. */
export type NvidiaRequest = ChatProviderRequest;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function isNvidiaConfigured(): boolean {
  return Boolean(ENV.nvidiaApiKey);
}

/** Map a registered/internal model id to the NVIDIA NIM model name. */
export function resolveNvidiaModel(model?: string): string {
  const base = (model ?? ENV.nvidiaModel ?? "").trim();
  if (!base) return ENV.nvidiaModel;
  if (base.includes("/")) return base;
  return `nvidia/${base}`;
}

/** Token allowance the client will actually request for a call. */
export function resolveGenerationTokens(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return DEFAULT_GENERATION_TOKENS;
  return Math.min(MAX_GENERATION_TOKENS, Math.max(MIN_GENERATION_TOKENS, Math.round(requested)));
}

const resolveUrl = () => `${ENV.nvidiaApiUrl.replace(/\/$/, "")}/chat/completions`;

function messageContentToText(content: Message["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        return part.type === "text" ? part.text : "";
      })
      .join("\n");
  }
  return String(content ?? "");
}

/** Pull final answer text out of the different shapes providers return. */
export function extractAnswerText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

type ProviderResponse = {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: { content?: unknown; reasoning_content?: unknown };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { message?: string } | string;
};

function providerErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as ProviderResponse;
    const message =
      typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
    if (message) return message.slice(0, 200);
  } catch {
    // Not JSON; fall through to the raw text.
  }
  return body.slice(0, 200);
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

function backoffDelay(attempt: number, retryAfterMs?: number): number {
  const cap = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
  const jittered = cap / 2 + Math.random() * (cap / 2);
  return Math.min(Math.max(jittered, retryAfterMs ?? 0), MAX_BACKOFF_MS);
}

type SingleCall =
  | { ok: true; result: AssistantResult }
  | { ok: false; status?: number; retryAfterMs?: number; retryable: boolean; message: string };

async function callOnce(
  request: NvidiaRequest,
  maxTokens: number,
  attempt: number,
  thinkingOverride?: boolean,
): Promise<SingleCall> {
  const payload: Record<string, unknown> = {
    model: resolveNvidiaModel(request.model ?? ENV.nvidiaModel),
    messages: request.messages.map((message) => ({
      role: message.role,
      content: messageContentToText(message.content),
    })),
    max_tokens: maxTokens,
  };

  if (request.temperature !== undefined) payload.temperature = request.temperature;
  const thinking = thinkingOverride ?? request.enableThinking;
  if (thinking !== undefined) {
    payload.chat_template_kwargs = { enable_thinking: thinking };
  }
  if (request.jsonMode) payload.response_format = { type: "json_object" };

  const timeoutMs = request.timeoutMs ?? ENV.nvidiaTimeoutMs;
  const startedAt = Date.now();

  try {
    const response = await fetch(resolveUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ENV.nvidiaApiKey}`,
      },
      body: JSON.stringify(payload),
      signal: request.signal
        ? AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });

    const body = await response.text();

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      return {
        ok: false,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
        retryable,
        message: providerErrorMessage(body),
      };
    }

    let parsed: ProviderResponse;
    try {
      parsed = JSON.parse(body) as ProviderResponse;
    } catch {
      return { ok: false, status: response.status, retryable: true, message: "Provider returned invalid JSON" };
    }

    const choice = parsed.choices?.[0];
    const content = extractAnswerText(choice?.message?.content);
    const reasoning =
      typeof choice?.message?.reasoning_content === "string" ? choice.message.reasoning_content : "";
    const finishReason = choice?.finish_reason ?? null;
    const completionTokens = Number(parsed.usage?.completion_tokens ?? 0);
    const reasoningTokens = Number(parsed.usage?.completion_tokens_details?.reasoning_tokens ?? 0);

    return {
      ok: true,
      result: {
        content,
        reasoning,
        model: parsed.model ?? request.model ?? ENV.nvidiaModel,
        finishReason,
        truncated: finishReason === "length",
        usage: {
          promptTokens: Number(parsed.usage?.prompt_tokens ?? 0),
          completionTokens,
          reasoningTokens,
          totalTokens: Number(parsed.usage?.total_tokens ?? 0) || completionTokens,
        },
        attempts: attempt + 1,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      retryable: true,
      message: timedOut ? `Request timed out after ${timeoutMs}ms` : "Network error",
    };
  }
}

async function callOnceStreaming(
  request: NvidiaRequest,
  maxTokens: number,
  attempt: number,
  thinkingOverride?: boolean,
): Promise<SingleCall> {
  const payload: Record<string, unknown> = {
    model: resolveNvidiaModel(request.model ?? ENV.nvidiaModel),
    messages: request.messages.map((message) => ({
      role: message.role,
      content: messageContentToText(message.content),
    })),
    max_tokens: maxTokens,
    stream: true,
    // The provider reports token usage only when the stream asks for it.
    stream_options: { include_usage: true },
  };

  if (request.temperature !== undefined) payload.temperature = request.temperature;
  const thinking = thinkingOverride ?? request.enableThinking;
  if (thinking !== undefined) {
    payload.chat_template_kwargs = { enable_thinking: thinking };
  }
  if (request.jsonMode) payload.response_format = { type: "json_object" };

  const timeoutMs = request.timeoutMs ?? ENV.nvidiaTimeoutMs;
  const startedAt = Date.now();

  try {
    const response = await fetch(resolveUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ENV.nvidiaApiKey}`,
        accept: "text/event-stream",
      },
      body: JSON.stringify(payload),
      signal: request.signal
        ? AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const body = await response.text();
      const retryable = response.status === 429 || response.status >= 500;
      return {
        ok: false,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
        retryable,
        message: providerErrorMessage(body),
      };
    }

    if (!response.body) {
      return { ok: false, status: response.status, retryable: true, message: "Provider returned no stream" };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let reasoning = "";
    let finishReason: string | null = null;
    let model = request.model ?? ENV.nvidiaModel;
    let usage: ProviderResponse["usage"];

    const handleEvent = (rawEvent: string) => {
      for (const line of rawEvent.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let parsed: ProviderResponse;
        try {
          parsed = JSON.parse(data) as ProviderResponse;
        } catch {
          continue;
        }
        if (parsed.model) model = parsed.model;
        if (parsed.usage) usage = parsed.usage;
        const choice = parsed.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = (choice as { delta?: { content?: unknown; reasoning_content?: unknown } }).delta;
        const message = choice.message;
        const deltaContent = extractAnswerText(delta?.content ?? message?.content);
        if (deltaContent) {
          content += deltaContent;
          request.onDelta?.(deltaContent, content);
        }
        const deltaReasoning =
          typeof delta?.reasoning_content === "string"
            ? delta.reasoning_content
            : typeof message?.reasoning_content === "string"
              ? message.reasoning_content
              : "";
        if (deltaReasoning) reasoning += deltaReasoning;
      }
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        handleEvent(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleEvent(buffer);

    const completionTokens = Number(usage?.completion_tokens ?? 0);
    const reasoningTokens = Number(usage?.completion_tokens_details?.reasoning_tokens ?? 0);

    return {
      ok: true,
      result: {
        content,
        reasoning,
        model,
        finishReason,
        truncated: finishReason === "length",
        usage: {
          promptTokens: Number(usage?.prompt_tokens ?? 0),
          completionTokens,
          reasoningTokens,
          totalTokens: Number(usage?.total_tokens ?? 0) || completionTokens,
        },
        attempts: attempt + 1,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      retryable: true,
      message: timedOut ? `Request timed out after ${timeoutMs}ms` : "Network error",
    };
  }
}

/**
 * Call Nemotron and always return a parsed result. An answer may be empty when
 * the model spends its whole allowance on reasoning; callers decide how to
 * recover. Transport errors throw, because retries are exhausted by then.
 */
export async function invokeNvidiaChat(request: NvidiaRequest): Promise<AssistantResult> {
  if (!isNvidiaConfigured()) {
    throw new Error("NVIDIA_API_KEY is not configured");
  }
  if (request.messages.length === 0) {
    throw new Error("At least one message is required");
  }

  let allowance = resolveGenerationTokens(request.maxTokens);
  let attempt = 0;
  let calls = 0;
  let lastMessage = "AI request failed";
  let budgetEscalated = false;
  let thinkingDisabled = false;
  let emptyRetries = 0;
  const useStreaming = typeof request.onDelta === "function" && !request.jsonMode;

  while (attempt < MAX_TRANSPORT_ATTEMPTS) {
    calls += 1;
    const outcome = useStreaming
      ? await callOnceStreaming(request, allowance, calls - 1, thinkingDisabled ? false : undefined)
      : await callOnce(request, allowance, calls - 1, thinkingDisabled ? false : undefined);

    if (outcome.ok) {
      const { result } = outcome;
      const answer = result.content.trim();

      // The reply was cut off before a usable answer existed. A small allowance
      // gets one larger budget first, because that retry is cheap. Large
      // reasoning calls are slow, so they skip straight to the no-reasoning pass.
      if (result.truncated && !budgetEscalated && allowance < DEFAULT_GENERATION_TOKENS) {
        budgetEscalated = true;
        allowance = Math.min(MAX_GENERATION_TOKENS, allowance * 2);
        console.warn("[ai] reply truncated, retrying with more tokens", {
          contentChars: answer.length,
          reasoningTokens: result.usage.reasoningTokens,
          nextAllowance: allowance,
        });
        continue;
      }

      // Still truncated at the ceiling (or the answer is only a stub). Reasoning
      // alone can consume the whole budget, so make one last attempt without
      // reasoning to guarantee a complete, usable answer.
      if (result.truncated && !thinkingDisabled && request.enableThinking !== false) {
        thinkingDisabled = true;
        allowance = MAX_GENERATION_TOKENS;
        console.warn("[ai] still truncated, retrying without reasoning", {
          contentChars: answer.length,
          reasoningTokens: result.usage.reasoningTokens,
        });
        continue;
      }

      // The provider sometimes returns an empty answer (stop, no content). Retry
      // once before giving up, so a transient empty reply does not become a
      // fallback message. Do not retry when the caller already disabled
      // reasoning, or when reasoning has already been disabled.
      if (!answer && emptyRetries < 1 && request.enableThinking !== false && !thinkingDisabled) {
        emptyRetries += 1;
        thinkingDisabled = true;
        allowance = MAX_GENERATION_TOKENS;
        console.warn("[ai] empty answer, retrying", {
          finishReason: result.finishReason,
          completionTokens: result.usage.completionTokens,
        });
        continue;
      }

      return { ...result, attempts: calls };
    }

    lastMessage = outcome.message;
    if (!outcome.retryable || attempt === MAX_TRANSPORT_ATTEMPTS - 1) {
      console.warn("[ai] provider request failed", {
        status: outcome.status,
        attempts: attempt + 1,
        message: outcome.message,
      });
      const error = new Error(
        outcome.status === 429
          ? "The AI service is busy. Please try again shortly."
          : "The AI service is unavailable right now.",
      );
      (error as Error & { status?: number }).status = outcome.status;
      throw error;
    }

    console.warn("[ai] retrying provider request", { status: outcome.status, attempt: attempt + 1 });
    await sleep(backoffDelay(attempt, outcome.retryAfterMs));
    attempt += 1;
  }

  throw new Error(lastMessage);
}
