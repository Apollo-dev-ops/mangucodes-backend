/**
 * AI Allowance Configuration
 *
 * Daily AI token allowances by rank level. Higher rank = higher allowance.
 * Final values are subject to measured capacity; defaults are conservative.
 */

export type RankAllowance = {
  minLevel: number;
  dailyTokens: number;
  dailyRequests: number;
};

export const DEFAULT_ALLOWANCES: RankAllowance[] = [
  { minLevel: 1, dailyTokens: 20_000, dailyRequests: 40 },
  { minLevel: 2, dailyTokens: 40_000, dailyRequests: 80 },
  { minLevel: 3, dailyTokens: 80_000, dailyRequests: 160 },
  { minLevel: 4, dailyTokens: 120_000, dailyRequests: 240 },
  { minLevel: 5, dailyTokens: 160_000, dailyRequests: 320 },
  { minLevel: 6, dailyTokens: 200_000, dailyRequests: 400 },
];

export function allowanceForLevel(level: number): RankAllowance {
  const sorted = [...DEFAULT_ALLOWANCES].sort((a, b) => b.minLevel - a.minLevel);
  return sorted.find((a) => level >= a.minLevel) ?? DEFAULT_ALLOWANCES[0];
}