# ManguCodes Security Risk Register

Date: 2026-12-22 (Phase 0 reconciliation)

Evidence: "verified local" means a command in the Phase 0 pass produced the
named result. "Documented production" means a deployment record in
`PHASE_3_RISK_REGISTER.md` / `PHASE_4_HANDOVER.md` names a commit and
deployment id; Phase 0 did not re-run it.

| ID | Risk | Severity | Status |
|---|---|---|---|
| R-01 | Least-privilege DB role | High | RESOLVED |
| R-02 | Session lifecycle (idle expiry, revoke, password-change revocation) | High | RESOLVED |
| R-03 | CSRF protection | Medium | RESOLVED |
| R-04 | Open LiveKit ad-hoc rooms reachable by any authenticated user | Medium | ACCEPTED RISK |
| R-05 | Forge presigned URL expiry controlled by provider | Low | ACCEPTED RISK |
| R-06 | No unified durable audit log table | Medium | RESOLVED |
| R-07 | Backup/restore not verified | High | PARTIALLY CLOSED (logical restore drill proven 2026-12-23; provider backup and PITR not verified — Free plan) |
| R-08 | CI not executed in GitHub | Medium | RESOLVED (app CI green; backend CI added) |
| R-09 | Application not redeployed with security branch | High | RESOLVED (deployments 4637e31b and 1d8e6038) |
| R-10 | Malware scanning deferred (P3-06) | Medium | DEFERRED |
| R-11 | Security alerting no destination | Low | BLOCKED |
| R-12 | channels.slug uniqueness global not per community | Low | ACCEPTED RISK |
| R-13 | storageProxy relies on Forge validation for path traversal | Low | ACCEPTED RISK |
| R-14 | Request IDs not implemented | Low | RESOLVED (production header `X-Request-Id` observed 2026-12-22) |
| R-15 | Account export/deletion not implemented | Medium | OPEN |
| R-16 | Runtime role can UPDATE and DELETE `security_audit_log` rows | Medium | RESOLVED (production, deploy `a11af1ec`) |
| R-17 | Two repositories hold different security source; `mangucodes-app` lacks migrations 0013/0014 and `userScope.ts` | Medium | OPEN |
| R-18 | Migration 0014 (service context) has no recorded production deploy | High | RESOLVED (production read-only, 2026-12-23) |
| R-19 | Migration 0015 (audit-log append-only) not applied in production | Medium | RESOLVED (production, deploy `a11af1ec`) |
| R-20 | `anon` and `authenticated` hold all 7 privileges on all 90 public tables, including TRUNCATE, REFERENCES and TRIGGER | High | BLOCKED — 0016 reviewed and verified locally; not applied, needs approval |
| R-21 | No owner-run retention job for old audit rows | Medium | DEFERRED — design complete, nothing built |
| I-1 | Production `drizzle-kit push` dropped `security_audit_log` and all RLS policies | Critical | REPAIRED — policies and table restored and verified; 12 audit rows lost; remote-host guard added |

## Detail

- R-01: `mangucodes_app` is `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`. Local
  Phase 0: coverage 90/90 tables, 0 without a policy, 10/10 per-user checks.
  Production role switch and parity are documented for deployment `1d8e6038`.
- R-03: double-submit token bound to the session (`sha256(cookie)` equals
  `auth_sessions."csrfTokenHash"`), legacy aliases removed, Origin and
  Fetch Metadata guard kept. `tests/csrf.test.ts` 29 tests pass; production
  rejection records exist for mismatch, missing token, missing origin and
  unbound token.
