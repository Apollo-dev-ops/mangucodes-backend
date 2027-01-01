/**
 * The single error taxonomy for ManguCodes.
 *
 * Both the server (tRPC error formatter, safe error boundary) and the client
 * (query retry policy, toasts, error views) import this module. A category has
 * exactly one user-facing message, and one retry rule. Change it here only.
 *
 * Rules:
 * - No message contains SQL, stack, file path or infrastructure words.
 * - A user always sees a specific message, a correlation ID and a retry action.
 * - Only failures that can succeed on a second try are retryable.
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

export const CATEGORY_MESSAGES: Record<ErrorCategory, string> = {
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

/** Categories where a second attempt can reasonably succeed. */
const RETRYABLE_CATEGORIES: ReadonlySet<ErrorCategory> = new Set<ErrorCategory>([
  "network",
  "server",
  "storage",
  "integration",
  "ai",
  "judge",
  "database",
  "timeout",
  "maintenance",
  "unexpected",
]);

export function messageForCategory(category: ErrorCategory): string {
  return CATEGORY_MESSAGES[category] ?? CATEGORY_MESSAGES.unexpected;
}

/** Map a tRPC error code to its category. */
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
    case "PRECONDITION_FAILED":
    case "METHOD_NOT_SUPPORTED":
      return "validation";
    case "PAYLOAD_TOO_LARGE":
      return "upload";
    case "INTERNAL_SERVER_ERROR":
    default:
      return "unexpected";
  }
}

export function isRetryableCategory(category: ErrorCategory): boolean {
  return RETRYABLE_CATEGORIES.has(category);
}

/**
 * HTTP retry rule. 4xx answers mean the request itself is wrong, so a repeat
 * sends the same wrong request. 5xx, 408, 425 and 429 can succeed later.
 * Status 0 means no answer at all (offline), which is worth one retry.
 */
export function isRetryableHttpStatus(status: number | null | undefined): boolean {
  if (status === null || status === undefined) return false;
  if (status === 0) return true;
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500 && status <= 599;
}

/** Text that must never reach a user: SQL, stack frames, paths, infra words. */
export function looksTechnical(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  const markers = [
    "sqlstate",
    "drizzle",
    "prisma",
    "postgres",
    "node_modules",
    "econnrefused",
    "etimedout",
    "enoent",
    "traceback",
    "typeerror",
    "referenceerror",
    "syntaxerror",
    "syntax error",
    "null pointer",
    "internal server error",
    "process.env",
    "stack trace",
    "/server/",
  ];
  if (markers.some((marker) => lower.includes(marker))) return true;
  // SQL statements and database constraint reports.
  if (/\bselect\s+[\w*"'.]+\s+(,|from)\b/i.test(text)) return true;
  if (/\b(insert\s+into|delete\s+from|update\s+\w+\s+set|drop\s+table|alter\s+table)\b/i.test(text)) return true;
  if (/\bduplicate key\b|\bviolates\b[\s\S]*\bconstraint\b/i.test(text)) return true;
  // A secret assignment is configuration text, not a human sentence.
  if (/\bsecret\s*[=:]/i.test(text)) return true;
  // JavaScript stack frames, for example "    at handler (/app/server/x.ts:10:5)".
  if (/\bat\s+\S+\s+\([^)]*:\d+:\d+\)/.test(text)) return true;
  return false;
}

export type ErrorFacts = {
  /** A short, user-safe sentence taken from the taxonomy. */
  message: string;
  category: ErrorCategory;
  code: string | null;
  /** HTTP status if the transport reported one. 0 means no answer. */
  status: number | null;
  /** Correlation ID to quote to support. */
  requestId: string | null;
  retryable: boolean;
};

type ErrorLike = {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  requestId?: unknown;
  data?: {
    code?: unknown;
    httpStatus?: unknown;
    requestId?: unknown;
    retryable?: unknown;
    category?: unknown;
  } | null;
};

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isNetworkText(text: string): boolean {
  return /failed to fetch|network request failed|networkerror|network error|offline/i.test(text);
}

/**
 * Read any caught error (tRPC client error, ApiError, plain Error) into safe
 * facts. This is the one conversion the whole client uses.
 */
export function readErrorFacts(error: unknown, fallbackMessage?: string): ErrorFacts {
  const e = (error ?? {}) as ErrorLike;
  const data = e.data ?? undefined;
  const code = asString(data?.code) ?? asString(e.code);
  const status = asNumber(data?.httpStatus) ?? asNumber(e.status);
  const requestId = asString(data?.requestId) ?? asString(e.requestId);
  const raw = asString(e.message) ?? "";
  const network = status === 0 || isNetworkText(raw);
  const category: ErrorCategory = network
    ? "network"
    : code
      ? categoryForTrpcCode(code)
      : "unexpected";
  const safeText = raw !== "" && raw.length <= 240 && !looksTechnical(raw) ? raw : null;
  const message = safeText ?? (fallbackMessage && !looksTechnical(fallbackMessage) ? fallbackMessage : messageForCategory(category));

  let retryable: boolean;
  if (typeof data?.retryable === "boolean") retryable = data.retryable;
  else if (network) retryable = true;
  else if (status !== null) retryable = isRetryableHttpStatus(status);
  else if (code !== null) retryable = isRetryableCategory(category);
  else retryable = false;

  return { message, category, code, status, requestId, retryable };
}

/** True when a failed request may be sent again without a change. */
export function isRetryableError(error: unknown): boolean {
  return readErrorFacts(error).retryable;
}
