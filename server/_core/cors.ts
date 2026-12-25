import type { RequestHandler } from "express";
import { BlockList, isIP } from "node:net";

const LOOPBACK_IPS = new BlockList();
LOOPBACK_IPS.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK_IPS.addAddress("::1", "ipv6");
LOOPBACK_IPS.addSubnet("::ffff:127.0.0.0", 104, "ipv6");

function configuredOrigin(name: "EXPO_PACKAGER_PROXY_URL" | "EXPO_WEB_PREVIEW_URL"): string | null {
  const value = process.env[name];
  if (!value) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value
      ? value
      : null;
  } catch {
    return null;
  }
}

function pairedPreviewOrigin(packagerOrigin: string): string | null {
  const url = new URL(packagerOrigin);
  const previewHostname = url.hostname.replace(/^8081-/, "8328-");
  if (previewHostname === url.hostname) return null;
  url.hostname = previewHostname;
  return url.origin;
}

export function trustedExpoWebOrigins(): Set<string> {
  const origins = new Set<string>();
  const packager = configuredOrigin("EXPO_PACKAGER_PROXY_URL");
  const preview = configuredOrigin("EXPO_WEB_PREVIEW_URL");
  // Loopback origins are request-local below. Never put one in this process-wide set: the
  // same starter can also be reached through a remote API host.
  for (const configured of [packager, preview]) {
    if (configured && !originHasLoopbackHostname(configured)) origins.add(configured);
  }
  // Backward-compatible production fallback while every runtime starts injecting the explicit
  // 8328 origin. Localhost cannot use hostname prefix derivation and is handled only by exact env.
  if (packager && !originHasLoopbackHostname(packager)) {
    const paired = pairedPreviewOrigin(packager);
    if (paired) origins.add(paired);
  }
  return origins;
}

export function isLoopbackApiHost(hostname: string): boolean {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (normalized === "localhost" || normalized.endsWith(".localhost")) {
    return true;
  }
  const family = isIP(normalized);
  if (family === 0) return false;
  return LOOPBACK_IPS.check(normalized, family === 4 ? "ipv4" : "ipv6");
}

function originHasLoopbackHostname(origin: string): boolean {
  try {
    return isLoopbackApiHost(new URL(origin).hostname);
  } catch {
    return false;
  }
}

function firstHeaderValue(headers: Record<string, unknown>, name: string): string | null {
  const raw = headers[name];
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first !== "string") return null;
  const value = first.split(",")[0].trim().toLowerCase();
  return value === "" ? null : value;
}

/**
 * Production serves the exported web app from this same Express process, so the
 * page and the API share one host. A browser that posts from that page sends
 * the page's own `Origin` (or none). Host equality accepts it without a fixed
 * URL in an environment variable.
 *
 * This is safe against cross-site writes: a page on another site cannot set the
 * `Host` request header, and it always sends its own origin, which does not
 * match. Express reads `Host` from the socket request, so only a direct client
 * can forge it, and a direct client is not a browser CSRF source.
 */
export function isSameOriginRequest(
  req: { headers: Record<string, unknown> },
  origin: string,
): boolean {
  // The public edge is the only path to this service, and it rewrites `Host` for
  // the internal hop. `X-Forwarded-Host` keeps the name the browser used, so it
  // is read first. A browser cannot set either header itself.
  const host =
    firstHeaderValue(req.headers, "x-forwarded-host") ?? firstHeaderValue(req.headers, "host");
  if (!host) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    return url.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

// Hosted preview pages get a new random hostname on every start, so an exact URL cannot
// stay current. The preview proxy does not forward the public hostname, but the browser
// labels a call from the app page itself as "same-origin". A page from another project's
// preview is a different origin on the same site, so it sends "same-site" and is rejected.
const PREVIEW_ORIGIN_DOMAINS = ["freebuff.site", "agent37.app"];

function isTrustedPreviewOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:") return false;
    const hostname = url.hostname.toLowerCase();
    return PREVIEW_ORIGIN_DOMAINS.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

function configuredLocalExpoWebOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const name of ["EXPO_PACKAGER_PROXY_URL", "EXPO_WEB_PREVIEW_URL"] as const) {
    const origin = configuredOrigin(name);
    if (!origin) continue;
    const url = new URL(origin);
    if (url.protocol === "http:" && isLoopbackApiHost(url.hostname)) origins.add(origin);
  }
  return origins;
}

/**
 * One allow-list decision, shared by CORS and the CSRF guard (H5). Keeping it in
 * one place means a change to what the API trusts cannot be applied to only one
 * of the two checks.
 */
export function isAllowedRequestOrigin(
  req: { hostname?: string; headers: Record<string, unknown> },
  origin: string,
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = (hostname: string) => isLoopbackApiHost(hostname),
): boolean {
  const hostname = req.hostname ?? "";
  const loopbackOrigin = originHasLoopbackHostname(origin);
  const allowedLocalOrigin =
    localApiRequest(hostname) && configuredLocalExpoWebOrigins().has(origin);
  const allowedConfiguredOrigin = !loopbackOrigin && allowedOrigins.has(origin);
  const allowedPreviewOrigin =
    req.headers["sec-fetch-site"] === "same-origin" && isTrustedPreviewOrigin(origin);
  const allowedSameOrigin = isSameOriginRequest(req, origin);
  return allowedConfiguredOrigin || allowedLocalOrigin || allowedPreviewOrigin || allowedSameOrigin;
}

export function createCorsMiddleware(
  allowedOrigins = trustedExpoWebOrigins(),
  localApiRequest = (hostname: string) => isLoopbackApiHost(hostname),
): RequestHandler {
  return (req, res, next) => {
    const origin = req.headers.origin;
    res.vary("Origin");

    // Native Expo requests do not carry Origin and authenticate with a Bearer token.
    if (!origin) {
      next();
      return;
    }
    if (!isAllowedRequestOrigin(req, origin, allowedOrigins, localApiRequest)) {
      res.status(403).json({ error: "origin_not_allowed" });
      return;
    }

    res.header("Access-Control-Allow-Origin", origin);
    res.header(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    );
    // X-CSRF-Token must be listed, or a browser blocks the preflighted
    // cross-origin write before the CSRF guard ever sees it (F-02).
    res.header(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept, Authorization, X-Requested-With, X-CSRF-Token",
    );
    res.header("Access-Control-Allow-Credentials", "true");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  };
}
