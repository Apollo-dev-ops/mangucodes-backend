/**
 * Miko Error Handling
 *
 * User-friendly error messages and failure handling helpers.
 */

export type MikoErrorKind =
  | "auth"
  | "permission"
  | "rate_limit"
  | "validation"
  | "not_found"
  | "provider"
  | "storage"
  | "unknown";

export function classifyError(error: unknown): MikoErrorKind {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (msg.includes("unauthorized") || msg.includes("unauthenticated")) return "auth";
  if (msg.includes("forbidden") || msg.includes("permission")) return "permission";
  if (msg.includes("rate limit") || msg.includes("too many")) return "rate_limit";
  if (msg.includes("invalid") || msg.includes("validation")) return "validation";
  if (msg.includes("not found")) return "not_found";
  if (msg.includes("provider") || msg.includes("unavailable") || msg.includes("timeout")) return "provider";
  if (msg.includes("storage") || msg.includes("quota")) return "storage";
  return "unknown";
}

export function friendlyMessage(kind: MikoErrorKind, detail?: string): string {
  switch (kind) {
    case "auth":
      return "Please sign in to continue.";
    case "permission":
      return "You do not have permission for that action.";
    case "rate_limit":
      return "Too many requests. Please wait a moment and try again.";
    case "validation":
      return detail ? `Invalid input: ${detail}` : "Please check your input and try again.";
    case "not_found":
      return "That item was not found.";
    case "provider":
      return "The AI service is unavailable right now. Please try again in a moment.";
    case "storage":
      return detail ?? "Storage limit reached. Delete some files to free space.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export function preserveInput<T>(input: T): T {
  return input;
}
