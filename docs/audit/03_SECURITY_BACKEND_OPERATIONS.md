# Security, backend, integration and operations assessment

All database figures were read with a **read-only** connection on 2026-12-24.
No write, migration, grant change or credential change was made.

## 1. Database state (production, read-only)

| Check | Result |
| --- | --- |
| Public tables | 92 |
| Tables with RLS enabled | 92 |
| Tables without RLS | 0 |
| Policies | 93 |
| Tables with FORCE RLS | 0 |
| `anon` table grants | 0 |
| `authenticated` table grants | 0 |
| `mangucodes_app` | `rolsuper=false`, `rolbypassrls=false` |
| `security_audit_log` grants | app role: `SELECT, INSERT`; `postgres` and `service_role`: all, including `TRUNCATE` |
| Migration tracking table | not found in the database (`drizzle.__drizzle_migrations` does not exist) |

What this proves: migration `0016` (revoke the public API role privileges) has
been applied in production. The document `PHASE_3_5_CLOSURE_REGISTER.md` still
records R-20 as BLOCKED, so that document is out of date.

What this does not prove: that every migration `0001`–`0017` is applied, because
there is no readable migration record. The columns and tables used by the app
were reachable in the read checks, but a full column-by-column parity check was
not done.

`service_role` keeps full privileges on every table. It bypasses RLS. The app
does not use it, but any key leak of that role is a full-database compromise.

## 2. Vulnerability register

| ID | Description | Component | Severity | Evidence | Impact | Remediation | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V-01 | Production origin is not in the CORS allowlist. Every browser request that carries `Origin` is refused | `server/_core/cors.ts`, Railway env | High (availability) | Browser `POST /api/auth/login → 403`; `curl -H "Origin: <app>"` → `origin_not_allowed`; 10 font faces 403; no origin variable set on Railway | No web user can sign in, sign up, post, message or upload. Fonts and icons missing | Set the public origin in the supported env variable or add an explicit allowlist entry | Browser sign-in returns 401/400 for wrong credentials, not 403; fonts 200 |
| V-02 | `service_role` has full DML and `TRUNCATE` on all 92 tables and bypasses RLS | Supabase roles | Medium | Role and grant read | A leak of that key is total data loss and exfiltration | Revoke unused privileges from `service_role`, or keep the key out of every environment | Grant read shows only what is needed |
| V-03 | No second factor for administrators, no step-up, no session rotation, no compromised-account handling | Auth | Medium | No code for MFA, step-up or rotation | A stolen admin session is enough to act as admin until expiry | Build MFA and step-up, rotate on privilege change | Tests plus a real admin journey |
| V-04 | No malware scan; every upload waits in a human quarantine | Attachments | Medium (owner-deferred) | No scanner code; `status: quarantined` flow | A malicious file is stopped only if an admin looks | Add a scanner or accept the risk in writing | Upload an EICAR test file in staging |
| V-05 | No error tracking and no alert destination | Operations | Medium | No Sentry or equivalent; R-11 open | Failures are silent until a user reports them | Add error tracking and one alert channel | A forced failure produces one alert |
| V-06 | Audit coverage is thin: only auth and CSRF events are written | `auditLog.ts` | Medium | Only `auth.*` and `csrf.rejected` events found | Moderation and role changes cannot be reconstructed | Call `recordAuditEvent` from admin, moderation and role actions | Query the table after each action |
| V-07 | No export or deletion for a member's data | Account | Medium (legal) | No endpoint | Data-protection requests cannot be met | Build both with audit rows | Endpoint plus test plus one run |
| V-08 | External judge receives full source, no local sandbox | Judge0 | Low–Medium | `server/judge.ts` posts to `ce.judge0.com` | Isolation depends on the provider | Accept, or add a sandbox | Provider statement and a resource test |
| V-09 | Admin storage status exposes the last 6 characters of the access key id | `server/storage/client.ts` | Low | `accessKeyId.slice(-6)` in the fingerprint | Key **id** is not a secret; no secret is shown | Keep, or show a fixed label | Review of the status payload |
| V-10 | Any request without `Origin` skips the CORS check | `cors.ts` by design | Low | Code | A non-browser client is not blocked by CORS; this is expected and is not an auth control | None; keep auth as the control | Not a defect, recorded for clarity |

Not found: SQL injection (Drizzle parameterises every query; the one raw insert
in `auditLog.ts` uses parameters), secrets in client bundles or tRPC responses,
private attachment access without approval, missing membership checks on
conversation reads (the checks are present and tested).

## 3. Authentication and sessions

`POST /api/auth/login` is the only entry that matters and it is blocked today by
V-01. The code path behind it: Firebase verifies the credential, the server
writes `auth_sessions` with a hashed CSRF token, sets an HttpOnly Secure
SameSite=Lax cookie, and the session has a 7-day idle and 30-day absolute
limit. Logout, logout-all and password change revoke rows. These paths have
tests (`api.session.test.ts`, `auth.logout.test.ts`, `csrf.test.ts`) that pass in
CI. They are **not** verified through a browser here, because sign-in fails.

Google sign-in: server helper exists; there is no button or AuthSession flow in
`app/welcome.tsx` in either repository. Recorded as missing UI.

