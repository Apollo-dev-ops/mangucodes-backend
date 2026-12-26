/**
 * The models Miko can really use.
 *
 * Miko answers through `runAssistant`, which calls the NVIDIA Nemotron client.
 * Groq is registered for the council, not for Miko chat, so it is not listed
 * here. When only one model is configured the screen shows that one model and
 * its real availability instead of a list of models that cannot answer.
 */

import { isNvidiaConfigured } from "../_core/nvidia";
import { MODEL_REGISTRY } from "../ai/modelRegistry";

export type MikoModel = {
  id: string;
  provider: "nvidia";
  label: string;
  description: string;
  available: boolean;
  default: boolean;
  contextWindow: number;
  maxTokens: number;
};

function companionEntries() {
  const seen = new Set<string>();
  return MODEL_REGISTRY.filter((model) => {
    if (model.provider !== "nvidia" || model.role !== "companion" || !model.enabled) return false;
    if (seen.has(model.id)) return false;
    seen.add(model.id);
    return true;
  });
}

export function listMikoModels(): MikoModel[] {
  const configured = isNvidiaConfigured();
  return companionEntries().map((model, index) => ({
    id: model.id,
    provider: "nvidia" as const,
    label: model.id,
    description: "Nemotron chat model, served by NVIDIA NIM.",
    available: configured,
    default: index === 0,
    contextWindow: model.limits.contextWindow,
    maxTokens: model.limits.maxTokens,
  }));
}

export function defaultMikoModel(): MikoModel | null {
  return listMikoModels()[0] ?? null;
}

/**
 * A requested id is accepted only when it is a listed model. Anything else is
 * refused, so the frontend can never name a model the server does not run.
 */
export function resolveMikoModel(requested?: string): MikoModel | null {
  const models = listMikoModels();
  if (models.length === 0) return null;
  if (!requested) return models.find((model) => model.default) ?? models[0];
  return models.find((model) => model.id === requested) ?? null;
}
