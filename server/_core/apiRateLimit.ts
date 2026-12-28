import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { resolveClientIp } from "./clientIp";
import { recordAttempt } from "./rateLimit";

/**
 * Phase 2: a shared limit for every API route.
 *
 * The auth routes, message send and AI calls keep their stricter limits. This
 * is the backstop for every other endpoint, so one client cannot hammer the
 * API or burn through shared work. The counter uses the same database-backed
 * limiter as the auth routes, and a database outage falls back to the local
 * counter instead of removing the limit.
 */
const DEFAULT_LIMIT = 600;
const WINDOW_MS = 60_000;

export function createApiRateLimitMiddleware(limit = DEFAULT_LIMIT, windowMs = WINDOW_MS) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Health checks must answer even when the API is under load or the
    // database is being probed.
    if (req.path === "/health" || req.path === "/ready") return next();

    const { ip } = resolveClientIp(req);
    // Hash the address: the counter table must not hold a raw client IP.
    const ipKey = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    const result = await recordAttempt(`api-all:${ipKey}`, limit, windowMs);
    if (!result.ok) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
      res.status(429).json({
        code: "RATE_LIMITED",
        message: "Too many requests. Please wait a moment and try again.",
      });
      return;
    }
    next();
  };
}
