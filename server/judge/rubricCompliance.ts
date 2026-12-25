/**
 * Rubric Compliance
 *
 * Ensures that AI scores respect the rubric: scores within bounds, total
 * matches sum, and rubric versions are immutable once used.
 */

import type { CriterionScore } from "./aiReasoningEvaluator";

export type RubricVersion = { id: number; version: number; rubric: string };

export function checkScoreBounds(scores: CriterionScore[]): string[] {
  const errors: string[] = [];
  for (const s of scores) {
    if (s.score < 0 || s.score > s.maxScore) errors.push(`score out of bounds: ${s.name}`);
    if (!Number.isInteger(s.score)) errors.push(`non-integer score: ${s.name}`);
  }
  return errors;
}

export function checkTotalConsistency(scores: CriterionScore[], totalScore: number, maxTotalScore: number): string[] {
  const errors: string[] = [];
  const sum = scores.reduce((a, b) => a + b.score, 0);
  if (sum !== totalScore) errors.push(`total ${totalScore} != sum ${sum}`);
  const maxSum = scores.reduce((a, b) => a + b.maxScore, 0);
  if (maxSum !== maxTotalScore) errors.push(`maxTotal ${maxTotalScore} != max sum ${maxSum}`);
  return errors;
}

export function isRubricVersionImmutable(version: RubricVersion, hasEvaluations: boolean): boolean {
  // Once a rubric version has been used in an evaluation it must not change.
  return hasEvaluations;
}

export function validateRubricCompliance(scores: CriterionScore[], totalScore: number, maxTotalScore: number): string[] {
  return [...checkScoreBounds(scores), ...checkTotalConsistency(scores, totalScore, maxTotalScore)];
}
