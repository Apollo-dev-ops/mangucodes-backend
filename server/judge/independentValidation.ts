/**
 * Independent Validation
 *
 * Re-runs a lightweight deterministic check on AI evaluations to catch
 * obvious inconsistencies (score bounds, total consistency, uncertainty).
 */

import { validateRubricCompliance } from "./rubricCompliance";
import type { CriterionScore } from "./aiReasoningEvaluator";

export type ValidationResult = { valid: boolean; errors: string[] };

export function validateEvaluation(
  scores: CriterionScore[],
  totalScore: number,
  maxTotalScore: number,
  uncertainty: string,
): ValidationResult {
  const errors = validateRubricCompliance(scores, totalScore, maxTotalScore);
  if (!["low", "medium", "high"].includes(uncertainty)) errors.push("invalid uncertainty");
  return { valid: errors.length === 0, errors };
}

export function shouldEscalateToHuman(validation: ValidationResult, uncertainty: string): boolean {
  if (!validation.valid) return true;
  if (uncertainty === "high") return true;
  return false;
}
