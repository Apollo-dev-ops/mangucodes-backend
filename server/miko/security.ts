/**
 * Miko Privacy and Security
 *
 * Helpers for enforcing privacy and security boundaries. Miko must never
 * access another user's private data or reveal system prompts/credentials.
 */

import { detectInjection, classifyPolicy, redactSecrets } from "../aiSecurity";

export function isCrossUserAccess(requesterId: number, targetUserId: number): boolean {
  return requesterId !== targetUserId;
}

export function protectSystemPrompt(prompt: string): string {
  // Strip any accidental secret-like tokens.
  return redactSecrets(prompt);
}

export function checkUserInput(text: string): { ok: boolean; reason?: string } {
  if (detectInjection(text)) return { ok: false, reason: "injection" };
  const policy = classifyPolicy(text);
  if (policy === "block") return { ok: false, reason: "policy_block" };
  return { ok: true };
}

export function sanitizeForLog(value: unknown): string {
  try {
    return redactSecrets(JSON.stringify(value)).slice(0, 500);
  } catch {
    return "[unserializable]";
  }
}
