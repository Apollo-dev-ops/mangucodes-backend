/**
 * Fairness helpers for the judge.
 *
 * Provides simple statistical checks on score distributions and flags
 * potential bias indicators for human review.
 */

export function scoreDistribution(scores: number[]): { mean: number; min: number; max: number; spread: number } {
  if (scores.length === 0) return { mean: 0, min: 0, max: 0, spread: 0 };
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  return { mean, min, max, spread: max - min };
}

export function flagExtremeDistribution(scores: number[]): string[] {
  const flags: string[] = [];
  const { mean, min, max } = scoreDistribution(scores);
  if (scores.length > 0 && max - min === 0) flags.push("all_scores_identical");
  if (mean === 0 && scores.length > 0) flags.push("all_zero");
  if (mean === 100 && scores.length > 0) flags.push("all_perfect");
  return flags;
}

export function requiresHumanReview(uncertainty: string, flags: string[]): boolean {
  if (uncertainty === "high") return true;
  if (flags.some((f) => f.includes("bias") || f.includes("plagiarism"))) return true;
  return false;
}
