/**
 * AI Allowance Configuration
 *
 * Every registered member receives the same daily AI token allowance,
 * regardless of account level, XP, achievements, rank, or progression.
 * All supported models share this single allowance.
 */

export const DAILY_TOKEN_ALLOWANCE = 200_000;
export const AI_DAILY_TOKEN_ALLOWANCE = DAILY_TOKEN_ALLOWANCE;
export const FLAT_DAILY_TOKEN_ALLOWANCE = DAILY_TOKEN_ALLOWANCE;

export type RankAllowance = {
  minLevel: number;
  dailyTokens: number;
  dailyRequests: number;
};

export const DEFAULT_ALLOWANCES: RankAllowance[] = [
  { minLevel: 1, dailyTokens: DAILY_TOKEN_ALLOWANCE, dailyRequests: 400 },
];

export function allowanceForLevel(_level: number): RankAllowance {
  return { minLevel: 1, dailyTokens: DAILY_TOKEN_ALLOWANCE, dailyRequests: 400 };
}

export function dailyTokenAllowance(): number {
  return DAILY_TOKEN_ALLOWANCE;
}
