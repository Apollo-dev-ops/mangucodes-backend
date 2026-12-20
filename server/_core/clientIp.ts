import { isIP } from "node:net";
import type { Request } from "express";

/**
 * H1: the client address used for IP-based rate-limit keys.
 *
 * Railway's public HTTP edge overwrites `X-Real-IP`, `X-Forwarded-For`,
 * `X-Forwarded-Proto` and `X-Forwarded-Host` on every request, and it replaces
 * what the caller sent. Railway does not publish a stable proxy address range
 * and does not promise a fixed `X-Forwarded-For` hop count, so:
 *
 * - `trust proxy` stays off and `X-Forwarded-For` is never read.
 * - `X-Real-IP` is read only when `TRUST_RAILWAY_EDGE=true` says the public edge
 *   is the only ingress path to this service.
 *
 * A private-network caller (`*.railway.internal`) skips the edge and can send
 * any header. That is why the header is opt-in: if another service shares the
 * environment, leave the flag off and the socket address is used instead.
 */
export function forwardedClientIpTrusted(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TRUST_RAILWAY_EDGE === "true";
}

export type ClientIp = { ip: string; source: "x-real-ip" | "socket" };

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** Accept only a plain IP literal; drop ports, brackets and junk. */
export function normalizeClientIp(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const plain = trimmed.replace(/^\[|\]$/g, "");
  // An IPv4-mapped socket address reads better as plain IPv4, and both forms
  // would otherwise produce two buckets for one client.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(plain);
  if (mapped && isIP(mapped[1]) === 4) return mapped[1];
  if (isIP(plain) !== 0) return plain;
  return null;
}

/** The client address, or the socket address when no trusted header is present. */
export function resolveClientIp(req: Request, env: NodeJS.ProcessEnv = process.env): ClientIp {
  if (forwardedClientIpTrusted(env)) {
    const fromEdge = normalizeClientIp(firstHeaderValue(req.headers?.["x-real-ip"] as string | string[] | undefined));
    if (fromEdge) return { ip: fromEdge, source: "x-real-ip" };
  }
  const socketAddress = req.socket?.remoteAddress;
  const fromSocket = normalizeClientIp(socketAddress);
  if (fromSocket) return { ip: fromSocket, source: "socket" };
  return { ip: socketAddress || "unknown", source: "socket" };
}
