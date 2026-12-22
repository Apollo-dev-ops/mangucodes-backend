# CSRF token contract (F-02)

Date: 2026-12-22

## Purpose

The session cookie is `SameSite=None` in production because the hosted Expo web
preview embeds the app on a sibling host. A cross-site page can therefore make a
browser send the session cookie with a write. Two checks stop that request:

1. the origin check (trusted `Origin`, or `Sec-Fetch-Site: same-origin` / `none`),
2. a double-submit token that a cross-site page cannot read.

Both checks must pass. This document is the contract between the server and the
client.

## Names and lifetimes

| Item | Name | Notes |
| --- | --- | --- |
| CSRF cookie, HTTPS | `__Host-mangucodes_csrf_token` | `Secure`, `Path=/`, no `Domain`, readable by JavaScript |
| CSRF cookie, local HTTP | `mangucodes_csrf_token` | Same attributes, but not `Secure` |
| Legacy cookie names still read | `csrf_token`, `XSRF-TOKEN`, `_csrf` | Accepted for compatibility, never written |
| Header | `X-CSRF-Token` | Client echoes the raw cookie value |
| Legacy header names still read | `X-XSRF-Token`, `X-CSRFToken` | Accepted, never sent by our clients |

- The raw token is 32 random bytes, base64url encoded.
- The server stores only `sha256(raw)` in `auth_sessions."csrfTokenHash"`
  (migration 0011). The raw value is never logged and never stored.
- The token lives as long as the session: 30 days absolute, 7 days idle.
- Sign-out and password change clear every cookie name above.

## When the guard runs

The guard is mounted on the whole app before body parsing. For each request:

| Request | Result |
| --- | --- |
| `GET`, `HEAD`, `OPTIONS` | Allowed. Reads cannot change state. |
| Unsafe method, no session cookie | Allowed. Nothing to forge; native clients use a Bearer token and keep no cookie. |
| Unsafe method, session cookie, no CSRF cookie | Allowed with `reason: legacy_session`. See "Known gaps". |
| Unsafe method, session cookie, CSRF cookie, untrusted origin | Refused: `origin_not_allowed`. |
| Unsafe method, session cookie, CSRF cookie, no origin signal | Refused: `fetch_metadata_missing`. |
| Unsafe method, session cookie, CSRF cookie, no header | Refused: `missing_csrf_token`. |
| Unsafe method, session cookie, CSRF cookie, different header | Refused: `csrf_token_mismatch`. |
| Unsafe method, session cookie, CSRF cookie, equal header, trusted origin or same-origin fetch | Allowed. |

A refused request gets HTTP 403 with `{"error":"csrf_rejected"}` and writes one
`security_audit_log` row: `eventType = csrf.rejected`, `outcome = denied`,
`metadata = { method, path, reason }`.

Token comparison uses SHA-256 digests and `crypto.timingSafeEqual`, so the
comparison time does not depend on the number of equal bytes.

## Client duties

Web:

- Read the cookie on each write, because the value changes with each sign-in.
  `lib/_core/csrfToken.ts` does this for both `lib/trpc.ts` and
  `lib/_core/api.ts`.
- Send `X-CSRF-Token` on every request. Sending it on reads too is harmless.

Native:

- Keep the Bearer token and send no cookies. The guard then treats the request
  as out of scope.

The CORS preflight answer lists `X-CSRF-Token` in
`Access-Control-Allow-Headers`. Without that entry a browser blocks the
preflighted write before the guard runs. This was a defect and is fixed.

## Known gaps

1. **Token not yet verified against the stored hash.** The guard compares the
   cookie with the header, and the stored hash is written but not read. Adding a
   database read per write was out of scope for this pass. The cookie/header
   match already stops the cross-site case, because an attacker cannot read the
   cookie. A follow-up should check `sha256(header) == csrfTokenHash` for the
   current session, which binds the token to one session.
2. **Legacy path.** A session created before migration 0011 has no CSRF cookie,
   so the origin check is its only control. The path ends when those sessions
   expire (30 days) or the user signs in again.
3. **Other cookie names accepted.** `csrf_token`, `XSRF-TOKEN` and `_csrf` are
   still read. Remove them once no client relies on them.
4. **No token rotation inside a session.** The token is replaced only at the
   next sign-in.

## Tests

`tests/csrf.test.ts` covers the origin check, the double-submit cases
(match, mismatch, missing header, foreign origin, no origin signal), the
`__Host-` cookie name, the legacy path and the CORS header list. 25 tests pass.
