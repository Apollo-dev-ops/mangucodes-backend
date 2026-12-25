/**
 * User-Level Resource Governor
 *
 * Enforces per-user daily token allowance and request limits.
 */

import { allowanceForLevel } from "../usage/allowanceConfig";
import { getDailyUsage } from "../usage/usageTracker";

export type UserGovernorResult = { ok: boolean; reason?: string; retryAfterMs?: number };

export async function checkUserLimits(userId: number, level: number): Promise<UserGovernorResult> {
  const allowance = allowanceForLevel(level);
  const usage = await getDailyUsage(userId);
  if (usage.requests >= allowance.dailyRequests) {
    return { ok: false, reason: "daily_request_limit", retryAfterMs: 60_000 };
  }
  if (usage.tokens >= allowance.dailyTokens) {
    return { ok: false, reason: "daily_token_limit", retryAfterMs: 60_000 };
  }
  return { ok: true };
}