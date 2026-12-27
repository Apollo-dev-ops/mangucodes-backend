# ManguCodes: Unified XP, Achievements and Progression System — Roadmap

This roadmap breaks the full system into 5 phases. Each phase has small, manageable steps. Each step has a checkbox. Finish with an audit that confirms every checked item is implemented and tested.

Scope restriction: native ManguCodes activities only. No external platforms.

---

## Phase 1 — Foundation: XP ledger and rewards service

Goal: Make XP server-authoritative and idempotent. Keep existing XP values and levels.

### Steps
- [x] 1.1 Inspect current XP flow and record all award sites (`engagementFor`, lesson completion, submissions, projects, posts).
- [x] 1.2 Create `xp_ledger` table with unique transaction id, member id, activity type, reference, amount, category, timestamp, idempotency key, rule version, metadata.
- [x] 1.3 Add a reviewed migration for `xp_ledger` with unique constraint on idempotency key.
- [x] 1.4 Add `xp_rules` config table (or typed config) for native activity XP values.
- [x] 1.5 Implement server `awardservice` (or `rewardsService`) with `awardXp(memberId, activityType, reference, idempotencyKey)`.
- [x] 1.6 Wrap awards in a database transaction; ledger insert is authoritative.
- [x] 1.7 Add idempotency guard: duplicate key returns existing award, no double XP.
- [x] 1.8 Add concurrency protection (unique constraint + transaction).
- [x] 1.9 Integrate lesson completion to call the rewards service.
- [x] 1.10 Integrate accepted problem submission to call the rewards service.
- [x] 1.11 Keep derived XP as fallback for read paths during migration.
- [x] 1.12 Add admin adjustment and reversal endpoints with audit logging.
- [x] 1.13 Add unit tests for idempotency and duplicate prevention.
- [x] 1.14 Add integration test for concurrent award requests.

### Exit criteria
- [x] Lesson and problem XP flow through the ledger.
- [x] Duplicate requests do not double award.
- [x] Existing member XP unchanged.

---

## Phase 2 — Achievements and streaks

Goal: Unlock achievements from verified activity and maintain reliable streaks.

### Steps
- [x] 2.1 Create `achievement_definitions` and `member_achievements` tables.
- [x] 2.2 Implement achievement registry with id, name, description, category, icon, tier, criteria, reward, visibility, active flag, version, season restriction.
- [x] 2.3 Implement achievement evaluator that runs after XP award.
- [x] 2.4 Add five tiers: Bronze, Silver, Gold, Platinum, Diamond.
- [x] 2.5 Award achievement bonus XP through the central ledger with unique idempotency key per member/achievement/tier.
- [x] 2.6 Implement tier upgrades that award only incremental bonus.
- [x] 2.7 Add achievement families: problem-solving, learning, consistency, competitive, builder, community, platform, special/seasonal.
- [x] 2.8 Create `member_streaks` table with current and longest streak, timezone, history.
- [x] 2.9 Implement streak engine with UTC storage and member timezone handling.
- [x] 2.10 Add qualifying activity list and reject non-qualifying activity.
- [x] 2.11 Prevent duplicate daily qualification.
- [x] 2.12 Add streak calendar data endpoint.
- [x] 2.13 Add tests for achievement unlock, tier upgrade, streak timezone, duplicate day.

### Exit criteria
- [x] Achievements unlock automatically from verified activity.
- [x] Bonus XP awarded once.
- [x] Streaks work across timezone and DST changes.

---

## Phase 3 — Quests and seasons

Goal: Add daily/weekly quests and lifetime/seasonal progression.

### Steps
- [ ] 3.1 Create `quests`, `member_quest_progress` tables.
- [ ] 3.2 Implement quest definitions with schedule, rewards, progress rules.
- [ ] 3.3 Implement daily and weekly reset logic using member timezone.
- [ ] 3.4 Implement claim flow with idempotent reward claims.
- [ ] 3.5 Add expiration handling for quests.
- [ ] 3.6 Create `seasons` and `seasonal_progress` tables.
- [ ] 3.7 Implement season start/end in UTC with display in local time.
- [ ] 3.8 Separate seasonal XP from lifetime XP; seasonal resets do not touch lifetime.
- [ ] 3.9 Add seasonal achievements and seasonal leaderboard data.
- [ ] 3.10 Keep weekly leaderboard as separate previous-7-days view.
- [ ] 3.11 Add tests for quest reset, claim idempotency, season separation, historical seasons.

### Exit criteria
- [ ] Daily and weekly quests work with resets.
- [ ] Seasonal progression is independent of lifetime.
- [ ] Expired seasons remain readable.

---

## Phase 4 — Leaderboards and rewards

Goal: Integrate leaderboards with authoritative data and add cosmetic rewards.

### Steps
- [ ] 4.1 Add global lifetime leaderboard using ledger aggregates.
- [ ] 4.2 Add seasonal leaderboard.
- [ ] 4.3 Add weekly leaderboard (previous 7 days).
- [ ] 4.4 Add community leaderboard.
- [ ] 4.5 Implement deterministic tie-breakers and pagination.
- [ ] 4.6 Add indexes for leaderboard queries.
- [ ] 4.7 Create `reward_unlocks` table for cosmetics.
- [ ] 4.8 Implement cosmetic reward types: frames, titles, showcase slots, effects, badges, decorations.
- [ ] 4.9 Implement unlock and equip flow with ownership checks.
- [ ] 4.10 Add default cosmetics and reduced-motion support.
- [ ] 4.11 Add tests for leaderboard ranking, pagination, reward ownership.

### Exit criteria
- [ ] Leaderboards use authoritative progression data.
- [ ] Cosmetic rewards can be unlocked and equipped.

---

## Phase 5 — UI, notifications and audit

Goal: Surface progression in the app and verify everything.

### Steps
- [ ] 5.1 Add progress overview screen (lifetime XP, level, progress, seasonal XP, streak, recent achievements, quest progress).
- [ ] 5.2 Add XP history screen.
- [ ] 5.3 Add level directory screen.
- [ ] 5.4 Add achievement collection and detail screens.
- [ ] 5.5 Add streak calendar screen.
- [ ] 5.6 Add daily/weekly quest screens.
- [ ] 5.7 Add seasonal history screen.
- [ ] 5.8 Add rewards and cosmetic collection screen.
- [ ] 5.9 Add global, seasonal, weekly, community leaderboard screens or tabs.
- [ ] 5.10 Connect progression events to notifications (level up, achievement, quest, streak, season).
- [ ] 5.11 Add loading, empty, error, retry and offline states.
- [ ] 5.12 Add accessibility labels and reduced-motion support.
- [ ] 5.13 Verify responsive layout on phone, tablet and desktop.
- [ ] 5.14 Run typecheck, lint and builds.
- [ ] 5.15 Run targeted tests then broader suites.

### Audit checklist (final)
- [ ] A1 All items in Phases 1–5 are checked.
- [ ] A2 Existing XP values and levels unchanged.
- [ ] A3 No duplicate XP awards under concurrency.
- [ ] A4 Achievements unlock only when criteria are met.
- [ ] A5 Streaks and quests work with timezones.
- [ ] A6 Lifetime and seasonal progression are independent.
- [ ] A7 Leaderboards are deterministic and paginated.
- [ ] A8 Cosmetic rewards require ownership.
- [ ] A9 Security checks prevent client XP changes.
- [ ] A10 Migrations are reviewed and safe.
- [ ] A11 Tests, typecheck, lint and builds pass.

Report exact commands and results when done. Do not report planned work as complete.
