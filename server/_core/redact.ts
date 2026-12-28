/**
 * Phase 2: PII redaction for logs.
 *
 * Error messages and stacks are written to the console and to `error_events`.
 * They must not carry an email address, a bearer token, a password or a phone
 * number. Redaction happens once, at the logging boundary, so a new caller
 * cannot forget it.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const AUTH_SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g;
const SECRET_PARAM = /((?:password|passwd|token|secret|api[_-]?key|authorization)\s*[=:]\s*)("?[^"\s,}]+"?)/gi;
const LONG_TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;
const PHONE = /(?<![\w.])\+?\d[\d ().-]{8,14}\d(?![\w.])/g;

export function redactForLog(text: string): string {
  if (!text) return text;
  return text
    .replace(AUTH_SCHEME, "$1 [token]")
    .replace(JWT, "[token]")
    .replace(SECRET_PARAM, "$1[redacted]")
    .replace(EMAIL, "[email]")
    .replace(LONG_TOKEN, "[token]")
    .replace(PHONE, "[phone]");
}

/** Redact a structured value and keep it structured when possible. */
export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactForLog(value);
  if (value === null || typeof value !== "object") return value;
  try {
    return JSON.parse(redactForLog(JSON.stringify(value)));
  } catch {
    return "[redacted]";
  }
}
