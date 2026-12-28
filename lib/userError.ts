/**
 * Client-side view of the shared error taxonomy.
 *
 * Every screen gets its message through `getUserMessage`. Toasts and error
 * views also show the correlation ID so a user can quote it to support.
 */

import {
  messageForCategory,
  readErrorFacts,
  type ErrorCategory,
  type ErrorFacts,
} from "@shared/errors";

export type { ErrorCategory } from "@shared/errors";
export { isRetryableError } from "@shared/errors";

export const OFFLINE = messageForCategory("network");

export type UserError = ErrorFacts & { message: string };

/**
 * Convert any caught error into safe facts: specific message, category,
 * retry rule and correlation ID.
 */
export function describeUserError(error: unknown, fallback?: string): UserError {
  return readErrorFacts(error, fallback);
}

export function getUserMessage(error: unknown, fallback?: string): string {
  if (!error) return fallback ?? "Something went wrong. Please try again.";
  return describeUserError(error, fallback).message;
}

export function isNetworkError(error: unknown): boolean {
  return describeUserError(error).category === "network";
}

/** Short reference line for support. Null when the server sent no ID. */
export function errorReferenceLabel(error: unknown): string | null {
  const { requestId } = describeUserError(error);
  return requestId ? `Reference: ${requestId}` : null;
}
