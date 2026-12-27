/**
 * Centralized, user-safe error handling helpers.
 *
 * The goal is simple: never show a raw database, infrastructure or stack-trace
 * message to a user. Internal details stay in server logs and error_events.
 */

export type ErrorCategory =
  | "network"
  | "server"
  | "auth"
  | "permission"
  | "validation"
  | "not_found"
  | "rate_limit"
  | "session"
  | "upload"
  | "storage"
  | "integration"
  | "ai"
  | "judge"
  | "database"
  | "timeout"
  | "unexpected"
  | "maintenance";

export type SafeError = {
  category: ErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
};

const CATEGORY_MESSAGES: Record<ErrorCategory, string> = {
  network: "We couldn't connect to ManguCodes. Check your internet connection and try again.",
  server: "ManguCodes is temporarily unavailable. Please try again shortly.",
  auth: "Please sign in to continue.",
  permission: "You don't have permission to perform this action.",
  validation: "Please check the highlighted fields and correct the information.",
  not_found: "We couldn't find the requested content. It might have been moved or removed.",
  rate_limit: "You've made too many requests. Please wait before trying again.",
  session: "Your session has expired. Please sign in again.",
  upload: "Your file couldn't be uploaded. Check your connection and try again.",
  storage: "Storage is temporarily unavailable. Please try again.",
  integration: "The connected service is temporarily unavailable. Please try again.",
  ai: "Miko couldn't complete your request. Your conversation is still available. Please try again.",
  judge: "Code evaluation is temporarily unavailable. Your submission has been saved where applicable.",
  database: "Something went wrong while saving your data. Please try again.",
  timeout: "The request took too long. Please try again.",
  unexpected: "Something went wrong while processing your request. Please try again.",
  maintenance: "ManguCodes is under maintenance. Please try again later.",
};

export function safeMessageFor(category: ErrorCategory): string {
  return CATEGORY_MESSAGES[category];
}

/** Heuristic: does this text look like an internal/technical error? */
export function looksTechnical(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  const markers = [
    "sql",
    "select ",
    "insert ",
    "update ",
    "delete ",
    "drizzle",
    "postgres",
    "prisma",
    "stack",
    "at ",
    "node_modules",
    "enoent",
    "econn",
    "timeout",
    "undefined",
    "null pointer",
    "exception",
    "traceback",
    "syntaxerror",
    "typeerror",
    "referenceerror",
    "internal server",
    "/server/",
    "process.env",
    "secret",
    "token",
  ];
  return markers.some((m) => lower.includes(m));
}

/**
 * Map a tRPC error code to a category. Keep in sync with @trpc/server codes.
 */
export function categoryForTrpcCode(code: string): ErrorCategory {
  switch (code) {
    case "UNAUTHORIZED":
      return "auth";
    case "FORBIDDEN":
      return "permission";
    case "NOT_FOUND":
      return "not_found";
    case "BAD_REQUEST":
    case "PARSE_ERROR":
    case "VALIDATION_ERROR":
      return "validation";
    case "TOO_MANY_REQUESTS":
      return "rate_limit";
    case "TIMEOUT":
      return "timeout";
    case "CONFLICT":
      return "validation";
    case "PRECONDITION_FAILED":
      return "validation";
    case "PAYLOAD_TOO_LARGE":
      return "upload";
    case "METHOD_NOT_SUPPORTED":
      return "validation";
    case "INTERNAL_SERVER_ERROR":
    default:
      return "unexpected";
  }
}

/**
 * Decide whether a TRPCError message is safe to show. If it is a known short
 * human sentence, keep it. If it looks technical, replace with the category
 * default.
 */
export function sanitizeTrpcMessage(code: string, message: string): string {
  const trimmed = (message || "").trim();
  if (!trimmed) return safeMessageFor(categoryForTrpcCode(code));
  if (looksTechnical(trimmed)) return safeMessageFor(categoryForTrpcCode(code));
  // Very long messages are usually stack traces or SQL.
  if (trimmed.length > 240) return safeMessageFor(categoryForTrpcCode(code));
  return trimmed;
}

/**
 * Build a safe user-facing message for an unknown error.
 */
export function sanitizeUnknownError(error: unknown): string {
  if (error instanceof Error) {
    if (looksTechnical(error.message)) return safeMessageFor("unexpected");
    if (error.message && error.message.length <= 240) return error.message;
  }
  return safeMessageFor("unexpected");
}
