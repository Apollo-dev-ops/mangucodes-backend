/**
 * Server-side, user-safe error helpers.
 *
 * The taxonomy itself lives in `shared/errors.ts`, so the server and the
 * client use one table of messages and retry rules. This module adds the
 * server-only parts: sanitizing a TRPCError message, tagging an error with its
 * correlation ID, and shaping the tRPC error data for the client.
 */

import {
  categoryForTrpcCode,
  isRetryableCategory,
  looksTechnical,
  messageForCategory,
  type ErrorCategory,
} from "../../shared/errors";

export type { ErrorCategory } from "../../shared/errors";
export { categoryForTrpcCode, looksTechnical };

export type SafeError = {
  category: ErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
};

export function safeMessageFor(category: ErrorCategory): string {
  return messageForCategory(category);
}

/**
 * Correlation IDs travel inside the error instance, so the formatter can read
 * the same ID that was written to the logs and the error_events row.
 */
const requestIds = new WeakMap<object, string>();

export function tagErrorWithRequestId(error: unknown, requestId: string | null | undefined): void {
  if (!requestId) return;
  if (typeof error === "object" && error !== null) requestIds.set(error, requestId);
}

export function requestIdForError(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  return requestIds.get(error) ?? null;
}

/**
 * Decide whether a TRPCError message is safe to show. If it is a known short
 * human sentence, keep it. If it looks technical, replace it with the category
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

type ErrorShapeLike = {
  message?: string;
  data?: Record<string, unknown> | null;
};

/**
 * The tRPC error formatter body. Adds the taxonomy fields the client needs:
 * category, retry rule and the correlation ID. The message is sanitized here
 * as the final guard, and the stack stays on the server.
 */
export function errorShapeWithTaxonomy<T extends ErrorShapeLike>(
  shape: T,
  error: { code: string; message: string },
): T {
  const category = categoryForTrpcCode(error.code);
  const data = shape.data ?? {};
  return {
    ...shape,
    message: sanitizeTrpcMessage(error.code, error.message),
    data: {
      ...data,
      code: error.code,
      httpStatus: data.httpStatus,
      category,
      retryable: isRetryableCategory(category),
      requestId: requestIdForError(error),
    },
  };
}
