/**
 * Judge Context Management
 *
 * Constructs the context sent to the provider for the Judge: question,
 * approved rubric, student submission (untrusted), trusted reference
 * material, deterministic test results. Applies size limits and never sends
 * hidden tests or answer keys to Miko.
 */

export type JudgeContextInput = {
  question: string;
  rubric: string;
  submission: string;
  deterministicResults?: unknown[];
  referenceMaterial?: string;
  maxChars?: number;
};

export type JudgeContext = {
  trusted: { question: string; rubric: string; referenceMaterial?: string; deterministicResults?: unknown[] };
  untrusted: { submission: string };
  truncated: boolean;
};

const DEFAULT_MAX_CHARS = 16_000;

export function buildJudgeContext(input: JudgeContextInput): JudgeContext {
  const maxChars = input.maxChars ?? DEFAULT_MAX_CHARS;
  const submission = input.submission.slice(0, maxChars);
  return {
    trusted: {
      question: input.question,
      rubric: input.rubric,
      referenceMaterial: input.referenceMaterial,
      deterministicResults: input.deterministicResults,
    },
    untrusted: { submission },
    truncated: input.submission.length > maxChars,
  };
}