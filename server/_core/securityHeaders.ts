import type { RequestHandler } from "express";

/**
 * Baseline response headers. They cost nothing and stop the common browser
 * mistakes: guessing a content type, framing the app, and leaking the full URL.
 * The Content-Security-Policy stays out of the way of the Expo web build, which
 * uses inline styles and its own bundle; only the frame rule is added here.
 */
export function createSecurityHeaders(secure: boolean): RequestHandler {
  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    if (secure) res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    next();
  };
}
