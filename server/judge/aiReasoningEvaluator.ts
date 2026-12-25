/**
 * AI Reasoning Evaluation for the Automated Judge.
 *
 * Used only for reasoning-route questions (essays, explanations, open-ended
 * programming, etc.). Deterministic types never reach this module.
 *
 * The model is asked to return a strict JSON object with per-criterion scores.
 * The result is validated before it is accepted; on validation failure it is
 * retried once with a stricter prompt. On provider failure it returns an
 * "unavailable" verdict so the submission is saved for mentor review.
 */

import { invokeNvidiaChat, isNvidiaConfigured } from "../_core/nvidia";
import type { Message } from "../_core/messageTypes";

export type Criterion = { name: string; maxScore: number; description?: string };

export type CriterionScore = {
  name: string;
  score: number;
  maxScore: number;
  rationale: string;
};

export type EvaluationInput = {
  questionText: string;
  submissionText: string;
  rubric: string;
  criteria: Criterion[];
  maxTotalScore: number;
};

export type EvaluationResult = {
  ok: boolean;
  criterionScores: CriterionScore[];
  totalScore: number;
  maxTotalScore: number;
  uncertainty: "low" | "medium" | "high";
  flags: string[];
  raw?: string;
  error?: string;
};

const SYSTEM_PROMPT = `You are an automated grading assistant. You score a student submission against a rubric. Respond ONLY with valid JSON in this exact shape:
{
  "criterionScores": [{"name": string, "score": number, "maxScore": number, "rationale": string}],
  "totalScore": number,
  "maxTotalScore": number,
  "uncertainty": "low" | "medium" | "high",
  "flags": [string]
}
Rules:
- Score each criterion independently within [0, maxScore].
- totalScore must equal the sum of criterion scores.
- maxTotalScore must equal the sum of maxScore.
- uncertainty is "high" when the submission is ambiguous or off-topic.
- flags lists any concerns (e.g. "possible_plagiarism", "incomplete", "off_topic").
- Do not include any text outside the JSON.`;

function buildUserPrompt(input: EvaluationInput): string {
  const criteriaBlock = input.criteria
    .map((c) => `- ${c.name} (max ${c.maxScore}): ${c.description ?? ""}`)
    .join("\n");
  return `Question:
${input.questionText}

Rubric:
${input.rubric}

Criteria:
${criteriaBlock}

Max total score: ${input.maxTotalScore}

Student submission:
${input.submissionText}

Return the JSON evaluation now.`;
}

function validate(result: EvaluationResult, input: EvaluationInput): string[] {
  const errors: string[] = [];
  if (!Array.isArray(result.criterionScores)) errors.push("criterionScores must be an array");
  else {
    if (result.criterionScores.length !== input.criteria.length) errors.push("criterion count mismatch");
    for (const cs of result.criterionScores) {
      if (typeof cs.score !== "number" || cs.score < 0 || cs.score > cs.maxScore) errors.push(`invalid score for ${cs.name}`);
      if (typeof cs.rationale !== "string" || cs.rationale.length === 0) errors.push(`missing rationale for ${cs.name}`);
    }
    const sum = result.criterionScores.reduce((a, b) => a + (Number(b.score) || 0), 0);
    if (result.totalScore !== sum) errors.push("totalScore does not match sum of criteria");
  }
  if (result.maxTotalScore !== input.maxTotalScore) errors.push("maxTotalScore mismatch");
  if (!["low", "medium", "high"].includes(result.uncertainty)) errors.push("invalid uncertainty");
  if (!Array.isArray(result.flags)) errors.push("flags must be an array");
  return errors;
}

export async function evaluateReasoning(input: EvaluationInput): Promise<EvaluationResult> {
  if (!isNvidiaConfigured()) {
    return {
      ok: false,
      criterionScores: [],
      totalScore: 0,
      maxTotalScore: input.maxTotalScore,
      uncertainty: "high",
      flags: ["provider_unavailable"],
      error: "AI provider not configured.",
    };
  }

  const messages: Message[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: buildUserPrompt(input) },
  ];

  const attempt = async (strict: boolean): Promise<EvaluationResult> => {
    const extra = strict ? "\n\nIMPORTANT: Return ONLY the JSON object, no markdown, no code fences." : "";
          const r = await invokeNvidiaChat({
      messages: strict ? [...messages, { role: "user", content: extra }] : messages,
      maxTokens: 1024,
      enableThinking: false,
      jsonMode: true,
    });
    let parsed: any;
    try {
      parsed = JSON.parse(r.content);
    } catch {
      // try to extract json
      const m = r.content.match(/\{[\s\S]*\}/);
      if (m) {
        try { parsed = JSON.parse(m[0]); } catch { parsed = null; }
      }
    }
    if (!parsed) {
      return {
        ok: false,
        criterionScores: [],
        totalScore: 0,
        maxTotalScore: input.maxTotalScore,
        uncertainty: "high",
        flags: ["parse_error"],
        raw: r.content,
        error: "Could not parse model output as JSON.",
      };
    }
    const res: EvaluationResult = {
      ok: true,
      criterionScores: Array.isArray(parsed.criterionScores) ? parsed.criterionScores : [],
      totalScore: Number(parsed.totalScore) || 0,
      maxTotalScore: Number(parsed.maxTotalScore) || input.maxTotalScore,
      uncertainty: parsed.uncertainty ?? "medium",
      flags: Array.isArray(parsed.flags) ? parsed.flags : [],
      raw: r.content,
    };
    const errs = validate(res, input);
    if (errs.length > 0) {
      return { ...res, ok: false, flags: [...res.flags, ...errs], error: errs.join("; ") };
    }
    return res;
  };

  try {
    const first = await attempt(false);
    if (first.ok) return first;
    // retry once with stricter prompt
    const second = await attempt(true);
    if (second.ok) return second;
    return {
      ...second,
      ok: false,
      flags: [...second.flags, "validation_failed"],
      error: second.error ?? "Validation failed after retry.",
    };
  } catch (e) {
    return {
      ok: false,
      criterionScores: [],
      totalScore: 0,
      maxTotalScore: input.maxTotalScore,
      uncertainty: "high",
      flags: ["provider_error"],
      error: e instanceof Error ? e.message : "Unknown provider error.",
    };
  }
}
