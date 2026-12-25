/**
 * Deterministic Fallback
 *
 * Provides safe fallbacks when providers fail. Never assigns false scores.
 */

export function fallbackMessage(reason: string): string {
  return `The AI service is temporarily unavailable (${reason}). Please try again later.`;
}

export function isProviderFailure(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  return code === "provider_outage" || code === "rate_limited" || code === "auth_failure";
}