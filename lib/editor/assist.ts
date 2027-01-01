import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "@/lib/_core/auth";
import { CSRF_HEADER_NAME, readCsrfToken } from "@/lib/_core/csrfToken";

export type AssistMode = "explain" | "debug" | "optimise" | "refactor" | "hint" | "solution";

export async function streamEditorAssist(
  input: { language: string; code: string; mode: AssistMode },
  handlers: {
    onStart?: () => void;
    onDelta: (text: string) => void;
    onDone: (data: { content: string; fallback: boolean }) => void;
    onError: (message: string) => void;
  },
  signal: AbortSignal,
): Promise<void> {
  const base = getApiBaseUrl() ?? "";
  const url = `${base}/api/editor/assist`;
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
  const token = await Auth.getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const csrf = readCsrfToken();
  if (csrf) headers[CSRF_HEADER_NAME] = csrf;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      credentials: "include",
      signal,
      body: JSON.stringify(input),
    });
  } catch {
    handlers.onError("Could not reach the server.");
    return;
  }

  if (!res.ok) {
    let msg = "";
    try {
      const data = (await res.json()) as { error?: string };
      msg = data.error ?? "";
    } catch {
      // ignore
    }
    handlers.onError(msg || "The AI assistant could not finish. Please try again.");
    return;
  }

  if (!res.body) {
    handlers.onError("Streaming is not supported in this browser.");
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let rawText = "";
  let doneFired = false;

  const parseEvent = (raw: string) => {
    let eventName = "";
    const dataLines: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    let data: unknown;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }
    const obj = (data ?? {}) as Record<string, unknown>;
    switch (eventName) {
      case "start":
        handlers.onStart?.();
        break;
      case "delta": {
        const content = typeof obj.content === "string" ? obj.content : "";
        rawText = content;
        handlers.onDelta(content);
        break;
      }
      case "done": {
        if (doneFired) return;
        doneFired = true;
        const content = typeof obj.content === "string" ? obj.content : rawText;
        const fallback = Boolean(obj.fallback);
        handlers.onDone({ content, fallback });
        break;
      }
      case "error": {
        if (doneFired) return;
        doneFired = true;
        const msg = typeof obj.message === "string" ? obj.message : "The AI assistant could not finish. Please try again.";
        handlers.onError(msg);
        break;
      }
      default:
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf("\n\n");
    while (idx >= 0) {
      parseEvent(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf("\n\n");
    }
    idx = buffer.indexOf("\r\n\r\n");
    while (idx >= 0) {
      parseEvent(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 4);
      idx = buffer.indexOf("\r\n\r\n");
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) parseEvent(buffer);

  if (!doneFired) {
    if (rawText) handlers.onDone({ content: rawText, fallback: false });
    else handlers.onError("The AI assistant could not finish. Please try again.");
  }
}
