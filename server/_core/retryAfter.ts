/**
 * M1: every 429 gets a `Retry-After` header in whole seconds. The same helper is
 * used by the auth routes, the tRPC errors and the coach stream, so the three
 * paths cannot drift apart.
 */
export function retryAfterSeconds(retryAfterMs: number): number {
  if (!Number.isFinite(retryAfterMs) || retryAfterMs <= 0) return 1;
  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}

type HeaderTarget = { setHeader?: (name: string, value: string) => unknown } | null | undefined;

export function setRetryAfterHeader(target: HeaderTarget, retryAfterMs: number): void {
  if (!target || typeof target.setHeader !== "function") return;
  target.setHeader("Retry-After", String(retryAfterSeconds(retryAfterMs)));
}
