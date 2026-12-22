# ManguCodes Mobile — Launch Audit

**Audit date:** 11 December 2026
**Scope:** Source import, humanization pass, Expo build repair, categorized book-library import, Phase 2 legal/private-library integration, Phase 3 offline entitlements, AETHER design-system foundation, managed runtime verification, independent QA/security review, and the Phase 0 production-readiness reconciliation (2026-12-22).

## Phase 0 reconciliation (2026-12-22)

- This document is the launch view of the product. The security record lives in
  `docs/security/` and is canonical in `Apollo-dev-ops/mangucodes-backend`, the
  repository Railway builds.
- The security work is in source as migrations `0001`-`0014`, including
  `0013_rls_per_user_policies.sql`, `0014_rls_service_context.sql` and
  `0015_security_audit_log_append_only.sql`, plus `server/_core/userScope.ts`.
  `mangucodes-app` has `0001`-`0012` only.
- Migration `0015` makes `security_audit_log` append-only for the runtime role
  (SELECT and INSERT only). Applied in production 2026-12-22 with backend
  deployment `a11af1ec`; `scripts/audit-log-immutability.mjs` 18/18 as
  `mangucodes_app`; audit rows 12 before and after.
- Production 2026-12-22: `GET /api/health` 200 with `X-Request-Id`, and
  `GET /api/auth/me` 401.
- Local Phase 0 evidence: RLS coverage 90/90 tables, 10/10 per-user checks,
  backend suite 45 files / 436 tests, app suite 44 files / 428 tests.
- Production evidence in this pass is limited to `GET /api/health` returning
  HTTP 200. The deployment records for migrations `0012` and `0013` and the
  CSRF binding are documented; migration `0014` has no deploy record yet.
- Malware scanning (P3-06) stays explicitly deferred. There is no scanner in
  the request path.
- The app remains a development checkpoint, not a launch sign-off: live auth
  journeys, the responsive/accessibility device pass and the security items
  above are open.

## Current outcome

The app is running in the managed Mobile Dev project, the launch build dependency drift is corrected, and the resource shelf now includes all 31 supplied books. Firebase email/password runtime configuration is now verified with a no-account probe. This is **not yet a launch sign-off**: Google sign-in remains intentionally deferred, real-account verification is still outstanding, and the full responsive/accessibility regression pass still needs a device/browser run.

## Changes completed in this pass

- Imported the supplied Expo Router / React Native source into the managed project at `/home/ubuntu/mangucodes` without overwriting the managed project identity.
- Preserved the existing routes, tRPC API, Drizzle schema, Firebase server auth, seeded content, GitHub integration and native assets.
- Humanized high-visibility copy in `app/welcome.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/community.tsx`, `app/(tabs)/practice.tsx`, and the shared `ErrorView` in `components/kit.tsx`.
- Removed the unused legacy Manus OAuth callback and server module. The deleted path previously accepted a bearer session token from a deep-link parameter and conflicted with the documented Firebase-only auth model.
- Ran `pnpm db:push`; the schema was already current and no migration was required.
- Uploaded all 31 PDFs from `PT_books-master.zip` to stable HTTPS CDN URLs and added idempotent resource metadata in six categories: Foundations & Python, Cybersecurity & Ethical Hacking, Penetration Testing, Reverse Engineering, Linux & Privilege Escalation, and Systems & Assembly.
- Bumped the seed version to `2026-12-07-v2` so existing deployments insert the books once without duplicating the existing shelf.
- Fixed the confirmed Expo SDK package drift and added the required `expo-image` config plugin.
- Added versioned legal-document and immutable acceptance models, Terms/privacy retrieval, published-version-only acceptance, and a Terms-gated private-library API.
- Added sanitized private-library metadata and short-lived signed-URL access without returning storage keys; ordinary public book links remain unchanged.
- Added `/legal` and `/library` screens and linked them from Settings with loading, empty, error and unauthenticated states.
- Added a generic storage-proxy rejection for the reserved `private/` prefix.
- Prepared additive migration `drizzle/0005_sleepy_deadpool.sql`; it was reviewed for destructive statements and **has not been applied to the shared database**.
- Added Phase 3 account-wide offline entitlement records: one claim per user/resource, SHA-256 device binding, 30-day expiry, Terms gating, protected status/claim procedures, and stable local device identity storage. Migration `0006_zippy_wallflower.sql` is applied to the shared MySQL database. Phase 3 intentionally does not implement encrypted transfer or an offline reader.
- Implemented the AETHER foundation: supplied light/dark semantic palette, Space Grotesk/Inter/JetBrains Mono typography roles, 4/8/13/21/34/55/89 spacing rhythm, restrained elevation, compatibility aliases, accessible Explore destinations, five-tab display labels and reduced-motion-aware shared controls; existing routes retain their data and navigation behavior.

