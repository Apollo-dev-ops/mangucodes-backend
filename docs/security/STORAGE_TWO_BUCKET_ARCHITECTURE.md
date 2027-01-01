# Two-bucket storage: application files and recovery backups

Status: implemented in code on 2026-12-24. Loophole review and fixes 2026-12-24.
Deployed to Railway production on 2026-12-24 (see section 10).

## 1. Final architecture

Two Cloudflare R2 buckets in the same Cloudflare account. They are independent:
different names, different API tokens, different counters, different budgets.

| Bucket | Job | Variables | Who writes |
| --- | --- | --- | --- |
| Primary application files (for example `mangucodes-app-files`) | Attachments, avatars, chat and community files, learning resource PDFs | `R2_ACCESS_KEY_ID2`, `R2_SECRET_ACCESS_KEY2`, `R2_BUCKET2`, account from `R2_ACCOUNT_ID2` or `R2_ACCOUNT_ID` | `server/storage/primary.ts` only |
| Recovery (`mangucodes-recovery-eu`) | Encrypted database backups and restore material | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_ACCOUNT_ID` | nightly GitHub Actions backup, and `server/storage/recovery.ts` for deliberate checks |

The account id is shared, because both buckets are in one account. Every secret
and every bucket name is separate.

Rules the code enforces:

- Every command names its bucket. The client checks the name against the config
  that created it.
- The primary adapter refuses the recovery bucket name, and the recovery adapter
  refuses the primary bucket name. If both names are the same, storage is
  refused and an admin sees the reason.
- The primary adapter writes only `attachments/`, `avatars/` and `generated/`.
  Administrator and system jobs may also write `private/library/`.
- The recovery adapter writes only `daily/`, `weekly/`, `monthly/`, `probes/`,
  `mirror/` and `manifests/` (change with `RECOVERY_KEY_PREFIXES`).
- No application upload is copied to the recovery bucket. No backup file is
  served to the app.

The URL shape `/manus-storage/{key}` is unchanged, so the app and the existing
API calls keep working. The name is legacy; it no longer points at Manus.

## 2. Files

New:

- `server/storage/config.ts` - reads the two bucket configurations and the
  budgets. Returns no secret.
- `server/storage/client.ts` - one S3 client per bucket, with the bucket guard.
- `server/storage/primary.ts` - primary bucket: upload, signed URL, delete,
  existence check, admin status, all limits.
- `server/storage/recovery.ts` - recovery bucket: guarded writes, signed URLs,
  reachability check, own budget.
- `server/storage/usage.ts` - byte reservations and monthly operation counters.
- `server/storage/guards.ts` - upload, download and anonymous public-request
  burst limits.
- `server/storage/errors.ts` - stable storage error codes.
- `drizzle/migrations/0017_storage_cost_protection.sql` - the two counter tables.
- `scripts/verify-storage-buckets.ts` - proves both buckets with their own keys.
- `tests/storage-cost-protection.test.ts` - 25 tests.

Changed:

- `server/storage.ts` - now a thin facade over the two adapters. The three old
  function names stay.
- `server/_core/storageProxy.ts` - signs with the primary bucket instead of
  Forge, serves only the two public folders, and limits each address.
- `server/ecosystem.ts` - storage status, upload and download use the new
  adapter; storage errors map to clear API errors; upload and download bursts
  are limited; admin `attachments.storageStatus` added.
- `server/routers.ts` - library download uses the rate limit and the same error
  mapping.
- `drizzle/schema.ts` - two counter tables.
- `app/connected-services.tsx` - admin block with usage, budgets and blocked
  counts.
- `package.json` - adds `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`
  (server only). R2 speaks the S3 API, and these are the reference client.
- `.env.example` - new variable names.

Unchanged: all backup scripts (`scripts/restore-drill.py`,
`scripts/test-backup-roundtrip.py`, `scripts/verify-recovery-connections.py`),
the nightly backup workflow, the recovery bucket, its token and its data.
`imageGeneration.ts`, `llm.ts`, `voiceTranscription.ts`, `dataApi.ts`,
`heartbeat.ts` and `notification.ts` still exist; none is called.

## 3. Cloudflare R2 free allowance (checked 2026-12-24)

Source: <https://developers.cloudflare.com/r2/pricing/> and
<https://developers.cloudflare.com/workers/platform/pricing>.

| Meter | Free every month | Paid rate |
| --- | --- | --- |
| Storage (Standard) | 10 GB-month | $0.015 per GB-month, $0.0185 from 2027 |
| Class A operations (write, list, delete) | 1 million | $4.50 per million |
| Class B operations (read) | 10 million | $0.36 per million |
| Egress | Free | Free |

Cloudflare bills per rounded-up unit, and the free allowance is per account,
not per bucket. Both buckets share it.

## 4. Cost protection

Defaults. All values are configurable with environment variables.

| Setting | Variable | Default | Why |
| --- | --- | --- | --- |
| Application storage budget | `STORAGE_GLOBAL_BUDGET_BYTES` | 6 GiB | Leaves 4 GiB of the 10 GiB free storage untouched |
| Per-member quota | `STORAGE_USER_QUOTA_BYTES` | 100 MiB | Stops one account from filling the bucket |
| Largest file | `STORAGE_MAX_FILE_BYTES` | 20 MiB | Matches the old limit |
| Largest video or audio file | `STORAGE_MAX_MEDIA_BYTES` | 30 MiB | Matches the old limit |
| Class A budget per month | `STORAGE_CLASS_A_BUDGET` | 800 000 | 200 000 free Class A requests stay unused |
| Class B budget per month | `STORAGE_CLASS_B_BUDGET` | 8 000 000 | 2 000 000 free Class B requests stay unused |
| Warning threshold | `STORAGE_WARN_PERCENT` | 80 | Admin banner |
| Block threshold | `STORAGE_BLOCK_PERCENT` | 95 | Member uploads pause; administrator and system uploads continue to 100% |
| Recovery storage budget | `STORAGE_RECOVERY_BUDGET_BYTES` | 2 GiB | App 6 GiB + recovery 2 GiB = 8 GiB, inside the free 10 GiB |
| Recovery Class A per month | `STORAGE_RECOVERY_CLASS_A_BUDGET` | 100 000 | Backups never compete with app writes |
| Recovery Class B per month | `STORAGE_RECOVERY_CLASS_B_BUDGET` | 500 000 | Restore drills only |

How the limits work:

- **Byte reservation before upload.** One SQL statement adds the file size only
  when the new total stays within the limit. The row lock makes concurrent
  uploads queue, so ten parallel uploads cannot pass the same remaining space.
  The member reservation happens after the global one; if the member quota is
  full, the global reservation is given back.
- **Operation budgets.** Each upload, download, delete and blocked attempt is
  counted in the current UTC month, per bucket.
- **Burst limits.** 20 uploads and 120 downloads per member per 10 minutes,
  and 60 anonymous requests per address per 10 minutes on the public file path,
  using the shared rate limiter (the same table that protects sign-in).
- **Fail closed.** When the counter tables cannot be read, uploads are refused.
  The app never guesses and never switches to another provider.
- **No fallback.** When the primary bucket is full or blocked, files are
  refused. Nothing moves to the recovery bucket.

Honest limit: these are the application's own numbers. Cloudflare's dashboard is
authoritative. The backup workflow runs outside the API and is not counted by
these tables. Set a Cloudflare usage alert as a second guard.

### Loopholes found in the review and closed (2026-12-24)

| Found | Why it mattered | Fix |
| --- | --- | --- |
| The public `/manus-storage/*` route had no sign-in and no limit | An anonymous caller could mint signed URLs in a loop and use up the Class B budget | The route now serves only `avatars/` and `generated/`, and each address gets 60 requests per 10 minutes |
| `deletePrimaryObject` released the byte count the caller sent | A wrong or invented number would free space that is still used | The stored size is read from the bucket with a `HeadObject` first. The caller number is used only when the bucket answers without a length, and nothing is released when the object is absent |
| A member upload without `ownerId` fell back to the system scope | The per-member quota was skipped by mistake | The primary adapter refuses `scope: "user"` without an owner |
| A rejected attachment stayed in the bucket and in the quota for ever | Rejected files cost storage and locked the member out of their quota | A rejection deletes the object and gives the bytes back. A failed database insert does the same |
| Migration 0017 enabled RLS with no policy | The runtime role `mangucodes_app` lost BYPASSRLS in migration 0012, so every counter read and write would be denied and every upload would fail closed | The migration adds the same `app_access` policy that `rate_limit_counters` has, and revokes the two tables from `anon` and `authenticated` |
| No recovery credentials on the server | The web service would hold backup write access for no application need | Only the four primary variables are set on Railway. The recovery bucket shows as "not configured in this service" |

## 5. Admin view

`attachments.storageStatus` (administrator only) returns, for each bucket:
configured state, bucket name, bytes used and limit, percent, Class A and Class B
used and budget, uploads, downloads, deletes, multipart count, blocked count, the
role and a note. It also returns the budgets, remaining application bytes,
reserved bytes, the warning and restriction flags, and both estimate notes.
It returns no credential.

The screen is in Connected services, admin section, "Storage budgets".

## 6. Tests and results

`npx -y pnpm@9.12.0 check` - pass, no output.
`npx -y pnpm@9.12.0 build` - pass, `dist/index.js` 677.3 kB.
`npx -y pnpm@9.12.0 exec vitest run tests/storage-cost-protection.test.ts` -
25 of 25 pass. Run it with `SUPABASE_DATABASE_URL` unset (local or no database),
because the test guard refuses a remote host.

Covered: primary upload, primary signed read, primary delete with byte release,
per-member quota, global budget, block threshold with system upload allowed,
10 concurrent uploads against a 1000-byte budget (exactly 5 accepted), file size
limit, Class A budget, Class B budget, upload burst limit, missing variables,
unreadable counters (fail closed), failed upload that releases its reservation,
bucket separation fault, key folder guard, recovery key guard, recovery work
during a primary block, recovery signed URL in the recovery bucket, admin status
without secrets.

Also covered after the review: an inflated delete size is ignored, a missing
object releases nothing, a member upload without an owner is refused, and the
anonymous public path has its own burst limit.

Not covered here: a real upload to a real bucket (no keys in this environment).
Run `scripts/verify-storage-buckets.ts` on a machine with the keys.

The database side was checked on production on 2026-12-24: the runtime role can
insert, update and read both counter tables, and the conditional reservation
returns no row when the new total would pass the limit.

## 7. Remaining risks

1. Application counters can drift from Cloudflare's numbers if an operator
   writes to the bucket outside the app. Cloudflare's dashboard stays the truth.
2. The nightly backup is not limited by the recovery counters. Its own budget is
   the workflow's schedule and its small file count.
3. The per-member quota counts reserved bytes only. Files stored before this
   change are not counted, because there are none in the new bucket.
4. Existing files in Manus Forge are not migrated and not reachable. This is
   deliberate for this phase.
5. Free-tier limits can change. Re-check the pricing page before a large launch.

## 8. Deployment

1. Create the primary bucket. Use a private bucket in the same jurisdiction as
   the account. Do not name it like the recovery bucket.
2. Create a bucket-scoped R2 API token for it only. Do not reuse the backup
   token.
3. Apply `drizzle/migrations/0017_storage_cost_protection.sql` to the database.
   It adds two tables and changes nothing else.
4. Set the service variables on Railway: `R2_ACCOUNT_ID2` (or reuse
   `R2_ACCOUNT_ID`), `R2_ACCESS_KEY_ID2`, `R2_SECRET_ACCESS_KEY2`,
   `R2_BUCKET2`. Set the budget variables you want to change.
5. Run `npx -y pnpm@9.12.0 tsx scripts/verify-storage-buckets.ts` against the
   production values. Expect `RESULT: PASS`.
6. Deploy. Then check Connected services, admin, "Storage budgets".
7. Do one real upload, approve it as an administrator, download it, and open one
   library PDF. Confirm both land in the primary bucket.
8. Confirm the next nightly backup run is still green. Its files must be in the
   recovery bucket, and the recovery token must not have changed.

Do not deploy before step 5 passes. Do not change or rotate the recovery
credentials in the same change window.

## 9. Rollback

The application has no dependency on stored files for any core flow.

1. Remove `R2_BUCKET2` (or set it to an empty value) and restart. The app then
   reports storage as not configured and refuses uploads. Nothing crashes.
2. To return to the previous provider, revert `server/storage.ts` and
   `server/_core/storageProxy.ts` to the commit before this change.
3. The counter tables are additive. Keep them, or drop them with the two
   statements in the migration header. Dropping them only forgets usage counts.
4. The recovery bucket, its token and its data are untouched by any step above.

## 10. Deployment record (2026-12-24)

- Migration `0017` applied to the production database as the owner role. The two
  tables exist with RLS, the `app_access` policy for `mangucodes_app`, and the
  grants.
- Railway service `mangucodes-backend` now holds `R2_ACCOUNT_ID2`,
  `R2_ACCESS_KEY_ID2`, `R2_SECRET_ACCESS_KEY2` and `R2_BUCKET2`. No recovery
  variable is set on the service.
- Code deployed from `Apollo-dev-ops/mangucodes-backend`, commit `d292185`,
  deployment `62cf37b8`, status SUCCESS. The service now builds from `main`.
- Live bucket check with the production values: `RESULT: PASS (7/7)`. The probe
  upload, signed read (HTTP 200), delete and the recovery reachability check all
  passed, and the probe bytes were released again.
- Production checks after the deploy: `/api/health` 200, `/api/ready` 200,
  `attachments.config` reports `configured: true`, `/manus-storage/private/x`
  404, `/manus-storage/attachments/1/a.png` 404, `/manus-storage/random.png`
  404, and `/manus-storage/avatars/probe.png` 307 to the primary bucket.
- Counter rows after the probe: bytes back to 0, Class A 2, Class B 2,
  uploads 1, downloads 2, deletes 1. The production service and the check wrote
  the same rows, so the shared counters work.
- Not done: a signed-in upload, admin approval and download through the app. No
  test account was used.
