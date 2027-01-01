# Phase 2 Recovery Foundation Status

Date: 2026-12-24

## Verified today

Read-only checker: `work/backend/scripts/verify-recovery-connections.py`

```
MISSING Forge: BUILT_IN_FORGE_API_URL, BUILT_IN_FORGE_API_KEY
OK      R2: bucket mangucodes-recovery-eu is readable
OK      GitHub: Apollo-dev-ops/mangucodes-recovery exists
OK      Healthchecks: nightly backup check found
OK      Firebase: user export works for ecodev-a8122 (1 account(s) in the first page)
OK      age: encryption to the public key works (post-quantum, 1959 characters)
OK      Supabase: database URL is set
```

The Firebase key now belongs to the right project. The checker reads the whole user list of `ecodev-a8122` and gets a reply.

Note (2026-12-24): Manus Forge is no longer used for application files. The checker now proves the primary application R2 bucket with the "2" variables instead of Forge. The recovery bucket check is unchanged.

Encrypted round trip: `work/backend/scripts/test-backup-roundtrip.py`

```
OK   encrypt: 1717 bytes, sha256 6314806101e36485...
OK   upload: s3://mangucodes-recovery-eu/probes/roundtrip-20261224T154558Z.txt.age
OK   download: the file came back with the same sha256
```

Nightly workflow run (run 51623879641, `success`, 1m35s):

```
OK   Dump the database            (pg_dump 17 against Postgres 17.12)
OK   Export the Firebase users    (8 users, all 8 with password hash and salt)
OK   Encrypt with age             (age 1.4.0 with age-plugin-pq)
OK   Upload to Cloudflare R2
OK   Remove files older than 30 days
OK   Report success to Healthchecks
```

Objects in the bucket after that run:

```
daily/2026/12/24/database.dump.age          1296439 bytes
daily/2026/12/24/firebase-users.json.gz.age    3261 bytes
daily/2026/12/24/SHA256SUMS.txt               181 bytes
```

I downloaded both objects again. Each sha256 matches the list, and each file starts with `age-encryption.org/v1`. I did not decrypt them: the private key is not here.

## Completed

- [x] `age` 1.4.0 at `.tools/age`, `gh` 2.108.0 at `.tools/gh`, Python venv at `.tools/venv`.
- [x] Account setup guide: `PHASE_2_ACCOUNT_SETUP.md`.
- [x] Read-only checker: `scripts/verify-recovery-connections.py`. It reads `mangucodes/.env`.
- [x] Round trip test: `scripts/test-backup-roundtrip.py`.
- [x] Shared .env reader: `scripts/env_loader.py`. It handles values that span several lines.
- [x] Private repository `Apollo-dev-ops/mangucodes-recovery`, default branch `main`.
- [x] R2 bucket `mangucodes-recovery-eu` is readable and writable.
- [x] Healthchecks check `mangucodes-nightly-backup` exists.
- [x] age post-quantum public key works (`age1pq1...`, 1959 characters).
- [x] All 10 repository secrets are set, including `FIREBASE_SERVICE_ACCOUNT_JSON`.
- [x] Firebase export works and keeps password hashes and salts.
- [x] Nightly workflow `.github/workflows/nightly-backup.yml` runs at 02:00 UTC and on demand. It passed on a manual run.
- [x] Workflow, scripts, and docs are committed in the recovery repository.
- [x] Encryption, upload, download, and hash check work end to end.
- [x] Restore drill written: `scripts/restore-drill.py` and `docs/RESTORE_DRILL.md`. It takes the newest backup from R2, checks the hash, decrypts, loads into a new local Postgres 17 database, and compares row counts with live (read only).
- [x] Restore drill tested on 2026-12-24 with a throw-away age key and a made-up three-table database. First run: `RESULT: PASS`, exit 0, all counts equal. Second run after 100 new live rows: `RESULT: CHECK`, exit 2, `public.users 100 vs 200, DRIFT TOO BIG`. The remote-target guard also refused a non-local target.

## Not done yet

- [ ] Run `scripts/restore-drill.py` on the owner's computer with the real age private key, against the real `daily/` backup. R-07 stays open until this run prints `RESULT: PASS`.
- [ ] Delete the test object `probes/roundtrip-20261224T154558Z.txt.age`.
- [ ] Save the Forge URL and key: `BUILT_IN_FORGE_API_URL`, `BUILT_IN_FORGE_API_KEY`. Forge only works inside the Manus environment.
- [ ] Run the full restore drill on an isolated Supabase project.

## Decisions made

1. Branch protection is deferred. The repository stays private and has no protection. Only the owner has write access. Do not add collaborators. Revisit this on a paid plan.
2. The workflow and the restore machine must use `age` 1.4.0 with `age-plugin-pq`. The Ubuntu package cannot open a post-quantum file.
3. `pg_dump` and `pg_restore` must be version 17, because the database runs Postgres 17.12.
4. `FIREBASE_SERVICE_ACCOUNT_JSON` is stored as base64 in the repository secret. The local `.env` may hold raw JSON over several lines; the shared loader reads both.
5. Backups are kept 30 days. One folder per day: `daily/YYYY/MM/DD/`.

## Next step

Decrypt one nightly object on your own computer, then delete the test object. After that, run the restore drill on a new, separate Supabase project.
