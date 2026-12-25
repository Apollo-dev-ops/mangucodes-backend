/**
 * Judge Auditability
 *
 * Builds an audit record for an evaluation, capturing model, version,
 * timestamps, and validation flags.
 */

export type AuditRecord = {
  evaluationId?: number;
  submissionId: number;
  questionId: number;
  evaluationVersion: string;
  modelIdentifier: string;
  questionType: string;
  route: string;
  totalScore: number;
  maxScore: number;
  validationFlags: unknown;
  createdAt: string;
};

export const EVALUATION_VERSION = "judge-v1";

export function buildAuditRecord(params: {
  submissionId: number;
  questionId: number;
  modelIdentifier: string;
  questionType: string;
  route: string;
  totalScore: number;
  maxScore: number;
  validationFlags: unknown;
}): AuditRecord {
  return {
    ...params,
    evaluationVersion: EVALUATION_VERSION,
    createdAt: new Date().toISOString(),
  };
}
