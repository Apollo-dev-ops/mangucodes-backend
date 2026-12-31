# ManguCodes Security Risk Register

Updated: 2026-12-30. Current detailed evidence is in
`PHASE_3_CLOSURE_CHECKLIST.md`, `PHASE_3_5_CLOSURE_REGISTER.md` and
`PHASE_4_JOURNEY_ACCEPTANCE.md` §8.

| ID | Risk | Severity | Status |
|---|---|---|---|
| R-01 | Least-privilege DB role not implemented; runtime uses BYPASSRLS | High | RESOLVED (runtime role `mangucodes_app`, migration `0012`; local verified. R-20 public-role revoke still pending production approval) |
| R-02 | Session lifecycle implemented (idle expiry, revoke, password-change revocation) | High | RESOLVED |
| R-03 | No double-submit CSRF token (origin guard only) | Medium | RESOLVED (migration `0011`, `tests/csrf.test.ts`) |
| R-04 | Open LiveKit ad-hoc rooms reachable by any authenticated user | Medium | ACCEPTED RISK |
| R-05 | Forge presigned URL expiry controlled by provider | Low | ACCEPTED RISK (application files now use Cloudflare R2 with a fixed signed-URL TTL) |
| R-06 | No unified durable audit log table | Medium | RESOLVED (migration `0010`, append-only `0015`) |
| R-07 | Backup/restore not verified | High | PARTIAL — logical restore drill passed (90/90 tables, 0 mismatches); provider PITR/restore point not available on the free plan |
| R-08 | CI not executed in GitHub | Medium | RESOLVED (workflow runs, quality job green) |
| R-09 | Application not redeployed with security branch | High | PARTIAL — current production serves the backend; local changes after the last deploy are not deployed |
| R-10 | Malware scanning deferred (P3-06) | Medium | DEFERRED (opt-in scanner; quarantine and admin review active) |
| R-11 | Security alerting no destination | Low | BLOCKED — owner must choose a destination |
| R-12 | `channels.slug` uniqueness global not per community | Low | ACCEPTED RISK |
| R-13 | `storageProxy` relies on Forge validation for path traversal | Low | RESOLVED — public allowlist `avatars/` and `generated/` only; storage proxy test guards it |
| R-14 | Request IDs not implemented | Low | RESOLVED (`X-Request-Id`, `tests/request-id.test.ts`) |
| R-15 | Account export/deletion not implemented | Medium | RESOLVED — `account.exportData` and `account.deleteAccount`, tests pass |
| R-17 | Two repositories hold different security source | Medium | RESOLVED — app repository retired at `cfee958`; backend is the single source |
| R-20 | `anon`/`authenticated` hold privileges on public tables | High | BLOCKED — migration `0016` prepared; production application needs owner approval after confirming no external client uses the anon key |
| R-21 | No owner-run retention job for old audit rows | Medium | RESOLVED (local) — owner-only dry-run/apply job and tests; no production run yet |

## Notes

- No production data or configuration was changed in the 2026-12-30 round.
- Judge0 free trial (`ce.judge0.com`) submissions are down (HTTP 502). The judge
  now uses the free OnlineCompiler.io guest API with no key, or the
  OnlineCompiler.io Judge0 API when `ONLINECOMPILER_API_KEY` is set.
- Supabase Realtime is supported on the free tier but is not used for private
  messages: there is no Supabase Auth user, so Realtime RLS cannot enforce
  ManguCodes conversation membership. The production `supabase_realtime`
  publication has 0 tables; the app uses the authorised poll.
- Cloudflare R2 application upload, signed download and delete were verified
  live with a temporary test object, which was deleted.
- GitHub OAuth app credentials and callback were accepted by GitHub in a live
  token probe. A full user authorization and App installation need a human
  GitHub login and remain unverified.
