import { runAssistant } from "./_core/aiClient";
import { isNvidiaConfigured } from "./_core/nvidia";
import type { Message } from "./_core/messageTypes";

type EvalCase = { id: string; prompt: string; expected: string[] };

const SUITES: Record<string, EvalCase[]> = {
  basic: [
    { id: "greet", prompt: "Say hello in one word.", expected: ["hello", "hi"] },
    { id: "math", prompt: "What is 2 + 2?", expected: ["4"] },
  ],
};

export async function runEvaluationSuite(suite: string, modelVersionId?: number): Promise<Record<string, unknown>> {
  const cases = SUITES[suite] ?? [];
  const results: { id: string; passed: boolean; latencyMs: number }[] = [];
  let passed = 0;
  if (!isNvidiaConfigured()) {
    return { suite, configured: false, total: cases.length, passed: 0, results };
  }
  for (const c of cases) {
    const messages: Message[] = [{ role: "user", content: c.prompt }];
    const start = Date.now();
    try {
      const r = await runAssistant({ label: `eval:${c.id}`, messages, maxTokens: 256, enableThinking: false });
      const text = r.content.toLowerCase();
      const ok = c.expected.some((e) => text.includes(e.toLowerCase()));
      if (ok) passed += 1;
      results.push({ id: c.id, passed: ok, latencyMs: Date.now() - start });
    } catch {
      results.push({ id: c.id, passed: false, latencyMs: Date.now() - start });
    }
  }
  return { suite, configured: true, total: cases.length, passed, results };
}