## Evidence collected

- `pnpm check` — passed with no TypeScript errors.
- `pnpm lint` — passed with no ESLint findings. The command still prints a non-blocking warning that the `pnpm` field in `package.json` is ignored by the installed pnpm version, plus a Node module-type warning for `eslint.config.js`.
- `pnpm test` — passed: 6 test files, 46 tests.
- `pnpm build` — passed: esbuild produced `dist/index.js`.
- Managed API listener — running on port 3000.
- Managed Metro listener — running on port 8081.
- `GET /api/health` — HTTP 200 with `{ "ok": true }`.
- Unauthenticated `GET /api/auth/me` — HTTP 401 with no user, which is the expected safe response.
- Firebase Web API key — stored as a protected all-environment project secret, loaded after an API restart, and verified with a fake nonexistent email. Firebase returned the expected generic HTTP 401 invalid-credentials response without creating an account or sending email.
- Firebase API-key failure handling — normalized Google's plain-text invalid-key response to `API_KEY_INVALID`; focused coverage passes.
- Clean API restart after schema verification — seed applied successfully: `2026-12-03-v1`.
- `GET /api/trpc/support.resources` — HTTP 200; 41 total resources, including 31 unique `kind=book` records across six categories, all using HTTPS CDN URLs.
- `npx expo-doctor --verbose` — passed: 20/20 checks, no issues detected after dependency alignment.
- Phase 2 static verification — `pnpm check`, `pnpm lint`, and `pnpm build` passed after fixing one legal-screen type error.
- Phase 2 migration review — migration creates only `legal_documents`, `legal_acceptances`, and `resource_assets`; no DROP, TRUNCATE, DELETE, or destructive ALTER statements found.
- Phase 3 static verification — `pnpm check`, `pnpm lint`, `pnpm test` (6 files, 46 tests), and `pnpm build` passed after the entitlement, design and Firebase configuration updates.
- Phase 3 migration review — `drizzle/0006_zippy_wallflower.sql` creates only `offline_entitlements` with account/resource uniqueness and device/expiry indexes; no DROP, TRUNCATE, DELETE, or destructive ALTER statements found. The migration is applied and the schema/indexes were verified in MySQL.
- Expo package resolution — verified `expo@58.1.1`, `@expo/metro-runtime@58.0.18`, `expo-image@58.0.19`, `expo-notifications@58.1.11`, `expo-router@58.0.34`, and `expo-splash-screen@58.0.15`.
- Clean API restart after the library seed change — seed applied successfully: `2026-12-07-v2`.
- Read-only independent QA/security review completed against source and test files.
- Independent AETHER follow-up review completed: the initial System-theme, contrast, typed-route, touch-target, reduced-motion and Android status-bar findings were addressed where statically verifiable; no new Critical or High AETHER issue remains in the source checkpoint. Unrelated launch requirements remain open in the issue register.
- Final AETHER checkpoint verification — `pnpm check`, `pnpm lint`, `pnpm test` (6 files, 46 tests), `pnpm build`, and `git diff --check` passed. Lint emitted only existing pnpm/module-type warnings.

## Issue register

