/**
 * Judge Data Integrity
 *
 * Checks that evaluation rows are internally consistent and reference
 * valid submissions/questions.
 */

export type IntegrityCheck = { ok: boolean; issues: string[] };

export function checkEvaluationIntegrity(row: {
  submissionId: number;
  questionId: number;
  totalScore: number | null;
  maxScore: number | null;
  criterionScores: unknown;
  route: string;
}): IntegrityCheck {
  const issues: string[] = [];
  if (!row.submissionId) issues.push("missing submissionId");
  if (!row.questionId) issues.push("missing questionId");
  if (row.totalScore === null || row.maxScore === null) issues.push("missing scores");
  if (row.totalScore !== null && row.maxScore !== null && row.totalScore > row.maxScore) issues.push("total exceeds max");
  if (!Array.isArray(row.criterionScores)) issues.push("criterionScores not array");
  if (!["deterministic", "reasoning"].includes(row.route)) issues.push("invalid route");
  return { ok: issues.length === 0, issues };
}
