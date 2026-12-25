import { recordAttempt } from "../_core/rateLimit";
import { StorageError } from "./errors";

/**
 * Request rate limits for file traffic. These are on top of the monthly
 * operation budgets: the budget stops a slow flood, the rate limit stops a
 * burst. Both use the shared limiter that already protects sign-in and
 * messaging, so the limit holds across server instances.
 */
export const UPLOAD_RATE = { max: 20, windowMs: 10 * 60 * 1000 } as const;
export const DOWNLOAD_RATE = { max: 120, windowMs: 10 * 60 * 1000 } as const;
/** The public avatar and generated-file path has no sign-in, so it is keyed by address. */
export const PROXY_RATE = { max: 60, windowMs: 10 * 60 * 1000 } as const;

async function check(kind: "upload" | "download" | "proxy", actor: string): Promise<void> {
  const rule = kind === "upload" ? UPLOAD_RATE : kind === "download" ? DOWNLOAD_RATE : PROXY_RATE;
  const result = await recordAttempt(`storage:${kind}:${actor}`, rule.max, rule.windowMs);
  if (result.ok) return;
  const seconds = Math.max(1, Math.ceil((result.retryAfterMs || rule.windowMs) / 1000));
  throw new StorageError(
    "rate-limited",
    kind === "upload"
      ? `Too many uploads. Try again in ${seconds}s.`
      : kind === "download"
        ? `Too many file downloads. Try again in ${seconds}s.`
        : `Too many file requests. Try again in ${seconds}s.`,
    result.retryAfterMs,
  );
}

/** Count one upload attempt for a member and refuse a burst. */
export async function checkUploadRate(actor: string | number): Promise<void> {
  await check("upload", String(actor));
}

/** Count one download attempt for a member and refuse a burst. */
export async function checkDownloadRate(actor: string | number): Promise<void> {
  await check("download", String(actor));
}

/**
 * Count one anonymous request to the public storage path and refuse a burst.
 * Without this, an unsigned caller could mint signed URLs in a loop and use up
 * the monthly Class B budget.
 */
export async function checkProxyRate(actor: string): Promise<void> {
  await check("proxy", actor);
}
