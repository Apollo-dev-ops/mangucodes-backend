/**
 * Read the double-submit CSRF token from the cookie the API server set.
 *
 * The server writes `__Host-mangucodes_csrf_token` over HTTPS and
 * `mangucodes_csrf_token` on plain HTTP (local development). Both are readable
 * by JavaScript on purpose: the client must echo the value in the
 * `X-CSRF-Token` header. See docs/security/CSRF_CONTRACT.md.
 */
export const CSRF_HEADER_NAME = "X-CSRF-Token";

const CSRF_COOKIE_NAMES = ["__Host-mangucodes_csrf_token", "mangucodes_csrf_token"];

function cookieValue(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const entry = part.trim();
    if (!entry.startsWith(prefix)) continue;
    const raw = entry.slice(prefix.length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function readCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  for (const name of CSRF_COOKIE_NAMES) {
    const value = cookieValue(name);
    if (value) return value;
  }
  return null;
}
