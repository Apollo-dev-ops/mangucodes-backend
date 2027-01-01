# MANGUCODES REMEDIATION LOG

**Date:** 2026-12-30
**Repository:** work/backend

## 1. This pass

| ID | Severity | Area | Issue | Resolution | Status |
|---|---|---|---|---|---|
| REM-001 | P2 | Tests | commons-profile-privacy fake db lacked `execute`, causing 10 failures (db.execute is not a function) | Added `execute` to fakeDb returning queued rows as `{rows}`; updated privatePageQueue to reflect UNION engagement (one execute instead of six selects) | VERIFIED (24/24 pass) |
| REM-009 | P2 | RLS | RLS policies for commons tables needed authoring and testing | Added migration 0048 (FORCE RLS on sensitive + owner-access commons tables); added tests/commons-rls.test.ts (6/6 pass using SET ROLE mangucodes_app) | VERIFIED |
| REM-010 | P2 | Tests | Rate-limit tests non-deterministic against shared DB (window crossings, cross-file races) | Added clearRateLimitCounters helper; unique uids; fresh-window waits; fileParallelism: false in vitest config | VERIFIED (4 files, 48 tests pass) |
| REM-011 | P2 | Prod | Production URL stale (old URL 404); live backend found at new URL | Updated docs to https://mangucodes-production.up.railway.app (health ok, commit 512f74d) | DONE |
| REM-012 | P3 | Roadmap | Phase 1 breakpoints item unchecked | Marked validated per AETHER responsive checks | DONE |
| REM-013 | P2 | DB role | SET OPTION grant on mangucodes_app to postgres was applied manually and not recorded | Added migration 0049 with GRANT and documented rollback (REVOKE SET/INHERIT OPTION); verified rollback syntax in a rolled-back transaction | VERIFIED |
| REM-014 | P2 | Prod | Signed-in browser verification needed | Verified registration + /api/auth/me + login gating on production via API; full signed-in flow blocked by Firebase email verification (limitation) | PARTIAL |
| REM-015 | P3 | Perf | Baselines unmeasured | Re-measured production API: health 0.13s, home HTML 0.12s, learn.paths 0.4s, practice.problems 0.4s (post-warmup) | VERIFIED |
| REM-016 | P2 | Phase 1 | Closeout | Phase 1 declared complete; member-content RLS deferred to Phase 2 per programme | DONE |
| REM-017 | P2 | Phase 2 | RLS | Membership-scoped RLS on 13 shared-content commons tables (migration 0050); service-wrapped cross-user reads; verified with real signed-in production session (user 1177, /api/auth/me 200, profile.me 200); test data cleaned | DONE |
| REM-018 | P2 | Phase 2 | RLS | Fresh-eyes review: wrapped missed withServiceAccess paths (rbac member reads at assign/revoke/expiring; discover admin communities; search admin communities; communities.members); browser check of dev server health and app; full test suite under mangucodes_app (94 files, 799 tests pass after seed + idempotency PK fix); added composite PK to idempotency_keys schema; cleaned local rate-limit counters | DONE |
| REM-019 | P2 | Phase 3 | FORCE RLS | Verified FORCE ROW LEVEL SECURITY on the 13 tables in migration 0048: relforcerowsecurity = true for auth_sessions, github_connections, bot_tokens, support_tickets, and the 9 owner-access commons tables; full test suite under mangucodes_app passes (94 files, 799 tests); local rate-limit counters truncated after the run | VERIFIED |
| REM-002 | P3 | Docs | No master feature inventory existed for the initiative | Created MANGUCODES_COMPLETE_FEATURE_INVENTORY.md | DONE |
| REM-003 | P3 | Docs | No production readiness audit document | Created MANGUCODES_PRODUCTION_READINESS_AUDIT.md | DONE |
| REM-004 | P3 | Docs | No UI/UX audit document | Created MANGUCODES_UI_UX_AUDIT.md | DONE |
| REM-005 | P3 | Docs | No security final audit document | Created MANGUCODES_SECURITY_FINAL_AUDIT.md | DONE |
| REM-006 | P3 | Docs | No performance/reliability report | Created MANGUCODES_PERFORMANCE_RELIABILITY_REPORT.md | DONE |
| REM-007 | P3 | Docs | No RBAC test report | Created MANGUCODES_RBAC_TEST_REPORT.md | DONE |
| REM-008 | P3 | Docs | No E2E test report | Created MANGUCODES_END_TO_END_TEST_REPORT.md | DONE |

## 2. Prior passes (already fixed, referenced)

- Miko tool-call markup leak (unclosed tags, invented tool_ prefix): fixed in server/miko/mikoChat.ts, aiGuard.ts, tools/index.ts, mikoPrompts.ts.
- Miko navigation: navigatedTo in SSE done, client router.push.
- Live room unknown module: hardened conditional requires in app/live/[room].tsx; cleared .expo cache.
- Swipe drawer and notification badge: committed 3f6dcbf, 80784a6.
- AETHER design migration: completed per TODO.
- Account export/delete UI: added (GAP_SWEEP).

## 3. Open items (not fixed this pass)

- RLS policies for commons tables (HIGH) — DONE: migration 0050 membership-scoped policies on 13 tables, service-wrapped cross-user reads, tests 12/12, rls-coverage exit 0.
- Production deployment unavailable (404).
- Community moderation appeals, community home, three-panel workspace.
- Integrations: Discord inbound, GitHub views/teams, stickers/GIFs, Google sign-in.
- Learning: instructor dashboard, course analytics.
- Readers: encrypted offline transfer, resumable downloads, native reader.
- Performance DB work and re-measurement.
- Accessibility full audit (TalkBack, scalable text).
- Native device tests.
- Rate-limit test flakiness against shared remote DB (environmental).
