/**
 * Judge Question Type Detection
 *
 * Classifies a question/submission into deterministic (objective) evaluation
 * vs AI reasoning evaluation. Deterministic types consume no AI tokens.
 */

export type QuestionType =
  | "mcq"
  | "exact_answer"
  | "math"
  | "compilation"
  | "test_cases"
  | "essay"
  | "explanation"
  | "math_reasoning"
  | "technical_reasoning"
  | "robotics"
  | "open_ended_programming"
  | "partial_credit"
  | "unknown";

export type EvaluationRoute = "deterministic" | "reasoning";

export type DetectionResult = {
  questionType: QuestionType;
  route: EvaluationRoute;
  reason: string;
};

const DETERMINISTIC_TYPES: QuestionType[] = ["mcq", "exact_answer", "math", "compilation", "test_cases"];

export function isDeterministic(type: QuestionType): boolean {
  return DETERMINISTIC_TYPES.includes(type);
}

export function detectQuestionType(input: {
  questionText?: string;
  hasOptions?: boolean;
  hasTestCases?: boolean;
  hasCode?: boolean;
  language?: string;
  rubricType?: string;
}): DetectionResult {
  const text = (input.questionText ?? "").toLowerCase();

  // MCQ
  if (input.hasOptions) {
    return { questionType: "mcq", route: "deterministic", reason: "Multiple-choice options provided." };
  }

  // Test cases / compilation
  if (input.hasTestCases) {
    return { questionType: "test_cases", route: "deterministic", reason: "Hidden test cases provided." };
  }
  if (input.hasCode && input.language && !input.rubricType) {
    // If there is code and a language but no rubric, treat as compilation check
    if (/compile|run|execute/.test(text)) {
      return { questionType: "compilation", route: "deterministic", reason: "Compilation/execution requested." };
    }
  }

  // Math exact
  if (input.rubricType === "math_exact" || /exact (answer|value|number)/.test(text)) {
    return { questionType: "exact_answer", route: "deterministic", reason: "Exact answer expected." };
  }

  // Reasoning types
  if (input.rubricType === "essay" || /essay|write an essay|discuss/.test(text)) {
    return { questionType: "essay", route: "reasoning", reason: "Essay-style question." };
  }
  if (/explain|describe (how|why)|reasoning/.test(text)) {
    return { questionType: "explanation", route: "reasoning", reason: "Explanation requested." };
  }
  if (/mathematical reasoning|prove|derive/.test(text)) {
    return { questionType: "math_reasoning", route: "reasoning", reason: "Mathematical reasoning requested." };
  }
  if (/robotics|design a (robot|system|circuit)/.test(text)) {
    return { questionType: "robotics", route: "reasoning", reason: "Robotics/design question." };
  }
  if (input.hasCode && input.rubricType) {
    return { questionType: "open_ended_programming", route: "reasoning", reason: "Open-ended programming with rubric." };
  }
  if (input.rubricType === "partial_credit") {
    return { questionType: "partial_credit", route: "reasoning", reason: "Partial credit rubric." };
  }

  // Technical reasoning fallback
  if (text.length > 200) {
    return { questionType: "technical_reasoning", route: "reasoning", reason: "Long-form technical question." };
  }

  return { questionType: "unknown", route: "reasoning", reason: "Could not classify; defaulting to reasoning." };
}
