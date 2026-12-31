# MANGUCODES PERFORMANCE AND RELIABILITY REPORT

**Date:** 2026-12-30
**Repository:** work/backend

## 1. Baselines (from docs/WORK_DOCS_REVIEW)

- Home: ~5.0s
- Practice: ~3.5s
- Learn: ~2.7s
- Database performance work (indexes, pool warm-up, query count) not started at that time; pool warm-up added in commit 8d4cddc.

## 2. Optimisations already applied

- Home dashboard cut to six statements; cached aggregate; one service window; one count read.
- Contest list read without service window; cached public leaderboard; merged contest registration reads.
- Tab queries speed-up; editor per-language indent.
- engagementFor uses single UNION read instead of six.
- Miko idempotency + stream retry; buffer deltas not replayed when tool markup present.

## 3. Reliability

- Graceful shutdown tested (shutdown.test.ts).
- Background workers tested (background-workers.test.ts).
- Retry behaviour for AI providers (nvidia-call tests).
- Idempotency keys for Miko and messages.
- Reconnect/missed-event recovery for realtime not verified.
- Duplicate request protection: idempotency keys present.

## 4. Bottlenecks identified

- Database query count on Home/Practice/Learn (not yet reduced).
- No virtualised lists/pagination performance verification.
- Image optimisation not audited.
- Caching strategy partial (leaderboard cached).

## 5. Recommendations

1. Run DB performance work: add indexes, verify pool warm-up, reduce query counts; re-measure Home/Practice/Learn.
2. Virtualise long lists; paginate directory/search.
3. Optimise images and assets; add caching headers.
4. Verify realtime reconnect and missed-event recovery.
5. Establish measurable baselines before/after.

## 6. Verification status

Re-measured against production (https://mangucodes-production.up.railway.app) on 2026-12-30:
- /api/health: 0.13s (avg of 3)
- / (home HTML): 0.12s (avg of 3)
- /api/trpc/learn.paths: 0.4s (post-warmup)
- /api/trpc/practice.problems: 0.4s (post-warmup)
Frontend render times (Home/Practice/Learn) remain unmeasured in-browser; API-level baselines recorded above. Production reachable; signed-in flow blocked by Firebase email verification (limitation).
