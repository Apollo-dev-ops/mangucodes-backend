/**
 * Miko chat stream client.
 *
 * The server writes server-sent events on `POST /api/miko/stream`. This module
 * reads them in order and calls one handler per event. It sends the session
 * cookie and, on the web, the CSRF token that the cookie-authenticated write
 * requires. A Stop action aborts the request, which stops the provider call on
 * the server.
 */

import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "@/lib/_core/auth";
import { CSRF_HEADER_NAME, readCsrfToken } from "@/lib/_core/csrfToken";

export type MikoStreamMode = "chat" | "regenerate" | "edit";

export type MikoStreamRequest = {
  conversationId?: number;
  mode?: MikoStreamMode;
  message?: string;
  editMessageId?: number;
  attachmentIds?: number[];
  currentRoute?: string;
  model?: string;
  idempotencyKey?: string;
};

export type MikoStoredMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  activity: string[] | null;
  error: string | null;
  createdAt: string | Date;
};

export type MikoActivityStatus = "pending" | "running" | "completed" | "failed";

export type MikoActivityEvent = {
  id: string;
  description: string;
  status: MikoActivityStatus;
  category: string;
  /** Epoch milliseconds. */
  at: number;
  durationMs?: number;
};

export type MikoStartEvent = {
  conversationId: number;
  title: string;
  userMessageId: number | null;
  mode: MikoStreamMode;
  model: string;
  activity: string[];
};

export type MikoDoneEvent = {
  conversationId: number;
  title: string;
  userMessageId: number | null;
  message: MikoStoredMessage;
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  activity: string[];
  activityEvents: MikoActivityEvent[];
  timings: {
    contextMs: number;
    firstTokenMs: number | null;
    providerMs: number;
    persistMs?: number;
    totalMs: number;
  };
  error: string | null;
  navigatedTo?: string | null;
};

export type MikoStreamHandlers = {
  onStart?: (event: MikoStartEvent) => void;
  onUser?: (message: MikoStoredMessage) => void;
  onActivity?: (event: MikoActivityEvent) => void;
  onDelta?: (content: string) => void;
  onDone?: (event: MikoDoneEvent) => void;
  onError?: (message: string) => void;
};

const FALLBACK_ERROR = "Miko could not finish an answer this time. Please try again.";

function parseEvent(raw: string): { event: string; data: unknown } | null {
  let event = "";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;
  try {
    return { event, data: JSON.parse(dataLines.join("\n")) };
  } catch {
    return null;
  }
}

function asActivity(data: Record<string, unknown>): MikoActivityEvent | null {
  if (typeof data.id !== "string" || typeof data.description !== "string") return null;
  const status = data.status;
  return {
    id: data.id,
    description: data.description,
    status: status === "completed" || status === "failed" || status === "running" ? status : "pending",
    category: typeof data.category === "string" ? data.category : "context",
    at: typeof data.at === "number" ? data.at : Date.now(),
    durationMs: typeof data.durationMs === "number" ? data.durationMs : undefined,
  };
}

/**
 * Sends one request and reads the event stream. The returned promise resolves
 * when the stream ends. `signal` is the Stop control.
 */
export async function streamMiko(
  request: MikoStreamRequest,
  handlers: MikoStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const base = getApiBaseUrl() ?? "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  const token = await Auth.getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const csrf = readCsrfToken();
  if (csrf) headers[CSRF_HEADER_NAME] = csrf;

  const response = await fetch(`${base}/api/miko/stream`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    let message = "";
    try {
      const body = (await response.json()) as { error?: string };
      message = body.error ?? "";
    } catch {
      // The body may be empty; use the generic text.
    }
    handlers.onError?.(message || FALLBACK_ERROR);
    return;
  }
  if (!response.body) {
    handlers.onError?.(FALLBACK_ERROR);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  let latest = "";

  const handle = (raw: string) => {
    const parsed = parseEvent(raw);
    if (!parsed) return;
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    switch (parsed.event) {
      case "start":
        handlers.onStart?.({
          conversationId: Number(data.conversationId ?? 0),
          title: typeof data.title === "string" ? data.title : "Chat",
          userMessageId: typeof data.userMessageId === "number" ? data.userMessageId : null,
          mode: (data.mode as MikoStreamMode) ?? "chat",
          model: typeof data.model === "string" ? data.model : "",
          activity: Array.isArray(data.activity) ? (data.activity as string[]) : [],
        });
        break;
      case "user":
        if (data.message) handlers.onUser?.(data.message as MikoStoredMessage);
        break;
      case "activity": {
        const event = asActivity(data);
        if (event) handlers.onActivity?.(event);
        break;
      }
      case "delta": {
        const content = typeof data.content === "string" ? data.content : "";
        latest = content;
        handlers.onDelta?.(content);
        break;
      }
      case "done": {
        if (finished) return;
        finished = true;
        handlers.onDone?.({
          conversationId: Number(data.conversationId ?? 0),
          title: typeof data.title === "string" ? data.title : "Chat",
          userMessageId: typeof data.userMessageId === "number" ? data.userMessageId : null,
          message: data.message as MikoStoredMessage,
          model: typeof data.model === "string" ? data.model : "",
          usage: (data.usage as MikoDoneEvent["usage"]) ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          activity: Array.isArray(data.activity) ? (data.activity as string[]) : [],
          activityEvents: Array.isArray(data.activityEvents) ? (data.activityEvents as MikoActivityEvent[]) : [],
          timings: (data.timings as MikoDoneEvent["timings"]) ?? { contextMs: 0, firstTokenMs: null, providerMs: 0, totalMs: 0 },
          error: typeof data.error === "string" ? data.error : null,
          navigatedTo: typeof data.navigatedTo === "string" ? data.navigatedTo : null,
        });
        break;
      }
      case "error": {
        if (finished) return;
        finished = true;
        handlers.onError?.(typeof data.message === "string" ? data.message : FALLBACK_ERROR);
        break;
      }
      default:
        break;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n\n");
    while (index >= 0) {
      handle(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
      index = buffer.indexOf("\n\n");
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) handle(buffer);

  if (!finished) {
    if (signal.aborted) return;
    if (latest.trim()) {
      handlers.onError?.("The answer stopped early. Please try again.");
    } else {
      handlers.onError?.(FALLBACK_ERROR);
    }
  }
}
