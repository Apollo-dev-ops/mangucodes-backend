# Backup and restore drill (Stage 2 item 2.4)

Script: `scripts/backup.sh` (pg_dump custom format). Restore uses `pg_restore`.

## Drill (2026-12-25, local test database)

1. Backup: `mangucodes-20261225T065730Z.dump` written (9 users).
2. Restore into a fresh database `mangucodes_restore_test`.
3. Verify: `SELECT count(*) FROM users;` returned 9.
4. Dropped the restore database.

Result: restore proof successful. Production schedule (nightly) still needs
the owner's provider decision; the script is provider-agnostic.