## 4. Storage

Two buckets with separate credentials, two adapters, a shared policy layer. The
primary adapter writes only `attachments/`, `avatars/`, `generated/`. The
recovery bucket is closed to the primary key; the isolation probe prints PASS
for control, list, head, write, read and delete. The public proxy now serves
only `avatars/` and `generated/`; every other key returns 404 before any signed
URL is minted. Private attachments go through `attachments.download`, which
checks approval and target access, then signs a short-lived URL.

Cost guards exist: per-request budget, rate limit, class B budget and size
limits, with tests in `tests/storage-cost-protection.test.ts`. The `/manus-storage`
proxy also carries an IP rate limit.

## 5. Integrations

| Integration | Auth | Live state | Frontend control | Error handling | Verdict |
| --- | --- | --- | --- | --- | --- |
| Firebase Auth | Web API key | Configured | Yes | Generic messages | Works, blocked by V-01 on web |
| NVIDIA NIM | Bearer key | **Verified live today** (3 models answered) | Admin council | Retries, safe messages | Working |
| Groq | Bearer key | **Verified live today** (2 models answered) | Admin council | Retries with `retry-after` | Working |
| Cloudflare R2 | Two key pairs | Verified earlier today | Admin status only | Typed errors | Working |
| GitHub App | App id, secret, private key | Configured, no live run here | Developer screen | Typed errors, redaction | Partial |
| Discord | OAuth + webhook | Configured; no `DISCORD_BOT_TOKEN` | Admin bridges | Queue with attempts | Outbound only |
| LiveKit | URL, key, secret | Configured | `/live` | Token errors | Unverified |
| Judge0 CE | Public service | Reachable | Practice screen | Verdict mapping | Unverified live |
| Freebuff AI (bots) | `FREEBUFF_AI_*` | **Not set** | none | — | Dark |
| Slack | — | — | — | — | Not implemented |
| Healthchecks.io | Ping URL | Configured for recovery | admin status | — | Unverified |

## 6. Role model and role journeys

Roles found in code: platform `user` and `admin`; community
`owner/admin/moderator/mentor/contributor/member/guest`; staff role `mentor`;
bots with scopes (`admin.delete_community`, `admin.change_roles`,
`admin.read_private_dms`).

| Role | Journey | Status | Reason |
| --- | --- | --- | --- |
| Guest | Browse, search, library, legal, login screen | **Tested** | 22 routes, 3 viewports, console and network captured |
| Member | Sign in, post, message, upload, follow, settings | **Not tested** | Sign-in blocked (V-01); production writes not allowed |
| Learner | Progress, submissions, results | **Not tested** | same |
| Creator/mentor | Course build, submit, publish, upload | **Not tested** | same |
| Moderator | Reports, actions, audit view | **Source only** | admin-only server checks seen |
| Community owner | Roles, membership, ownership rules | **Source only** | ownership guard seen, not exercised |
| Platform admin | Council, moderation, storage status, integrations | **Source and probe only** | `council.status` returns FORBIDDEN without admin session, as designed |
| Bot | Token auth, scopes, event queue | **CI only** | `tests/bots.test.ts` passes |

A role journey cannot be called tested because its dashboard opens, and none of
these journeys was opened at all. This is the largest evidence gap in the audit.

## 7. Reliability and performance

Measured from this VM, one request each:

| Endpoint | Status | Time |
| --- | --- | --- |
| `/api/health` | 200 | 0.11 s |
| `/api/ready` | 200 | 0.26 s |
| `/api/trpc/contests.list` | 200 | 1.11 s |
| `/community` (HTML) | 200 | 0.09 s |
| `/courses` (HTML) | 200 | 0.13 s |

No load test, no slow-network test, no failure injection. `contests.list` at
1.11 s is the only outlier and may be a cold start; it needs a second
measurement before it is called a query problem.

Failure behaviour seen: a refused login produced a safe message and no exposed
detail. The 403 on fonts degrades silently to fallback system fonts, so most
users would notice only that the app looks wrong.

## 8. Deployment and operations

| Item | State |
| --- | --- |
| Railway deploy | Reproducible from `main`; latest SUCCESS at `2132a69` |
| CI | Red on `main` (1 failing test of 497) |
| Rollback | No written procedure; Railway can redeploy a previous build manually |
| Backups | Recovery bucket, runbook and a restore drill exist; no export workflow in the repo; provider schedule and PITR not confirmed |
| Monitoring | Health endpoints only; no error tracking, no alert channel |
| Logs | Structured warnings for AI, storage proxy and workers; no request log retention plan |
| Secrets | Server-side only; no secret found in a client bundle; the workspace `.env` holds an **owner** database credential, which should not be used for routine work |

## 9. What could not be verified, and what would resolve it

1. Any signed-in journey. Needs V-01 fixed and one synthetic account per role.
2. Native Android/iOS behaviour. Needs a device or emulator build.
3. Backup schedule and PITR. Needs a Supabase access token or plan change.
4. Migration parity for `0001`–`0017`. Needs a readable migration record or an
   owner-run schema diff against the repo.
5. Push notifications, Slack, account export/deletion. They do not exist; no
   test can verify them.
6. The uploaded historical register. It is not in this workspace.
