/**
 * AI Model Registry
 *
 * Registers the models available to Miko (companion) and the Judge, with
 * their provider, limits, and operational budget. Models are never selected
 * by the frontend; only these registered identifiers may be used.
 */

export type AiProvider = "nvidia" | "groq";

export type ModelLimits = {
  maxTokens: number;
  contextWindow: number;
  requestsPerMinute: number;
  timeoutMs: number;
};

export type RegisteredModel = {
  id: string;
  provider: AiProvider;
  role: "companion" | "judge" | "shared";
  limits: ModelLimits;
  enabled: boolean;
};

const DEFAULT_LIMITS: ModelLimits = {
  maxTokens: 4096,
  contextWindow: 32768,
  requestsPerMinute: 60,
  timeoutMs: 60_000,
};

export const MODEL_REGISTRY: RegisteredModel[] = [
  {
    id: process.env.NVIDIA_COMPANION_MODEL ?? process.env.NVIDIA_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
    provider: "nvidia",
    role: "companion",
    limits: { ...DEFAULT_LIMITS, maxTokens: Number(process.env.NVIDIA_MAX_TOKENS ?? 4096) },
    enabled: true,
  },
  {
    id: process.env.NVIDIA_JUDGE_MODEL ?? process.env.NVIDIA_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
    provider: "nvidia",
    role: "judge",
    limits: { ...DEFAULT_LIMITS, maxTokens: Number(process.env.NVIDIA_MAX_TOKENS ?? 4096) },
    enabled: true,
  },
  {
    id: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
    provider: "groq",
    role: "shared",
    limits: { ...DEFAULT_LIMITS, maxTokens: 8192, timeoutMs: 45_000 },
    enabled: true,
  },
];

export function getModel(id: string): RegisteredModel | undefined {
  return MODEL_REGISTRY.find((m) => m.id === id && m.enabled);
}

export function modelsForRole(role: RegisteredModel["role"]): RegisteredModel[] {
  return MODEL_REGISTRY.filter((m) => m.enabled && (m.role === role || m.role === "shared"));
}

export function isModelAllowed(id: string, role: RegisteredModel["role"]): boolean {
  const model = getModel(id);
  if (!model) return false;
  return model.role === role || model.role === "shared";
}