# Audit-log retention job (Stage 2 item 2.6)

Retention window: 90 days. Script: `scripts/audit-retention.ts` (`--dry-run`, `--days=N`).
Runs as the database owner, not the runtime role (the runtime role has no
DELETE on `security_audit_log`).

## Dry run (2026-12-25, local test database)

```
[audit-retention] retention=0d cutoff=2026-12-25T06:56:44.320Z candidates=44 dryRun=true
[audit-retention] dry run: no rows deleted
```

## Real run (2026-12-25, local test database)

```
[audit-retention] retention=0d cutoff=2026-12-25T06:56:51.582Z candidates=44 dryRun=false
[audit-retention] deleted 44 rows
```

Production runs must use the owner connection string and a reviewed schedule
(cron or GitHub Actions). The runtime role cannot delete audit rows.