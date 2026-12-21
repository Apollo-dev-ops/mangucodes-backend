import type { Request, RequestHandler } from "express";
import { currentSessionCookie } from "./cookies";
import { recordAuditEvent } from "./auditLog";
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
 *
 * An `Authorization` header does not skip the check when the session cookie is
 * also present. Any page can add that header, so its shape proves nothing. Only a
 * request with no session cookie is out of CSRF scope.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSafeMethod(method: string | undefined): boolean {
  return SAFE_METHODS.has((method ?? "GET").toUpperCase());
}

export type CsrfDecision = "allowed" | "rejected";

export function csrfDecision(
  req: Request,
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
): CsrfDecision {
  // Reads cannot change state.
  if (isSafeMethod(req.method)) return "allowed";
  // Nothing to forge: the request has no session cookie to ride on. Native
  // clients send a Bearer token and keep no cookie, so they land here too.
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
      void recordAuditEvent({
        eventType: "csrf.rejected",
        outcome: "denied",
        requestId: (req as { requestId?: string }).requestId ?? null,
        metadata: { method: req.method, path: req.path },
      });
      res.status(403).json({ error: "csrf_rejected" });
      return;
    }
    next();
  };
}
