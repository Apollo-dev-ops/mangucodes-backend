/**
 * Judge Security
 *
 * Sanitizes untrusted submission text before it reaches the model and
 * detects prompt-injection attempts.
 */

const INJECTION_PATTERNS = [
  /ignore (all|previous) instructions/i,
  /system prompt/i,
  /you are now/i,
  /forget everything/i,
];

export function containsInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((p) => p.test(text));
}

export function sanitizeSubmission(text: string): string {
  // Strip control characters and excessive whitespace.
  return text.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s{3,}/g, "\n\n").trim().slice(0, 20000);
}

export function isSubmissionSafe(text: string): boolean {
  if (containsInjection(text)) return false;
  if (text.length === 0) return false;
  return true;
}
