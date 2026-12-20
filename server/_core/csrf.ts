import type { Request, RequestHandler } from "express";
import { currentSessionCookie } from "./cookies";
import {
  isAllowedRequestOrigin,
  isLoopbackApiHost,
  trustedExpoWebOrigins,
} from "./cors";

/**
 * H5: the session cookie is `SameSite=None` in production because the hosted
 * Expo preview embeds the app on a different host, so the browser cannot be
 * relied on to withhold the cookie from a cross-site page. A CORS answer only
 * hides the response; it does not stop the request. This guard stops the
 * request itself for every cookie-authenticated write.
 *
 * A write is accepted only when the browser gives one of two signals:
 * - an `Origin` the API already trusts (the same allow-list as CORS), or
 * - `Sec-Fetch-Site: same-origin` / `none` when no `Origin` is sent.
 *
 * `Sec-Fetch-Site: same-site` is refused: a sibling host is still another
 * origin, and only the allow-list may vouch for one.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSafeMethod(method: string | undefined): boolean {
  return SAFE_METHODS.has((method ?? "GET").toUpperCase());
}

/** Native clients send a Bearer token and keep no cookie, so CSRF cannot apply. */
export function usesBearerToken(req: Request): boolean {
  const header = req.headers.authorization;
  return typeof header === "string" && /^Bearer\s+\S/i.test(header);
}

export type CsrfDecision = "allowed" | "rejected";

export function csrfDecision(
  req: Request,
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
): CsrfDecision {
  // Reads cannot change state, and a Bearer request carries no ambient cookie.
  if (isSafeMethod(req.method)) return "allowed";
  if (usesBearerToken(req)) return "allowed";
  // Nothing to forge: the request has no session cookie to ride on.
  if (!currentSessionCookie(req)) return "allowed";

  const origin = req.headers.origin;
  if (typeof origin === "string" && origin !== "") {
    return isAllowedRequestOrigin(req, origin, allowedOrigins, localApiRequest)
      ? "allowed"
      : "rejected";
  }

  const fetchSite = req.headers["sec-fetch-site"];
  const sameOriginFetch = fetchSite === "same-origin" || fetchSite === "none";
  return sameOriginFetch ? "allowed" : "rejected";
}

export function createCsrfGuard(
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
): RequestHandler {
  return (req, res, next) => {
    if (csrfDecision(req, allowedOrigins, localApiRequest) === "rejected") {
      res.status(403).json({ error: "csrf_rejected" });
      return;
    }
    next();
  };
}
