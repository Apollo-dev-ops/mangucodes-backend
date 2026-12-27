/**
 * Convert any caught error into a short, safe, user-facing message.
 * Never returns stack traces, SQL or internal details.
 */

const OFFLINE = "We could not reach ManguCodes. Check your connection and try again.";

const CODE_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: "Please sign in to continue.",
  FORBIDDEN: "You don't have permission to perform this action.",
  NOT_FOUND: "We couldn't find the requested content. It might have been moved or removed.",
  BAD_REQUEST: "Please check the details and try again.",
  PARSE_ERROR: "Please check the details and try again.",
  VALIDATION_ERROR: "Please check the highlighted fields and correct the information.",
  TOO_MANY_REQUESTS: "You've made too many requests. Please wait before trying again.",
  TIMEOUT: "The request took too long. Please try again.",
  CONFLICT: "That action conflicts with existing data. Please refresh and try again.",
  INTERNAL_SERVER_ERROR: "Something went wrong while processing your request. Please try again.",
  NETWORK_ERROR: OFFLINE,
};

function looksTechnical(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  const markers = ["sql", "drizzle", "postgres", "node_modules", "stack", "undefined", "null", "exception", "traceback", "typeerror", "referenceerror", "/server/"];
  return markers.some((m) => lower.includes(m));
}

export function getUserMessage(error: unknown, fallback?: string): string {
  if (!error) return fallback ?? "Something went wrong. Please try again.";

  // tRPC client errors expose .data.code and .message
  const anyErr = error as { data?: { code?: string }; code?: string; message?: string; status?: number };
  const code = anyErr?.data?.code ?? anyErr?.code;
  if (code && CODE_MESSAGES[code]) {
    // Prefer server message when it is a clean short sentence.
    const msg = anyErr?.message?.trim();
    if (msg && !looksTechnical(msg) && msg.length <= 200) return msg;
    return CODE_MESSAGES[code];
  }

  if (anyErr?.status === 0 || /failed to fetch|network/i.test(anyErr?.message ?? "")) {
    return OFFLINE;
  }

  const msg = anyErr?.message?.trim();
  if (msg && !looksTechnical(msg) && msg.length <= 200) return msg;

  return fallback ?? "Something went wrong. Please try again.";
}

export function isNetworkError(error: unknown): boolean {
  const msg = (error as { message?: string })?.message ?? "";
  return /failed to fetch|network|offline/i.test(msg);
}
