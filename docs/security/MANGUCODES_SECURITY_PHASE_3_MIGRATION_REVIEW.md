# ManguCodes Security Phase 3: Migration Review

## 1. Migration 0007: direct conversation key

- File: `drizzle/migrations/0007_direct_conversation_key.sql`.
- Adds `commons_conversations."dmKey"` (varchar(32), nullable).
- Backfills the key as `lowId:highId` only for direct conversations with exactly two members.
- When several conversations share one pair, only the oldest (lowest id) gets the key; the others keep NULL.
- Creates `commons_conversations_dm_key_unique` on `dmKey`. NULL keys do not collide in PostgreSQL, so channel and group rows are unaffected.
- Rollback: drop the index, then drop the column.
- Status: not applied to production. Apply before deploying the new server code.

## 2. Migration 0008: channel slug unique

- File: `drizzle/migrations/0008_channel_slug_unique.sql`.
- Creates `commons_channels_slug_unique` on `slug`.
- The migration fails clearly if duplicate slugs exist. It does not silently skip.
- Rollback: drop the index.
- Status: not applied to production. Apply before deploying the new server code.

## 3. Schema

- `drizzle/schema.ts` declares `conversations.dmKey` with `uniqueIndex("commons_conversations_dm_key_unique")` and `channels` with `uniqueIndex("commons_channels_slug_unique")`.
- Drizzle push applied both to the local test database successfully.

## 4. Ordering and compatibility

- Apply `0007` then `0008`, after `0005` and `0006`.
- Do not re-run `0005` or `0006`.
- Existing rows without a key keep NULL and stay readable. No rows are deleted.
- On a large table, create the `0007` index with `CREATE UNIQUE INDEX CONCURRENTLY` outside the transaction.

## 5. Risks

- If `0007` is not applied, `createDirect` fails at runtime because the unique target does not exist.
- If `0008` is not applied, duplicate slugs are still possible.
- The unique index on `dmKey` is the database-level guarantee for direct-message deduplication. Without it, the application-level `onConflictDoNothing` has no target.