- R-06/R-16: `security_audit_log` exists (migration 0010) and receives CSRF and
  auth events with request ids. Phase 0 showed the `app_access` policy and the
  grants let the runtime role update or delete rows.
  Migration `0015_security_audit_log_append_only.sql` now replaces that policy
  with `audit_read` (SELECT) and `audit_append` (INSERT), and revokes every
  table privilege before granting `SELECT, INSERT` back. `scripts/audit-log-
  immutability.mjs` runs as `mangucodes_app` and checks the grants, that PUBLIC
  holds nothing, the policies, and that INSERT succeeds while UPDATE, DELETE and
  TRUNCATE fail with `42501`. Local result: 18/18 checks pass on a fresh
  `phase01_rls` database. Negative control: the same script against a database
  with only `0010`-`0014` fails 7 checks, so the check detects the defect.
  Still open: the table owner and any superuser can change rows, so a separate
  owner-run retention job is required. Production has not received `0015`.
- R-07: `BACKUP_POLICY.md` describes the provider backup and restore drill. The
  row-count result comes from a prior report; no backup or restore command was
  run in Phase 0.
- R-08: `mangucodes-app` CI run 51153837353 passed quality and security.
  `mangucodes-backend` now has a workflow that runs the RLS checks; its first
  run is recorded in the Phase 0 report.
- R-14: `createRequestIdMiddleware` validates or generates the id and sets
  `X-Request-Id`. A production `/api/health` response did not include the
  header. Confirm whether the edge strips it, or whether the deployed build
  predates F-04.
- R-17: `mangucodes-app` and `mangucodes-backend` share most source but not all.
  The app has AETHER UI work, dependency upgrades and CI. The backend has the
  security work: migrations 0013/0014, `server/_core/userScope.ts`,
  `scripts/rls-per-user-check.mjs`, CSRF binding, session and service-context
  changes. The app's copies of the server code and security docs are behind.
  Do not overwrite either repository; port the security files deliberately.
- R-19: migration `0015` is committed on `main` (commit `01c658d`) and was
  applied to the production database on 2026-12-22 as the owner role. Before
  and after: 12 audit rows, none changed. Catalog after: policies `audit_read`
  (SELECT) and `audit_append` (INSERT) only; `mangucodes_app` has SELECT and
  INSERT, and no UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER; PUBLIC holds
  nothing. Proof: `scripts/audit-log-immutability.mjs` run on the production
  database with the Railway runtime-role `DATABASE_URL`: 18/18 checks pass,
  exit 0. Backend deployed as `a11af1ec` (SUCCESS, commit `01c658d`);
  `/api/health` 200 and `/api/auth/me` 401 after the deploy.
  Residual: the table owner and superusers can still change rows, so a
  separate owner-run retention job is still required.
- R-18: resolved 2026-12-23. `scripts/verify-migration-0014.mjs` reads the
  production catalog only and reports: `current_user_id()` and
  `is_service_request()` present, PUBLIC has no EXECUTE on either, all 31
  tables listed in 0014 have `owner_access` and none keeps `app_access`;
  script exit 0. The earlier OPEN status came from a missing deploy record, not
  from a missing migration. No migration was applied in this pass.
- R-20: found by a read-only catalog read of production on 2026-12-23.
  `information_schema.table_privileges` shows 630 grants per role, 7 privileges
  on each of 90 tables, for `anon` and `authenticated`. RLS covers SELECT,
  INSERT, UPDATE and DELETE (neither role has a policy), but TRUNCATE ignores
  RLS, and REFERENCES and TRIGGER let a role change how another role's query
  behaves. The app has no Supabase Auth users and never calls PostgREST, so the
  grants are unused attack surface. Fix:
  `drizzle/migrations/0016_revoke_public_api_role_privileges.sql` plus
  `scripts/public-role-privileges.mjs`. Local proof: with the grants seeded the
  check fails 1260 grants (exit 1); after applying 0016 twice the check passes
  (exit 0), the migration is idempotent, and `mangucodes_app` keeps its 360
  grants and reads rows. Production is unchanged and still exposed.
- R-21: `docs/security/AUDIT_LOG_RETENTION_DESIGN.md` defines the policy,
  owner, archive, batched deletion, audit row and failure handling. No job was
  built and nothing was run against production.
