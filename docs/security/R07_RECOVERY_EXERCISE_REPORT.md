# R-07 Recovery Exercise Report

Date: 2026-12-23
Finding: R-07, High — backup and restore not verified.
Outcome: **PARTIALLY CLOSED.** A logical restore is now proven. The provider
backup schedule, point-in-time recovery and a full snapshot restore are not
verified, and one real data loss occurred during this operation.

## 1. Current arrangements

| Item | Value | Evidence |
|---|---|---|
| Provider | Supabase Postgres, `aws-1-eu-west-1` | Connection host, PRODUCTION READ-ONLY |
| Plan | Free tier | DOCUMENTED in `BACKUP_POLICY.md`; the dashboard was not queried |
| Backup frequency | Daily, per the provider's published Free-plan terms | DOCUMENTED — not read from the management API |
| Retention | 7 days | DOCUMENTED |
| PITR | Not available on the Free plan | DOCUMENTED |
| Management API check | Not possible — no `SUPABASE_ACCESS_TOKEN` in this environment | NOT VERIFIED |
| Who owns backups | Platform owner (club lead), Supabase provider holds the copies | DOCUMENTED |
| Who holds restore authority | Supabase project owner account | DOCUMENTED |
| Most recent available recovery point | Unknown — the dashboard was not opened | NOT VERIFIED |

A missing PITR entitlement does not prove recovery is impossible: the daily
backup and the logical dump path both exist. Only the logical path was proven
here.

## 2. What was executed

`scripts/restore-drill.mjs` (new, committed) does this:

1. Reads production **read-only** as the owner role: 90 base tables.
2. Builds a throw-away database `restore_drill` on the local PostgreSQL 17
   instance from the repository schema (`drizzle-kit push` against the empty
   local database).
3. Applies migrations `0010` and `0015` so the audit table exists in the copy.
4. Copies every row, casting `json`/`jsonb` columns by type, pausing foreign-key
   triggers for the load and re-validating them afterwards.
5. Restores every sequence to the source's last value.
6. Compares row counts per table and exits 1 on any mismatch.

Command:

```
SOURCE_URL=<production, read-only> \
DEST_URL=postgresql://127.0.0.1:55432/restore_drill \
node scripts/restore-drill.mjs
```

Result (ISOLATED DATABASE):

```json
{
  "seconds": 17.9,
  "tables": 90,
  "rows": 15936,
  "sequences": 88,
  "unvalidatedForeignKeys": 0,
  "mismatches": 0,
  "empty": 45
}
```

Application compatibility after restore: a `getDb()` query through the server
code read the restored database (`users` 11, `profiles` 11, `audit` 0) without a
schema error. Recovery point: the instant the copy started. Recovery time:
17.9 seconds for 15,936 rows, plus about 20 seconds to build the empty schema.

## 3. What this proves and does not prove

| Claim | Status |
|---|---|
| The data can be read out of production and loaded into a fresh schema | PROVEN (ISOLATED DATABASE) |
| Row counts survive the copy | PROVEN — 90/90 tables, 0 mismatches |
| Foreign keys are valid after the load | PROVEN — 0 unvalidated |
| Sequences survive so new inserts work | PROVEN — 88 sequences restored |
| The application schema is compatible with the restored data | PROVEN — one real query |
| A provider snapshot can be restored | NOT VERIFIED |
| The daily backup actually runs and retains 7 days | NOT VERIFIED |
| PITR exists | NOT VERIFIED — Free plan documents it as unavailable |

## 4. The loss that happened

During drill setup a destructive schema command hit production. It dropped
`security_audit_log` and every RLS policy. The policies and the empty table were
restored within the same operation; **12 audit rows were lost permanently**.
Full detail: `INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`.

This is the recovery exercise's most important result: the real recovery point
was the last daily backup, and no such backup could be reached from this
workspace. A 12-row table was a survivable loss. Member data on a 24-hour
recovery point would not be.

## 5. Gaps and required actions

1. **Obtain a Supabase access token** (`SUPABASE_ACCESS_TOKEN` as a project
   secret) and record from the management API:
   `GET /v1/projects/thudtbzglkdkfozyqexo/database/backups` and
   `/database/backups/schedule`. This is the only way to state the real schedule
   and PITR status.
2. **Decide on the Pro plan.** Pro adds PITR as an add-on and a longer
   retention window. On the Free plan the worst case is a full day of member
   data. This is a paid change and an owner decision.
3. **Run one managed restore into an isolated project** after the token exists,
   and record the recovery point and the elapsed time. The local drill does not
   substitute for this.
4. **Add a scheduled drill.** A monthly logical copy into a throw-away database,
   with the manifest kept, turns the one-off result above into a control.
5. **Keep the archive before retention deletes rows** (R-21 design, §5).

## 6. Procedure now documented for an operator

Logical restore into an isolated database:

1. Build an empty local database and apply the repository schema, then
   `0010` and `0015`.
2. Run `scripts/restore-drill.mjs` with the production URL as `SOURCE_URL`.
3. Expect exit 0 and `mismatches: 0`. Keep the JSON output as the record.
4. For a real recovery, point the application at the restored database only
   after the object counts and one product query pass.

Provider restore (when the token exists): use the Supabase dashboard
(Database → Backups) or the management API `POST /v1/projects/{ref}/database/backups/restore`.
Never run a provider restore over production without a written approval and a
maintenance window.

## 7. Verdict

R-07 stays **PARTIALLY CLOSED**: the data path is proven, the provider path is
not, and the Free plan gives no point-in-time recovery. Production readiness
must not assume a recovery better than the last daily backup until that changes.