| Severity | Status | Finding | Next action |
| --- | --- | --- | --- |
| High | Open | Google sign-in exists in server/client helper code but there is no Google AuthSession request or visible Google action in `app/welcome.tsx`. | Add a platform-aware Google AuthSession flow, visible accessible action, cancellation/configuration/error states, then configure and verify web, Android and iOS client IDs with a dedicated test account. |
| High | Open | Firebase registration, verification, reset, Google exchange and UID-only/no-email-linking behavior still lack a dedicated live-account verification pass. | Keep the safe configuration probe as a regression check, then run registration, verification, verified sign-in and reset with a dedicated test account before launch. |
| Medium | Open | The AETHER foundation is implemented, but route-by-route visual migration and full responsive/accessibility validation remain incomplete. | Validate widths 360, 390, 768, 1024 and 1440; check overflow, theme persistence, reduced motion, keyboard behavior, touch targets and screen-reader labels. Record actual results. |
| Medium | Open | Existing tests strongly cover sessions, CORS, GitHub security and password policy, but not end-to-end auth/onboarding or critical user journeys. | Add focused auth-gate, onboarding, learning progress, submission, community vote/comment and registration smoke coverage. |
| Medium | Open | The newer LeetCode metadata snapshot may not include the newest problems. | Refresh from a permitted, current metadata source and record provenance. |
| Medium | Open | Full responsive/accessibility regression testing has not been run on a real browser/device at 360, 390, 768, 1024 and 1440 widths. | Run the visual and keyboard/screen-reader pass, then record results. |
| Informational | Closed | Initial AETHER static review found System mode constrained by `userInterfaceStyle: "light"`, broad muted-text contrast risk, incomplete shared reduced-motion handling, undersized high-traffic header controls, unsafe new Explore route casting and missing Android status-bar synchronization. | Changed native appearance to `automatic`, strengthened muted aliases, added the shared reduced-motion hook, hardened high-traffic controls and route typing, and retained theme-aware status-bar icon styling. Native visual behavior remains unverified. |
| Informational | Closed | Expo SDK dependencies were out of sync with the installed SDK and the dynamic config lacked the `expo-image` plugin. | Updated the six reported packages, added the plugin, and verified 20/20 Expo doctor checks. |
| Informational | Closed | The resource shelf did not contain the supplied PT books. | Added and API-verified all 31 unique HTTPS book records in six categories. |
| High | Open | Phase 2 migration is prepared but the managed database does not yet contain the new legal/private-asset tables. | Obtain explicit authorization, apply the reviewed additive migration, then run API and journey verification against the shared database. |
| Medium | Open | Private-asset rows and published legal content have not been seeded because the migration is intentionally unapplied and rights approval is still required. | Complete legal/rights review, seed only approved app-controlled assets, and keep public external links as links. |
| High | Closed | The Phase 3 entitlement migration was pending rollout. | Applied `0006_zippy_wallflower.sql` after explicit authorization and verified the tables, columns and indexes in shared MySQL. |
| Medium | Open | Encrypted offline transfer, resumable downloads, decryption keys and native reader are not implemented. | Implement in Phase 4 after entitlement rollout and rights review. |
| Resolved | Closed | Obsolete Manus OAuth callback could accept a session token directly from a deep-link parameter; the route and dead compatibility modules were removed. | Add a regression test that arbitrary legacy OAuth deep-link parameters cannot establish local auth. |

## Not verified in this pass

- Real Firebase email registration, verification email delivery, verified sign-in, username sign-in, password reset and hosted reset completion.
- Google sign-in on web, Android and iOS development/production builds.
- Native-only behavior including SecureStore, notifications, haptics, deep links and Expo Go/device connection.
- Full visual regression and accessibility testing at all required widths.
- Physical-device/native behavior including SecureStore, notifications, haptics, deep links and Expo Go/device connection.
- AETHER visual rendering and contrast on real light/dark/System browser/device surfaces, including splash/status-bar transitions and reduced-motion screen-reader behavior.
- Live GitHub provider flows; the existing focused GitHub security tests pass, but provider secrets are not configured for a live connection.
- Phase 2 database-backed legal and private-library flows against the shared managed database; migration application was intentionally not performed.
- Phase 3 account-wide claim, expiry and mismatched-device journeys against the shared managed database; migration 0006 is applied, but no real member account was used for journey testing.

## Release recommendation

Treat the current build as a healthy, test-passing Phase 3/AETHER development checkpoint—not as the final production release. The AETHER foundation and applied entitlement migration are ready for the remaining rights and journey checks, but the full route-by-route visual migration and real responsive/accessibility/native-device pass are still open. Remaining release-critical work includes Google sign-in UI/configuration, Firebase live-account verification, rights/legal finalization, claim/device journey verification, Phase 4 transfer/reader work, and the full responsive/accessibility/native-device pass.
