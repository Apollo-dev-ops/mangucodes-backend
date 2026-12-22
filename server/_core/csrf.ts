import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { parse as parseCookieHeader } from "cookie";
import { currentSessionCookie, getSessionCookieOptions } from "./cookies";
import { recordAuditEvent } from "./auditLog";
import {
  isAllowedRequestOrigin,
  isLoopbackApiHost,
  trustedExpoWebOrigins,
} from "./cors";

/**
 * Double-submit CSRF contract (F-02).
 *
 * A cookie-authenticated write must carry a token that a cross-site page
 * cannot read. The server issues a random token in a JavaScript-readable
 * cookie and stores only its SHA-256 hash on the session row. The client
 * echoes the raw value in `X-CSRF-Token`, and the guard requires the two to
 * match exactly.
 *
 * Summary of the contract:
 * - Canonical cookie in production: `__Host-mangucodes_csrf_token`
 *   (Secure, Path=/, no Domain). `mangucodes_csrf_token` is the local and
 *   legacy name.
 * - Canonical header: `X-CSRF-Token`.
 * - The guard runs for every unsafe method and keeps the older Origin /
 *   Sec-Fetch-Site check. Both checks must pass.
 * - A request with no session cookie is out of scope: no cookie, nothing to
 *   forge. Native clients use a Bearer token and keep no cookie.
 * - A session issued before the token existed has no CSRF cookie. Such a
 *   request is still accepted so a deploy does not sign every user out. This
 *   legacy path expires with the 30-day session lifetime.
 *
 * The full written contract is docs/security/CSRF_CONTRACT.md.
 */
export const CSRF_COOKIE_NAME = "mangucodes_csrf_token";
export const HOST_CSRF_COOKIE_NAME = `__Host-${CSRF_COOKIE_NAME}`;
export const CSRF_HEADER_NAME = "X-CSRF-Token";

/** Canonical names only: the `__Host-` cookie over HTTPS, the base name locally. */
const CSRF_COOKIE_NAMES = [HOST_CSRF_COOKIE_NAME, CSRF_COOKIE_NAME];
const CSRF_HEADER_NAMES = ["x-csrf-token"];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSafeMethod(method: string | undefined): boolean {
  return SAFE_METHODS.has((method ?? "GET").toUpperCase());
}

/** The cookie name this server writes for the current request. */
export function csrfCookieName(req: Request): string {
  return getSessionCookieOptions(req).secure ? HOST_CSRF_COOKIE_NAME : CSRF_COOKIE_NAME;
}

export type CsrfDecision = "allowed" | "rejected";

export type CsrfRejectionReason =
  | "origin_not_allowed"
  | "fetch_metadata_missing"
  | "missing_csrf_token"
  | "csrf_token_mismatch"
  | "csrf_token_unbound";

export type CsrfEvaluation =
  | { allowed: true; reason: "safe_method" | "no_session_cookie" | "origin_trusted" | "fetch_metadata_same_origin" | "legacy_session" }
  | { allowed: false; reason: CsrfRejectionReason };

/** Compare two strings without leaking their contents through timing. */
export function tokensMatch(cookieValue: string, headerValue: string): boolean {
  const left = createHash("sha256").update(cookieValue).digest();
  const right = createHash("sha256").update(headerValue).digest();
  return timingSafeEqual(left, right);
}

/**
 * True when the raw token hashes to the value stored on the session. This binds
 * the token to one session, so a token from another session or an invented
 * cookie/header pair does not pass.
 */
export function csrfTokenMatchesHash(rawToken: string, storedHash: string): boolean {
  const computed = createHash("sha256").update(rawToken).digest("hex");
  const left = Buffer.from(computed, "hex");
  const right = Buffer.from(storedHash, "hex");
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

/**
 * Answers whether the CSRF cookie belongs to the session.
 * `false` rejects, `true` accepts, `null` means no session row or no stored
 * hash (a session from before migration 0011) and leaves the decision to the
 * checks above.
 */
export type CsrfBindingCheck = (rawToken: string, sessionToken: string) => Promise<boolean | null>;

function csrfCookieValue(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie || "");
  for (const name of CSRF_COOKIE_NAMES) {
    const value = cookies[name];
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

function csrfHeaderValues(req: Request): string[] {
  const values: string[] = [];
  for (const name of CSRF_HEADER_NAMES) {
    const value = req.headers[name];
    if (typeof value === "string" && value !== "") values.push(value);
    else if (Array.isArray(value)) values.push(...value.filter((v) => typeof v === "string" && v !== ""));
  }
  return values;
}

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
 * also present. Any page can add that header, so its shape proves nothing. Only
 * a request with no session cookie is out of CSRF scope.
 */
export function evaluateCsrf(
  req: Request,
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
): CsrfEvaluation {
  // Reads cannot change state.
  if (isSafeMethod(req.method)) return { allowed: true, reason: "safe_method" };
  // Nothing to forge: the request has no session cookie to ride on.
  if (!currentSessionCookie(req)) return { allowed: true, reason: "no_session_cookie" };

  const cookieValue = csrfCookieValue(req);
  const headerValues = csrfHeaderValues(req);

  // Origin and Fetch Metadata decide first, so an untrusted origin never
  // reaches the token comparison.
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin !== "") {
    if (!isAllowedRequestOrigin(req, origin, allowedOrigins, localApiRequest)) {
      return { allowed: false, reason: "origin_not_allowed" };
    }
  } else {
    const fetchSite = req.headers["sec-fetch-site"];
    if (fetchSite !== "same-origin" && fetchSite !== "none") {
      return { allowed: false, reason: "fetch_metadata_missing" };
    }
  }

  // A session from before the token existed carries no CSRF cookie. There is
  // nothing to echo, so the origin check above is the only control until that
  // session expires or the user signs in again.
  if (cookieValue === null) return { allowed: true, reason: "legacy_session" };

  if (headerValues.length === 0) return { allowed: false, reason: "missing_csrf_token" };
  const match = headerValues.some((value) => tokensMatch(cookieValue, value));
  if (!match) return { allowed: false, reason: "csrf_token_mismatch" };

  return typeof origin === "string" && origin !== ""
    ? { allowed: true, reason: "origin_trusted" }
    : { allowed: true, reason: "fetch_metadata_same_origin" };
}

export function csrfDecision(
  req: Request,
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
): CsrfDecision {
  return evaluateCsrf(req, allowedOrigins, localApiRequest).allowed ? "allowed" : "rejected";
}

export function createCsrfGuard(
  allowedOrigins: Set<string> = trustedExpoWebOrigins(),
  localApiRequest: (hostname: string) => boolean = isLoopbackApiHost,
  checkBinding?: CsrfBindingCheck,
): RequestHandler {
  return async (req, res, next) => {
    const evaluation = evaluateCsrf(req, allowedOrigins, localApiRequest);
    let bindingFailed = false;
    if (evaluation.allowed && checkBinding && evaluation.reason !== "legacy_session") {
      const sessionToken = currentSessionCookie(req);
      const rawToken = csrfCookieValue(req);
      if (sessionToken && rawToken) {
        bindingFailed = (await checkBinding(rawToken, sessionToken)) === false;
      }
    }
    if (!evaluation.allowed || bindingFailed) {
      const reason = bindingFailed ? "csrf_token_unbound" : (evaluation as { reason: string }).reason;
      void recordAuditEvent({
        eventType: "csrf.rejected",
        outcome: "denied",
        requestId: (req as { requestId?: string }).requestId ?? null,
        metadata: { method: req.method, path: req.path, reason },
      });
      res.status(403).json({ error: "csrf_rejected" });
      return;
    }
    next();
  };
}
