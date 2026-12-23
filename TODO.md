# ManguCodes delivery tracker

## Phase 0 production-readiness (2026-12-22)

- [x] Compare `main` of `mangucodes-app` and `mangucodes-backend`; record the
  shared files and the differences. The backend holds the security source; the
  app holds AETHER UI work, dependency upgrades and its CI.
- [x] Identify missing migrations: the app has `0001`-`0012`; the backend also
  has `0013_rls_per_user_policies.sql` and `0014_rls_service_context.sql`.
- [x] Identify missing security modules in the app: `server/_core/userScope.ts`
  and `scripts/rls-per-user-check.mjs`, plus the CSRF session binding and
  pool-guard changes in `server/`.
- [x] Verify RLS locally on an isolated PostgreSQL cluster: 90/90 tables
  covered, 31 owner policies, 10/10 per-user checks, 4/4 tRPC RLS tests.
- [x] Add a backend CI workflow: typecheck, lint, schema, security migrations,
  seed, RLS coverage, per-user RLS, full tests, build. Two database URLs: an
  owner URL for fixtures and `APP_DATABASE_URL` for the runtime role.
- [x] Make `scripts/rls-coverage.mjs` fail when the runtime role has BYPASSRLS
  or is superuser.
- [x] Reconcile the security docs with the evidence (see the risk register).
- [x] CI evidence: backend run `51177641701` on `180f496` passed every step,
  including schema, migrations `0010`-`0015`, seed, RLS coverage, per-user RLS,
  audit-log immutability, 435 tests and build. App run `51177637356` on `8a00c63` passed quality and
  security (428 tests, dependency audit, secret scan).
- [x] Confirm migration `0014` in production (R-18, closed 2026-12-23).
  `scripts/verify-migration-0014.mjs` reads the catalog only: both helpers
  present, no PUBLIC EXECUTE, 31/31 tables with `owner_access`, exit 0. No
  migration was applied.
- [x] Narrow `security_audit_log` to `SELECT, INSERT` for the runtime role
  (R-16): migration `0015_security_audit_log_append_only.sql`,
  `scripts/audit-log-immutability.mjs` (18/18 checks as `mangucodes_app`) and
  `tests/audit-log-immutability.test.ts` (4/4). The new CI step runs the script
  after the migration list.
- [x] Apply migration `0015` in production and record the deploy (R-19).
  Applied 2026-12-22 as the owner role; backend deployment `a11af1ec` (SUCCESS,
  commit `01c658d`); `scripts/audit-log-immutability.mjs` as `mangucodes_app`
  18/18 pass, exit 0; audit rows 12 before and after.
- [ ] Port the security files to `mangucodes-app`, or decide that the app is
  not a deployment source (R-17).
- [ ] Malware scanning (P3-06) stays deferred by owner decision.

## Completed baseline and Phase 3 evidence

- [x] Existing app audit, route inventory and architecture review completed.
- [x] Additive offline-entitlement schema/procedure work from the prior Phase 3 scope is implemented and documented; no new migration is required for the AETHER pass.
- [x] Firebase email/password error normalization and project-key verification completed without exposing credentials.
- [x] Existing design-system infrastructure, persisted System/Light/Dark preference, responsive shell and shared component kit are in place.
- [x] Prior baseline checks passed: `pnpm check`, `pnpm lint`, `pnpm test` (46 tests across 6 files), and `pnpm build`.
- [x] Google sign-in remains intentionally deferred and unchanged.

## AETHER implementation

### Foundation

- [x] Replace the legacy SOFT FORM palette with canonical AETHER semantic light/dark tokens while preserving compatibility aliases consumed by existing routes.
- [x] Centralize spacing `4, 8, 13, 21, 34, 55, 89`, radii, elevation, typography roles, pillar accents and reduced-motion-safe transition constants.
- [x] Load Space Grotesk locally and assign it only to display/headline roles; retain Inter for body/interface and JetBrains Mono for technical metadata.
- [x] Correct root theme-scheme handling, set native appearance to automatic, and keep native/web theme variables synchronized.

### Shared component hardening

- [x] Update `components/kit.tsx` to use semantic AETHER tokens, opaque fallbacks and restrained surface depth.
- [x] Ensure shared icon-only controls, buttons, chips, segmented controls, fields and section actions expose labels/roles/states and meet the 44x44 minimum touch target; high-traffic header controls were also hardened.
- [x] Preserve explicit disabled, loading, error, empty, selected and pressed states without placeholder interactions.

### High-traffic screens and navigation

- [ ] Migrate Home, Learn, Practice, Connect and Profile shells to the shared AETHER primitives without changing route URLs, APIs, authentication or data behavior.
- [ ] Preserve the existing five-tab route structure and deep links; use accessible AETHER labels and expose Build, Compete, Reflect and Improve through the existing Explore destinations before adding routes.
- [ ] Verify light/dark rendering, responsive gutters, keyboard/focus behavior and no horizontal overflow at 360, 390, 768, 1024 and 1440px.

### Accessibility, performance and validation

- [x] Add reduced-motion behavior using platform accessibility settings without introducing a new dependency; root navigation and shared primitive press scaling now respect the setting.
- [x] Run `pnpm check`, `pnpm lint`, focused tests, full `pnpm test`, and `pnpm build` after the implementation checkpoint; final result is 46 passing tests across 6 files.
- [x] Perform an independent QA/security audit with an issue register; no new Critical or High AETHER issues remain in the static checkpoint, and unverified device/browser coverage is recorded below.
- [ ] Do not apply database migrations, deploy, submit store builds or change native release configuration during this design-system task.

## Known limitations after static checkpoint

- Real device/browser visual verification is still required at 360, 390, 768, 1024 and 1440px, including keyboard focus, screen-reader output, native status bars, splash transitions, deep links and light/dark/System theme changes.
- The full route-by-route AETHER visual migration is intentionally not marked complete; the foundation and high-traffic shell changes landed without renaming routes or changing APIs.

## Expanded Phase 3–5 (2026-12-23)

- [x] Separate liveness from readiness: `/api/ready` (DB check, 503 on failure).
- [x] Background workers: one run in flight, counted failures, throttled logs.
- [x] Pool: `statement_timeout` 30 s and `application_name`.
- [x] Close R-18 with a read-only production check.
- [x] Audit-log retention design (no implementation, no production run).
- [ ] R-20 (High): apply `0016_revoke_public_api_role_privileges.sql` in
  production after approval; then run `scripts/public-role-privileges.mjs`.
- [ ] Deploy this branch and verify `/api/ready`, the worker log line and the
  pool settings in production.
- [ ] R-07 (High): prove a restore, or move to Supabase Pro for PITR.
- [ ] P5 accessibility: add a heading role to each remaining screen title, then
  re-render and retest.
- [ ] Phase 4 gap: end-to-end journey tests for practice, projects, events and
  support.
