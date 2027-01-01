export const ENV = {
  appId: process.env.MANUS_PROJECT_ID ?? process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.MANUS_JWT_SECRET ?? process.env.JWT_SECRET ?? "",
  forgeApiUrl: process.env.FORGE_API_URL ?? process.env.MANUS_FORGE_API_URL ?? "",
  forgeApiKey: process.env.FORGE_API_KEY ?? process.env.MANUS_FORGE_API_KEY ?? "",
  databaseUrl: process.env.SUPABASE_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.MANUS_OAUTH_API_URL ?? process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  nvidiaApiKey: process.env.NVIDIA_API_KEY ?? process.env.NVIDIA_NIM_API_KEY ?? "",
  nvidiaApiUrl: process.env.NVIDIA_API_URL ?? process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1",
  nvidiaModel: process.env.NVIDIA_MODEL ?? "nemotron-3-nano-omni-30b-a3b-reasoning",
  /** Vision model used to read attached images. Verified in the NVIDIA model list. */
  nvidiaVisionModel: process.env.NVIDIA_VISION_MODEL ?? "nvidia/nemotron-3.5-super-vl-120b-a12b",
  /** Comma-separated fallback vision models tried when the primary returns an error. */
  nvidiaVisionFallbackModels: process.env.NVIDIA_VISION_FALLBACK_MODELS ?? "qwen/qwen4-35b-a3b",
  nvidiaMaxTokens: Number(process.env.NVIDIA_MAX_TOKENS ?? 4096),
  nvidiaTimeoutMs: Number(process.env.NVIDIA_TIMEOUT_MS ?? 60_000),
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  groqApiUrl: process.env.GROQ_API_URL ?? "https://api.groq.com/openai/v1",
  groqModel: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
  groqTimeoutMs: Number(process.env.GROQ_TIMEOUT_MS ?? 45_000),
  freebuffAiUrl: process.env.FREEBUFF_AI_URL ?? "",
  freebuffAiKey: process.env.FREEBUFF_AI_KEY ?? "",
  aiDailyTokenLimit: Number(process.env.AI_DAILY_TOKEN_LIMIT ?? 200_000),
  livekitUrl: process.env.LIVEKIT_URL ?? "",
  livekitApiKey: process.env.LIVEKIT_API_KEY ?? "",
  livekitApiSecret: process.env.LIVEKIT_API_SECRET ?? "",
  /**
   * Council seats: the models a council review may use, in two lists.
   * The default is three NVIDIA models and two Groq models, which are five
   * different model families from two providers. A council call uses three
   * seats unless the caller asks for more (`COUNCIL_SEAT_COUNT`).
   *
   * The NVIDIA ids were each answered live on 2026-12-24. `z-ai/glm-5.3-flash`
   * and `moonshotai/kimi-k3.1-pro` were dropped: the first took about a minute
   * per answer, past the seat timeout, and the second timed out.
   */
  councilNvidiaModels:
    process.env.COUNCIL_NVIDIA_MODELS ??
    "nvidia/nemotron-3.5-lightning-30b-a3b,qwen/qwen4-35b-a3b,poolside/laguna-xs-2.1",
  councilGroqModels: process.env.COUNCIL_GROQ_MODELS ?? "openai/gpt-oss-120b,qwen/qwen3.8-27b",
  /** Seats one council call uses by default. Never more than the seat list. */
  councilSeatCount: Number(process.env.COUNCIL_SEAT_COUNT ?? 3),
  /** How long one seat may take before it is given up and replaced. */
  councilSeatTimeoutMs: Number(process.env.COUNCIL_SEAT_TIMEOUT_MS ?? 45_000),
  /**
   * Model a failed seat is retried on. Empty means the main NVIDIA model. It is
   * always sent through the NVIDIA client, so the fallback does not depend on
   * the provider that just failed.
   */
  councilFallbackModel: process.env.COUNCIL_FALLBACK_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
};

export type CouncilProvider = "nvidia" | "groq";

export type CouncilSeat = {
  /** 1-based seat number. */
  seat: number;
  provider: CouncilProvider;
  model: string;
};

function modelList(raw: string): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Build the seat list from the two model lists. Seats are interleaved, NVIDIA
 * first: NVIDIA 1, Groq 1, NVIDIA 2, Groq 2, NVIDIA 3. So the default three
 * seats cover both providers, and a missing provider only costs its own seats.
 * A duplicate provider and model pair is kept once.
 */
export function councilSeatsFrom(nvidiaModels: string, groqModels: string): CouncilSeat[] {
  const nvidia = modelList(nvidiaModels);
  const groq = modelList(groqModels);
  const seen = new Set<string>();
  const ordered: { provider: CouncilProvider; model: string }[] = [];
  const depth = Math.max(nvidia.length, groq.length);
  for (let index = 0; index < depth; index += 1) {
    const round: { provider: CouncilProvider; model: string }[] = [
      { provider: "nvidia", model: nvidia[index] ?? "" },
      { provider: "groq", model: groq[index] ?? "" },
    ];
    for (const entry of round) {
      if (!entry.model) continue;
      const key = `${entry.provider}:${entry.model}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ordered.push(entry);
    }
  }
  return ordered.map((entry, index) => ({ seat: index + 1, ...entry }));
}

/** The configured council seats. Five by default: 3 NVIDIA and 2 Groq. */
export const COUNCIL_SEATS: CouncilSeat[] = councilSeatsFrom(ENV.councilNvidiaModels, ENV.councilGroqModels);
