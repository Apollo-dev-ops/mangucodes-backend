# ManguCodes Security Phase 3: Test Evidence

## 1. Environment

- Database: `postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test` (loopback only).
- Node 22, pnpm 9.12.0.
- No production database was accessed or modified.

## 2. Commands and results

| Check | Command | Exit code | Result |
|---|---|---|---|
| TypeScript | `pnpm exec tsc --noEmit` | 0 | No errors |
| Full Vitest suite | `SUPABASE_DATABASE_URL=... vitest run --fileParallelism=false` | 0 | 41 test files, 403 tests passed |
| Lint | `pnpm exec expo lint` | 0 | 0 errors, 10 pre-existing warnings |
| Production build | `pnpm build` | 0 | Success |
| Focused: channel creation | `vitest run ... tests/channel-create.test.ts` | 0 | 8 tests passed |
| Focused: direct conversation | `vitest run ... tests/direct-conversation.test.ts` | 0 | 8 tests passed |
| Focused: group creation | `vitest run ... tests/group-create.test.ts` | 0 | 11 tests passed |
| Focused: voice token | `vitest run ... tests/voice-token.test.ts` | 0 | 7 tests passed |

## 3. Test-count reconciliation

The earlier report said 41 files and 395 tests. The later report said 41 files and 403 tests. The actual count is 41 files and 403 tests. The difference of 8 tests comes from `tests/channel-create.test.ts` (+1) and `tests/voice-token.test.ts` (+7). No tests were removed or skipped.

## 4. Migration verification

- Migration `0007` was verified locally on a scratch database by `scripts/verify-migration-0007.mjs`: duplicate and reversed pairs, `23505` on a second same-key insert.
- Migration `0008` was applied to the local test database through `drizzle-kit push --force` after removing duplicate slugs left by an earlier interrupted run. The unique index `commons_channels_slug_unique` exists and is valid.
- No migration was applied to production.

## 5. CI

The workflow was not executed on GitHub. It was inspected by hand. The dependency audit step now fails on high severity. A `permissions: contents: read` block was added.
