/**
 * M7: seeding is a development and preview convenience. Production turns it on
 * only for the exact value `SEED_ON_START=true`. A value such as `1`, `yes` or
 * an empty string never seeds production demo content.
 */
export function shouldSeed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SEED_ON_START === "true") return true;
  if (env.SEED_ON_START === "false") return false;
  return env.NODE_ENV !== "production";
}

/**
 * H1: hop chains are never trusted. Express `trust proxy` stays off because
 * Railway does not promise a fixed hop count or a stable proxy range; the
 * client address comes from `X-Real-IP` through `resolveClientIp` instead.
 */
export function trustProxySetting(): boolean {
  return false;
}

/** True when production runs behind the Railway edge without the opt-in flag. */
export function warnsAboutUntrustedEdge(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production" && env.TRUST_RAILWAY_EDGE !== "true";
}
