/**
 * Rank-Based AI Usage
 *
 * Integrates with the existing XP/rank system. Does not introduce a second
 * ranking system. Maps a user's level to a daily AI allowance.
 */

import { allowanceForLevel } from "./allowanceConfig";
import { getDailyUsage } from "./usageTracker";

export type RankUsageSummary = {
  level: number;
  dailyTokenAllowance: number;
  dailyRequestAllowance: number;
  usedTokens: number;
  usedRequests: number;
  remainingTokens: number;
};

export async function summarizeRankUsage(level: number): Promise<RankUsageSummary> {
  const allowance = allowanceForLevel(level);
  const usage = await getDailyUsage(0); // placeholder; caller passes userId via overload below
  return {
    level,
    dailyTokenAllowance: allowance.dailyTokens,
    dailyRequestAllowance: allowance.dailyRequests,
    usedTokens: usage.tokens,
    usedRequests: usage.requests,
    remainingTokens: Math.max(0, allowance.dailyTokens - usage.tokens),
  };
}

export async function summarizeRankUsageForUser(userId: number, level: number): Promise<RankUsageSummary> {
  const allowance = allowanceForLevel(level);
  const usage = await getDailyUsage(userId);
  return {
    level,
    dailyTokenAllowance: allowance.dailyTokens,
    dailyRequestAllowance: allowance.dailyRequests,
    usedTokens: usage.tokens,
    usedRequests: usage.requests,
    remainingTokens: Math.max(0, allowance.dailyTokens - usage.tokens),
  };
}