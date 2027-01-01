/**
 * User-Level Resource Governor
 *
 * Enforces the shared daily token allowance for every member. The allowance
 * does not depend on level, XP, achievements, or progression.
 */

import { DAILY_TOKEN_ALLOWANCE } from "../usage/allowanceConfig";
import { getDailyUsage } from "../usage/usageTracker";

export type UserGovernorResult = { ok: boolean; reason?: string; retryAfterMs?: number };

export async function checkUserLimits(
  userId: number,
  _level?: number,
): Promise<UserGovernorResult> {
  const allowance = DAILY_TOKEN_ALLOWANCE;
  const requestLimit = 400;
  const usage = await getDailyUsage(userId);
  if (usage.requests >= requestLimit) {
    return { ok: false, reason: "daily_request_limit", retryAfterMs: 60_000 };
  }
  if (usage.tokens + usage.reserved >= allowance) {
    return { ok: false, reason: "daily_token_limit", retryAfterMs: 60_000 };
  }
  return { ok: true };
}
