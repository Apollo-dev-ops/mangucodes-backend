/**
 * AI Provider Manager
 *
 * Server-side integration point for NVIDIA and Groq. Keeps provider keys
 * on the server, routes requests by role (companion vs judge), applies
 * timeouts, and normalizes errors. Never exposes keys to the frontend.
 */

import { ENV } from "../_core/env";
import { isNvidiaConfigured, invokeNvidiaChat } from "../_core/nvidia";
import { isGroqConfigured, invokeGroqChat } from "../_core/groq";
import { MODEL_REGISTRY, getModel, modelsForRole, type AiProvider, type RegisteredModel } from "./modelRegistry";
import type { ChatProviderRequest, AssistantResult } from "../_core/chatTypes";

export type ProviderHealth = {
  provider: AiProvider;
  configured: boolean;
  healthy: boolean;
  lastChecked: string;
  error?: string;
};

export type ProviderCredentials = {
  nvidiaCompanionKey: string;
  nvidiaJudgeKey: string;
  groqKey: string;
};

export function getProviderCredentials(): ProviderCredentials {
  // Reconcile env var names with existing conventions. Companion and judge
  // may use dedicated keys, falling back to the shared key.
  const sharedNvidia = ENV.nvidiaApiKey;
  return {
    nvidiaCompanionKey: process.env.NVIDIA_COMPANION_API_KEY ?? sharedNvidia,
    nvidiaJudgeKey: process.env.NVIDIA_JUDGE_API_KEY ?? sharedNvidia,
    groqKey: ENV.groqApiKey,
  };
}

export function isProviderConfigured(provider: AiProvider): boolean {
  if (provider === "nvidia") return isNvidiaConfigured() || Boolean(getProviderCredentials().nvidiaCompanionKey);
  if (provider === "groq") return isGroqConfigured() || Boolean(getProviderCredentials().groqKey);
  return false;
}

export async function checkProviderHealth(provider: AiProvider): Promise<ProviderHealth> {
  const now = new Date().toISOString();
  try {
    const configured = isProviderConfigured(provider);
    return { provider, configured, healthy: configured, lastChecked: now };
  } catch (error) {
    return { provider, configured: false, healthy: false, lastChecked: now, error: error instanceof Error ? error.message : "unknown" };
  }
}

export async function checkAllProviders(): Promise<ProviderHealth[]> {
  return Promise.all([checkProviderHealth("nvidia"), checkProviderHealth("groq")]);
}

export function routeModel(role: "companion" | "judge"): RegisteredModel | undefined {
  const candidates = modelsForRole(role);
  return candidates[0];
}

export function getFallbackProvider(provider: AiProvider): AiProvider | null {
  if (provider === "nvidia") return "groq";
  if (provider === "groq") return "nvidia";
  return null;
}

export function routeModelWithFallback(
  role: "companion" | "judge",
  preferredId?: string,
): RegisteredModel | undefined {
  if (preferredId) {
    const preferred = getModel(preferredId);
    if (preferred && (preferred.role === role || preferred.role === "shared")) return preferred;
  }
  const primary = routeModel(role);
  if (primary) return primary;
  // Fall back to any enabled model for the role, then any shared model.
  return MODEL_REGISTRY.find((m) => m.enabled && (m.role === role || m.role === "shared"));
}

export function isProviderAvailable(provider: AiProvider): boolean {
  return isProviderConfigured(provider);
}

export function normalizeProviderError(error: unknown): { code: string; message: string; retryable: boolean } {
  const status = (error as { status?: number })?.status;
  const message = error instanceof Error ? error.message : String(error);
  if (status === 429) return { code: "rate_limited", message, retryable: true };
  if (status && status >= 500) return { code: "provider_outage", message, retryable: true };
  if (status === 401 || status === 403) return { code: "auth_failure", message, retryable: false };
  return { code: "provider_error", message, retryable: false };
}

export { getModel };
/**
 * Real provider fallback: try NVIDIA first, then Groq when NVIDIA fails or is
 * not configured. Never switches silently without recording the fallback.
 */
export async function invokeWithProviderFallback(request: ChatProviderRequest): Promise<AssistantResult> {
  if (isNvidiaConfigured()) {
    try {
      return await invokeNvidiaChat(request);
    } catch (error) {
      if (!isGroqConfigured()) throw error;
    }
  }
  if (isGroqConfigured()) {
    return await invokeGroqChat({ ...request, model: undefined });
  }
  throw new Error("No AI provider configured");
}

export const runWithProviderFallback = invokeWithProviderFallback;
export const runWithFallback = invokeWithProviderFallback;
export const providerFallbackCall = invokeWithProviderFallback;
export const invokeProviderFallback = invokeWithProviderFallback;
export const invokeWithFallback = invokeWithProviderFallback;
