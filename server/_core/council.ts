import { sanitizeOutput } from "./aiGuard";
import { COUNCIL_SEATS, ENV, type CouncilProvider, type CouncilSeat } from "./env";
import { invokeGroqChat, isGroqConfigured } from "./groq";
import { invokeNvidiaChat, isNvidiaConfigured } from "./nvidia";
import type { AssistantUsage, ChatProviderRequest } from "./chatTypes";

/**
 * The engineering council: one question, several model seats, one answer each.
 *
 * A council call sends the same request to N seats in parallel. Each seat has
 * its own timeout. A seat that fails, times out or returns nothing is tried
 * once on the fallback model. One seat never blocks or slows the others beyond
 * its own timeout, and every seat reports its own outcome.
 *
 * Seats are model seats, not people. A council output is advice for a human
 * approver, who stays the approver of record.
 */

export const DEFAULT_COUNCIL_SEAT_COUNT = 3;

/** Error codes a seat can report. They carry no provider detail. */
export type CouncilSeatError = "not_configured" | "timeout" | "unavailable" | "empty";

export type CouncilSeatResult = {
  seat: number;
  provider: CouncilProvider;
  /** The model this seat was asked to use. */
  model: string;
  /** The model that produced the answer. Differs from `model` when the fallback ran. */
  answeredBy: string | null;
  ok: boolean;
  content: string;
  usage: AssistantUsage | null;
  latencyMs: number;
  /** True when the seat failed and the fallback model produced the answer. */
  fallbackUsed: boolean;
  error: CouncilSeatError | null;
};

export type CouncilOutcome = {
  /** One result per seat, in seat order. */
  seats: CouncilSeatResult[];
  requested: number;
  answered: number;
  /** True when every seat answered. */
  complete: boolean;
  /** True when at least one seat answered. */
  ok: boolean;
  fallbackUsed: boolean;
};

export type CouncilRequest = {
  messages: ChatProviderRequest["messages"];
  /** Seats to use. Defaults to `councilSeatCount()`. Clamped to the seat list. */
  seats?: number;
  maxTokens?: number;
  enableThinking?: boolean;
  temperature?: number;
  jsonMode?: boolean;
  /** Stop every seat that is still running. */
  signal?: AbortSignal;
};

const ZERO_USAGE: AssistantUsage = { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 };

/** Seats one call uses unless it asks for more. Default three, never zero. */
export function councilSeatCount(configured: number = ENV.councilSeatCount): number {
  const available = COUNCIL_SEATS.length;
  if (available === 0) return 0;
  const wanted = Number.isFinite(configured) ? Math.round(configured) : DEFAULT_COUNCIL_SEAT_COUNT;
  return Math.min(available, Math.max(1, wanted));
}

/** How long one seat may take, including the fallback attempt. */
export function councilSeatTimeoutMs(): number {
  const value = ENV.councilSeatTimeoutMs;
  return Number.isFinite(value) && value >= 1000 ? Math.round(value) : 45_000;
}

/** The model a failed seat is retried on. Always served by the NVIDIA client. */
export function councilFallbackModel(): string {
  return ENV.councilFallbackModel.trim() || ENV.nvidiaModel;
}

function errorCode(error: unknown): CouncilSeatError {
  const message = error instanceof Error ? error.message : "";
  if (/not configured/i.test(message)) return "not_configured";
  if (/timed out|timeout|abort/i.test(message)) return "timeout";
  return "unavailable";
}

function usageOrZero(usage: AssistantUsage | undefined): AssistantUsage {
  return usage ?? ZERO_USAGE;
}

/** Send one request to one provider and model. */
async function callSeatModel(
  provider: CouncilProvider,
  model: string,
  request: ChatProviderRequest,
  timeoutMs: number,
): Promise<{ content: string; model: string; usage: AssistantUsage }> {
  if (provider === "groq") {
    if (!isGroqConfigured()) throw new Error("GROQ_API_KEY is not configured");
    const result = await invokeGroqChat({ ...request, model, timeoutMs });
    return { content: result.content, model: result.model, usage: usageOrZero(result.usage) };
  }
  if (!isNvidiaConfigured()) throw new Error("NVIDIA_API_KEY is not configured");
  const result = await invokeNvidiaChat({ ...request, model, timeoutMs });
  return { content: result.content, model: result.model, usage: usageOrZero(result.usage) };
}

/**
 * Run one seat: try its own model, then the fallback model if it failed.
 * Never throws. The caller always gets a result row for the seat.
 */
async function runSeat(
  seat: CouncilSeat,
  request: ChatProviderRequest,
  timeoutMs: number,
): Promise<CouncilSeatResult> {
  const startedAt = Date.now();
  const base = {
    seat: seat.seat,
    provider: seat.provider,
    model: seat.model,
    answeredBy: null,
    content: "",
    usage: null,
    fallbackUsed: false,
    error: null as CouncilSeatError | null,
  };

  try {
    const answer = await callSeatModel(seat.provider, seat.model, request, timeoutMs);
    const content = sanitizeOutput(answer.content).trim();
    if (!content) {
      return { ...base, ok: false, error: "empty", latencyMs: Date.now() - startedAt };
    }
    return { ...base, ok: true, content, answeredBy: answer.model, usage: answer.usage, latencyMs: Date.now() - startedAt };
  } catch (error) {
    const firstError = errorCode(error);
    const fallbackModel = councilFallbackModel();
    // No point retrying a seat on the same model that just failed.
    if (seat.provider === "nvidia" && seat.model === fallbackModel) {
      return { ...base, ok: false, error: firstError, latencyMs: Date.now() - startedAt };
    }
    try {
      const answer = await callSeatModel("nvidia", fallbackModel, request, timeoutMs);
      const content = sanitizeOutput(answer.content).trim();
      if (!content) {
        return { ...base, ok: false, error: firstError, latencyMs: Date.now() - startedAt };
      }
      return {
        ...base,
        ok: true,
        content,
        answeredBy: answer.model,
        usage: answer.usage,
        fallbackUsed: true,
        latencyMs: Date.now() - startedAt,
      };
    } catch {
      return { ...base, ok: false, error: firstError, latencyMs: Date.now() - startedAt };
    }
  }
}

/**
 * Ask several seats the same question and collect one answer per seat.
 *
 * Seats run in parallel. A failed seat does not cancel the others, and this
 * function does not throw when seats fail: read `ok`, `answered` and each
 * seat's `error`.
 */
export async function runCouncil(request: CouncilRequest): Promise<CouncilOutcome> {
  if (request.messages.length === 0) {
    throw new Error("At least one message is required");
  }
  const requested = request.seats === undefined ? councilSeatCount() : request.seats;
  const count = Math.min(COUNCIL_SEATS.length, Math.max(1, Math.round(requested)));
  const seats = COUNCIL_SEATS.slice(0, count);
  const timeoutMs = councilSeatTimeoutMs();

  const providerRequest: ChatProviderRequest = {
    messages: request.messages,
    maxTokens: request.maxTokens,
    enableThinking: request.enableThinking,
    temperature: request.temperature,
    jsonMode: request.jsonMode,
    signal: request.signal,
  };

  const results = await Promise.all(seats.map((seat) => runSeat(seat, providerRequest, timeoutMs)));
  const answered = results.filter((row) => row.ok).length;

  return {
    seats: results,
    requested: seats.length,
    answered,
    complete: answered === seats.length,
    ok: answered > 0,
    fallbackUsed: results.some((row) => row.fallbackUsed),
  };
}
