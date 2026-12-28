# Audit-Log Retention Design (R-21)

Date: 2026-12-23
Status: IMPLEMENTED (Phase 6). `server/_core/auditRetention.ts` + `scripts/audit-retention.ts`.
Class-based retention, dry run by default, owner-role guard, optional archival, batched delete,
audit row per run. No retention operation has run against production.

Related: migration `0015_security_audit_log_append_only.sql` (R-16, R-19),
`server/_core/auditLog.ts`, `scripts/audit-log-immutability.mjs`.

## 1. Why this is a separate path

Migration 0015 restricts `mangucodes_app` to `SELECT` and `INSERT` on
`security_audit_log`. That is the application path and it stays that way. The
only role that can delete old rows is the table owner
(`postgres.thudtbzglkdkfozyqexo`), and every such action is an operator action,
not a request path.

## 2. Retention policy

| Event class | Examples | Keep for | Reason |
|---|---|---|---|
| Authentication and session | sign-in, sign-out, session revoke, password change | 12 months | Abuse investigation across a school year |
| CSRF and access rejections | `csrf.rejected`, permission denials | 12 months | Correlates with the auth events above |
| Moderation actions | report resolved, message removed, member muted | 24 months | Safeguarding and appeals |
| Administrative changes | role grant, scope grant, bot changes | 24 months | Governance |
| Everything else | informational rows | 90 days | Default |

Rows are deleted by age only: `"createdAt" < now() - interval`. No row is
edited. No row is deleted by actor, target or content.

## 3. Legal and operational considerations

- Safeguarding and appeal windows must not elapse before deletion. The longest
  period above (24 months) is the floor for moderation rows.
- A deletion must not remove the record of a live investigation. Add an
  `hold` flag or an exceptions table before the first run, or explicitly
  accept that holds are not supported.
- Deletion is irreversible. Archiving (§5) is the only way to keep history
  without keeping the rows in the hot table.
- Data-protection requests (R-15) may require deleting a member's audit rows
  earlier. That is a separate, reviewed owner operation with its own record.

## 4. Ownership and access

| Actor | Right |
|---|---|
| `mangucodes_app` | `SELECT`, `INSERT` only (0015, production verified) |
| Application code | Inserts through `auditLog.ts`. Never updates or deletes |
| Owner role `postgres.*` | Runs the retention job only. Not used by the server |
| Operator | Holds the owner credential, runs the job after review |

The retention job must not be wired into the API process. It must not use
`SUPABASE_DATABASE_URL` from the Railway service, where an application bug
could reach it.

## 5. Archival

Before deletion, export the rows that match the policy to a private storage
object (Manus Forge bucket, not public), one file per run:

`security_audit_log/<UTC date>/<event class>.jsonl.gz` plus a manifest with
row count, oldest and newest timestamp, the SQL predicate and a SHA-256 of the
file. Keep the manifest with the deployment record. The bucket must be private;
the existing presigned-URL rule (R-05) applies.

Archival is optional for the first run but must exist before any moderation row
is deleted.

## 6. Deletion mechanism

Batch delete, never one statement over the whole table:

```sql
-- One run, one class. Run as the table owner.
WITH doomed AS (
  SELECT id FROM public.security_audit_log
   WHERE "createdAt" < now() - interval '12 months'
     AND "createdAt" >= now() - interval '12 months 1 day'  -- one day per run
   LIMIT 1000
)
DELETE FROM public.security_audit_log t
 USING doomed d
 WHERE t.id = d.id
RETURNING t.id;
```

Repeat until the batch returns fewer than 1000 rows, or until a per-run row
cap (for example 100 000) is reached. Each batch is its own transaction so a
lock is short. Partitioning by month is the better long-term design if the
table grows past a few million rows; it is not needed yet (12 rows in
production on 2026-12-22).

## 7. Auditability of the retention run

A retention run is itself an audit event. Because the job can write to the
table, it inserts one row per run:

- `action = 'audit_retention.run'`
- `actorId = null`, `actorRole = 'owner'`
- `metadata = {class, predicate, archivedFile, archivedRows, deletedRows,
  batches, startedAt, finishedAt, dryRun}`

A dry run (`SELECT count(*)` with the same predicate) must run first and its
result must be reviewed before the delete run.

## 8. Failure handling

| Failure | Behaviour |
|---|---|
| Archived file upload fails | Stop before deleting that class |
| Archive checksum mismatch | Stop; delete nothing |
| Delete batch fails | Roll back that batch; report rows deleted so far |
| Process stops mid-run | Re-run is safe: the predicate is by age, deleted rows are gone |
| Table lock contention | Batch size and `LIMIT` keep each transaction short |
| Owner credential unavailable | Do nothing; the runtime role needs no change |

## 9. Recovery implications

Deletion removes rows from the hot table and from any backup taken afterwards.
The archive file is the only copy after the backup retention window (7 days on
the Free plan). Restoring a database snapshot restores deleted audit rows; that
is acceptable for a disaster, not for a retention rollback.

## 10. Not in scope of this design

- No implementation.
- No scheduled run.
- No production execution.
- No change to migration 0015 or to the runtime role's grants.
