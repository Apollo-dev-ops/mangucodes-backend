import { ENV } from "./env";
import type { AssistantResult, ChatProviderRequest } from "./chatTypes";

/**
 * Groq client. It implements the same contract as the NVIDIA client
 * (`./chatTypes`), so a caller can send the same request to either provider.
 *
 * Groq serves an OpenAI-compatible API at `https://api.groq.com/openai/v1`.
 * The free plan allows 10 requests a minute, 100 requests a day, 8,000 tokens a
 * minute and 200,000 tokens a day per model, and the limits belong to the whole
 * organisation. A 429 is therefore a normal answer, not a fault: the client
 * waits for the `retry-after` header and tries again a bounded number of times.
 *
 * Model families differ:
 *  - `openai/gpt-oss-*` reads a thinking level through `reasoning_effort`.
 *  - `qwen/qwen3.8-27b` returns reasoning in `message.reasoning`.
 * The client sends `reasoning_effort` only for the gpt-oss family, because the
 * other models reject an unknown field.
 */

/** Smallest allowance worth sending to the provider. */
export const GROQ_MIN_GENERATION_TOKENS = 256;
/** Default allowance: room for an answer plus short reasoning. */
export const GROQ_DEFAULT_GENERATION_TOKENS = 2048;
/**
 * The free plan allows 8,000 tokens a minute per model. A larger allowance only
 * produces a 429, so the client never asks for more than this.
 */
export const GROQ_MAX_GENERATION_TOKENS = 4096;

const MAX_TRANSPORT_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 800;
const MAX_BACKOFF_MS = 15_000;

export function isGroqConfigured(): boolean {
  return Boolean(ENV.groqApiKey);
}

/** Token allowance the client will actually request for a call. */
export function resolveGroqTokens(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return GROQ_DEFAULT_GENERATION_TOKENS;
  return Math.min(GROQ_MAX_GENERATION_TOKENS, Math.max(GROQ_MIN_GENERATION_TOKENS, Math.round(requested)));
}

const resolveUrl = () => `${ENV.groqApiUrl.replace(/\/$/, "")}/chat/completions`;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function messageContentToText(content: ChatProviderRequest["messages"][number]["content"]): string {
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

/** Pull final answer text out of the different shapes the provider returns. */
export function extractGroqAnswerText(raw: unknown): string {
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
    message?: { content?: unknown; reasoning?: unknown; reasoning_content?: unknown };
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
    const message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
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

function reasoningEffort(model: string, enableThinking?: boolean): string | undefined {
  if (!model.startsWith("openai/gpt-oss")) return undefined;
  if (enableThinking === undefined) return undefined;
  return enableThinking ? "medium" : "low";
}

/** The request body. Shared by the buffered and the streaming call. */
function buildPayload(
  request: ChatProviderRequest,
  model: string,
  maxTokens: number,
  stream: boolean,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model,
    messages: request.messages.map((message) => ({
      role: message.role,
      content: messageContentToText(message.content),
    })),
    max_tokens: maxTokens,
  };
  if (stream) payload.stream = true;
  if (request.temperature !== undefined) payload.temperature = request.temperature;
  const effort = reasoningEffort(model, request.enableThinking);
  if (effort) payload.reasoning_effort = effort;
  if (request.jsonMode) payload.response_format = { type: "json_object" };
  return payload;
}

function reasoningText(message?: { reasoning?: unknown; reasoning_content?: unknown }): string {
  if (typeof message?.reasoning === "string") return message.reasoning;
  if (typeof message?.reasoning_content === "string") return message.reasoning_content;
  return "";
}

type SingleCall =
  | { ok: true; result: AssistantResult }
  | { ok: false; status?: number; retryAfterMs?: number; retryable: boolean; message: string };

async function callOnce(
  request: ChatProviderRequest,
  maxTokens: number,
  attempt: number,
): Promise<SingleCall> {
  const model = request.model ?? ENV.groqModel;
  const timeoutMs = request.timeoutMs ?? ENV.groqTimeoutMs;
  const startedAt = Date.now();

  try {
    const response = await fetch(resolveUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ENV.groqApiKey}`,
      },
      body: JSON.stringify(buildPayload(request, model, maxTokens, false)),
      signal: request.signal
        ? AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });

    const body = await response.text();

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
        retryable: response.status === 429 || response.status >= 500,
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
    const completionTokens = Number(parsed.usage?.completion_tokens ?? 0);
    return {
      ok: true,
      result: {
        content: extractGroqAnswerText(choice?.message?.content),
        reasoning: reasoningText(choice?.message),
        model: parsed.model ?? model,
        finishReason: choice?.finish_reason ?? null,
        truncated: choice?.finish_reason === "length",
        usage: {
          promptTokens: Number(parsed.usage?.prompt_tokens ?? 0),
          completionTokens,
          reasoningTokens: Number(parsed.usage?.completion_tokens_details?.reasoning_tokens ?? 0),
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
  request: ChatProviderRequest,
  maxTokens: number,
  attempt: number,
): Promise<SingleCall> {
  const model = request.model ?? ENV.groqModel;
  const timeoutMs = request.timeoutMs ?? ENV.groqTimeoutMs;
  const startedAt = Date.now();

  try {
    const response = await fetch(resolveUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ENV.groqApiKey}`,
        accept: "text/event-stream",
      },
      body: JSON.stringify(buildPayload(request, model, maxTokens, true)),
      signal: request.signal
        ? AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const body = await response.text();
      return {
        ok: false,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
        retryable: response.status === 429 || response.status >= 500,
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
    let answerModel = model;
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
        if (parsed.model) answerModel = parsed.model;
        if (parsed.usage) usage = parsed.usage;
        const choice = parsed.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = (choice as { delta?: { content?: unknown; reasoning?: unknown } }).delta;
        const deltaContent = extractGroqAnswerText(delta?.content ?? choice.message?.content);
        if (deltaContent) {
          content += deltaContent;
          request.onDelta?.(deltaContent, content);
        }
        const deltaReasoning = reasoningText(delta as { reasoning?: unknown } | undefined);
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
    return {
      ok: true,
      result: {
        content,
        reasoning,
        model: answerModel,
        finishReason,
        truncated: finishReason === "length",
        usage: {
          promptTokens: Number(usage?.prompt_tokens ?? 0),
          completionTokens,
          reasoningTokens: Number(usage?.completion_tokens_details?.reasoning_tokens ?? 0),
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
 * Call Groq and always return a parsed result. Transport errors throw once the
 * retries are used up; the caller decides what to do next.
 */
export async function invokeGroqChat(request: ChatProviderRequest): Promise<AssistantResult> {
  if (!isGroqConfigured()) {
    throw new Error("GROQ_API_KEY is not configured");
  }
  if (request.messages.length === 0) {
    throw new Error("At least one message is required");
  }

  const allowance = resolveGroqTokens(request.maxTokens);
  const useStreaming = typeof request.onDelta === "function" && !request.jsonMode;
  let lastMessage = "AI request failed";

  for (let attempt = 0; attempt < MAX_TRANSPORT_ATTEMPTS; attempt += 1) {
    const outcome = useStreaming
      ? await callOnceStreaming(request, allowance, attempt)
      : await callOnce(request, allowance, attempt);

    if (outcome.ok) {
      return { ...outcome.result, attempts: attempt + 1 };
    }

    lastMessage = outcome.message;
    if (!outcome.retryable || attempt === MAX_TRANSPORT_ATTEMPTS - 1) {
      console.warn("[groq] provider request failed", {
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

    await sleep(backoffDelay(attempt, outcome.retryAfterMs));
  }

  throw new Error(lastMessage);
}
