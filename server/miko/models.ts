/**
 * The models Miko can really use.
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

const MODEL_INFO: Record<string, { label: string; description: string }> = {
  "nemotron-3-nano-omni-30b-a3b-reasoning": {
    label: "Miko 3 Nano Omni",
    description:
      "Everyday AI conversations, general coding assistance, explanations, routine debugging, and multimodal inputs.",
  },
  "nemotron-3.5-super-vl-120b-a12b": {
    label: "Miko 3.5 VL super",
    description:
      "Advanced coding assistance, complex debugging, visual reasoning, document and image analysis, and demanding technical explanations.",
  },
  "nemotron-3.5-lightning-30b-a3b": {
    label: "Miko 3.5 lightning",
    description:
      "Fast, everyday AI conversations, quick coding help, and routine questions.",
  },
  "nvidia/nemotron-3.5-lightning-30b-a3b": {
    label: "Miko 3.5 lightning",
    description:
      "Fast, everyday AI conversations, quick coding help, and routine questions.",
  },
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
  return companionEntries().map((model, index) => {
    const info = MODEL_INFO[model.id] ?? {
      label: model.id,
      description: "Nemotron chat model, served by NVIDIA NIM.",
    };
    return {
      id: model.id,
      provider: "nvidia" as const,
      label: info.label,
      description: info.description,
      available: configured,
      default: index === 0,
      contextWindow: model.limits.contextWindow,
      maxTokens: model.limits.maxTokens,
    };
  });
}

export function defaultMikoModel(): MikoModel | null {
  return listMikoModels()[0] ?? null;
}

export function resolveMikoModel(requested?: string): MikoModel | null {
  const models = listMikoModels();
  if (models.length === 0) return null;
  if (!requested) return models.find((model) => model.default) ?? models[0];
  return models.find((model) => model.id === requested) ?? null;
}
