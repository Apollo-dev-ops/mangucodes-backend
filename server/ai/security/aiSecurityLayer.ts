/**
 * AI Security Layer
 *
 * All consequential actions through trusted backend services. Authentication,
 * authorization, ownership, least privilege, input validation, rate limits,
 * audit trails, prompt injection protection.
 */

import { containsInjection, sanitizeInput } from "../../_core/aiGuard";
import { classifyPolicy, detectInjection, redactSecrets } from "../../aiSecurity";

export type SecurityCheckResult = { ok: boolean; reason?: string };

export function validateInput(text: string): SecurityCheckResult {
  if (!text || text.trim().length === 0) return { ok: false, reason: "empty_input" };
  if (text.length > 4000) return { ok: false, reason: "input_too_long" };
  return { ok: true };
}

export function checkInjection(text: string): SecurityCheckResult {
  if (detectInjection(text) || containsInjection(text)) {
    return { ok: false, reason: "injection_detected" };
  }
  const policy = classifyPolicy(text);
  if (policy === "block") return { ok: false, reason: "policy_blocked" };
  return { ok: true };
}

export function sanitize(text: string): string {
  return redactSecrets(sanitizeInput(text));
}

export function enforceLeastPrivilege(userRole: string, requiredRole: string): SecurityCheckResult {
  const rank: Record<string, number> = { user: 1, mentor: 2, moderator: 3, admin: 4 };
  if ((rank[userRole] ?? 0) < (rank[requiredRole] ?? 0)) {
    return { ok: false, reason: "insufficient_privilege" };
  }
  return { ok: true };
}