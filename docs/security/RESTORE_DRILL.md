# Restore Drill

Purpose: prove that the newest nightly backup can be decrypted and loaded, and that it holds the same tables and rows as the live database. Run this on your own computer. It does not touch production.

## What you need

- `age` 1.4.0, with `age-plugin-pq` in the same folder or on `PATH`.
- Postgres 17 client tools: `psql` and `pg_restore`. Version 17 is required, because the database runs 17.12. On macOS: `brew install postgresql@17`. On Windows: the Postgres 17 installer, then add `C:\Program Files\PostgreSQL\17\bin` to `PATH`.
- A local Postgres 17 server that is empty. A Docker container is fine:
  `docker run -d --name drill -e POSTGRES_PASSWORD=drill -p 5432:5432 postgres:17`
- python3 with `boto3`: `python3 -m pip install boto3`.
- The offline age private key, for example `mangucodes-recovery.agekey`.
- The values `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `SUPABASE_DATABASE_URL`, in your shell or in `.env` next to the script.

## Run it

```bash
cd work/backend
export AGE_IDENTITY_FILE=$HOME/keys/mangucodes-recovery.agekey
python3 scripts/restore-drill.py
```

Useful options:

```bash
--target-url postgresql://postgres:drill@localhost:5432/postgres   # your empty local server
--live-url                                             # default SUPABASE_DATABASE_URL
--skip-live                                            # no live compare at all
--prefix daily/                                        # where to look in R2
--max-drift-percent 25                                 # allowed row difference per table
--keep                                                 # keep the restored database
```

## What it does, step by step

1. Lists `daily/` in the bucket and takes the newest `database.dump.age`.
2. Downloads that file and the `SHA256SUMS.txt` of the same day.
3. Compares the sha256. A mismatch stops the run.
4. Decrypts the file with your age key.
5. Creates a new database on your local server, named `mangucodes_drill_<time>`. It never drops a database that already exists.
6. Loads the dump with `pg_restore --no-owner --no-privileges`.
7. Counts the rows of every table in the restored database.
8. Counts the rows of the same tables in the live database. Against live it only runs `SELECT count(*)`.
9. Prints a table with `restored`, `live`, `drift` and a state.
10. Deletes the restored database and the temporary folder, unless you pass `--keep`.

## How to read the result

- `RESULT: PASS` and exit code 0: every table is there, and every row count is within the allowed drift. This is the restore evidence for R-07.
- `RESULT: CHECK` and exit code 2: read the table. `MISSING IN RESTORE` means a table did not come back. `DRIFT TOO BIG` means the row count is far from live. `Tables restored empty but not empty in live` means data is missing.
- A drift on a table that grows all day is normal. Re-run with `--max-drift-percent 50` if the backup is a day old and the table changes fast.

## Safety rules

- The target must be on this machine. The script refuses a remote target, unless you pass `--allow-remote-target` on purpose.
- The script refuses a target that is the live database.
- It creates the database. It never drops an existing one. The only `DROP` is the one it runs on the name it made itself, and only when you did not pass `--keep`.
- Against live, it only reads. No writes, no schema changes.
- To look at the restored data, pass `--keep`, then open the database by the name the script prints.

## Restoring the Firebase users

The same folder holds `firebase-users.json.gz.age`. This drill checks the database only. To check the user file, run:

```bash
age --decrypt --identity $HOME/keys/mangucodes-recovery.agekey \
    -o firebase-users.json.gz firebase-users.json.gz.age
gunzip -k firebase-users.json.gz
python3 -c "import json;d=json.load(open('firebase-users.json'));print(d['count'],'users')"
```

Compare the number with the user count in the Firebase console. Do not leave the decrypted file on disk.

## Do not use this to restore production

This drill loads a copy into a new local database. A real recovery follows `RECOVERY_RUNBOOK_ONE_PAGE.md` and always starts in an isolated environment.
