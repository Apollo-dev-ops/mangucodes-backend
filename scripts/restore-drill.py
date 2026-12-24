#!/usr/bin/env python3
"""Restore drill: prove that a nightly backup can be restored and is complete.

What it does
  1. Finds the newest backup in Cloudflare R2.
  2. Checks the file hash against the SHA256SUMS.txt of the same day.
  3. Decrypts it with your offline age private key.
  4. Loads the dump into a NEW database on a local Postgres 17.
  5. Compares the row count of every table with the live database.

Safety
  - It never writes to the live database. Against live it only runs
    SELECT count(*).
  - It refuses a target that is not on this machine, unless you pass
    --allow-remote-target.
  - It refuses a target that is the same as the live database.
  - It creates a new database with a time stamp in the name. It never
    drops an existing database.

Requirements: `age` 1.4.0 with `age-plugin-pq`, `psql` and `pg_restore` 17,
python3, and the boto3 package.

Usage
  python3 restore-drill.py --age-key ~/keys/mangucodes-recovery.agekey

  All options:
    --bucket NAME           R2 bucket (default: R2_BUCKET)
    --prefix PATH           R2 prefix (default: daily/)
    --age-key PATH          age private key file (or AGE_IDENTITY_FILE)
    --target-url URL        local Postgres admin URL
                            (default: postgresql://postgres@localhost:5432/postgres)
    --live-url URL          live database URL (default: SUPABASE_DATABASE_URL)
    --workdir DIR           where to put the files (default: temp folder)
    --max-drift-percent N   allowed row difference per table (default: 25)
    --skip-live             do not read the live database
    --keep                  keep the restored database and the files
    --allow-remote-target   allow a target that is not on this machine
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlparse

import boto3
from botocore.config import Config

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from env_loader import env, load_env_files  # noqa: E402

DUMP_NAME = "database.dump.age"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "0.0.0.0"}


def say(line: str = "") -> None:
    print(line, flush=True)


def fail(message: str, code: int = 1) -> None:
    say(f"FAIL  {message}")
    sys.exit(code)


def run(command: list[str], *, check: bool = True, quiet: bool = False) -> subprocess.CompletedProcess:
    """Run a program and collect its output."""
    result = subprocess.run(command, capture_output=True, text=True)
    if check and result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()[:600]
        fail(f"{command[0]} failed: {detail}")
    if not quiet and result.stdout.strip():
        say(result.stdout.strip())
    return result


def s3_client():
    return boto3.client(
        "s3",
        endpoint_url=f"https://{env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        config=Config(signature_version="s3v4"),
    )


def newest_backup(client, bucket: str, prefix: str) -> tuple[str, dict[str, int]]:
    """Return the newest dump key and the sizes of every file in its folder."""
    listing = client.list_objects_v2(Bucket=bucket, Prefix=prefix)
    objects = {
        item["Key"]: item["Size"]
        for item in listing.get("Contents", [])
        if item["Key"].endswith(DUMP_NAME)
    }
    if not objects:
        fail(f"no {DUMP_NAME} under s3://{bucket}/{prefix}")
    key = sorted(objects)[-1]
    folder = key.rsplit("/", 1)[0] + "/"
    same_day = client.list_objects_v2(Bucket=bucket, Prefix=folder)
    sizes = {item["Key"]: item["Size"] for item in same_day.get("Contents", [])}
    say(f"Newest backup: s3://{bucket}/{key} ({objects[key]} bytes)")
    return key, sizes


def download(client, bucket: str, key: str, workdir: str) -> tuple[str, str]:
    """Download the dump and its hash list. Return their local paths."""
    folder = key.rsplit("/", 1)[0] + "/"
    local_dump = os.path.join(workdir, DUMP_NAME)
    client.download_file(bucket, key, local_dump)
    manifest_key = folder + "SHA256SUMS.txt"
    local_manifest = os.path.join(workdir, "SHA256SUMS.txt")
    try:
        client.download_file(bucket, manifest_key, local_manifest)
    except Exception:  # noqa: BLE001
        fail(f"the hash list {manifest_key} is missing, so the file cannot be checked")
    return local_dump, local_manifest


def check_hash(local_dump: str, local_manifest: str) -> str:
    """Compare the hash of the dump with the list written by the backup job."""
    with open(local_manifest, encoding="utf-8") as handle:
        lines = [line.split() for line in handle if line.strip()]
    wanted = next((digest for digest, name in lines if name.endswith(DUMP_NAME)), None)
    if not wanted:
        fail(f"{DUMP_NAME} is not in the hash list")
    got = subprocess.run(
        ["sha256sum", local_dump], capture_output=True, text=True, check=True
    ).stdout.split()[0]
    if got != wanted:
        fail(f"hash mismatch: file {got[:16]}..., list {wanted[:16]}...")
    say(f"Hash matches the list: {got[:16]}...")
    return got


def decrypt(age_key: str, local_dump: str, workdir: str) -> str:
    """Decrypt the dump with the offline private key."""
    if not os.path.isfile(age_key):
        fail(f"age key not found at {age_key}")
    plain = os.path.join(workdir, "database.dump")
    binary = shutil.which("age") or os.environ.get("AGE_BIN", "")
    if not binary:
        fail("the age program is not found; put it on PATH or set AGE_BIN")
    version = subprocess.run([binary, "--version"], capture_output=True, text=True).stdout.strip()
    say(f"Using {binary} ({version})")
    result = subprocess.run(
        [binary, "--decrypt", "--identity", age_key, "--output", plain, local_dump],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        fail(f"decrypt failed: {(result.stderr or '').strip()[:400]}")
    say(f"Decrypted: {os.path.getsize(plain)} bytes")
    return plain


def check_target(target: str, live: str, allow_remote: bool) -> None:
    """Refuse a target that is not local, or that is the live database."""
    host = (urlparse(target).hostname or "").lower()
    if host not in LOCAL_HOSTS and not allow_remote:
        fail(
            f"target host {host!r} is not this machine. A drill must load into a "
            "local database. Pass --allow-remote-target only for a separate test server."
        )
    live_host = (urlparse(live).hostname or "").lower() if live else ""
    if live and host == live_host and urlparse(target).path == urlparse(live).path:
        fail("the target is the live database. Choose a local database.")


def psql(url: str, sql: str) -> str:
    """Run one SQL statement against the given URL and return the output."""
    command = [
        "psql", url, "--no-psqlrc", "--tuples-only", "--no-align", "--quiet",
        "--command", sql,
    ]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError((result.stderr or "").strip()[:400])
    return result.stdout.strip()


def create_database(target: str, name: str) -> str:
    """Create a new database on the local server and return its URL."""
    admin = urlparse(target)
    base = f"{admin.scheme}://"
    if admin.username:
        base += admin.username
        if admin.password:
            base += ":" + admin.password
        base += "@"
    base += admin.hostname or "localhost"
    if admin.port:
        base += f":{admin.port}"
    admin_url = base + "/" + (admin.path.lstrip("/") or "postgres")
    new_url = base + "/" + name
    try:
        psql(admin_url, f'CREATE DATABASE "{name}"')
    except RuntimeError as error:
        fail(f"cannot create the database {name}: {error}")
    say(f"Created database {name} on {admin.hostname or 'localhost'}")
    return new_url


def restore(dump: str, target_db_url: str) -> None:
    """Load the dump into the new database."""
    binary = shutil.which("pg_restore")
    if not binary:
        fail("pg_restore is not found; install Postgres 17 client tools")
    result = subprocess.run(
        [binary, "--no-owner", "--no-privileges", "--dbname", target_db_url, dump],
        capture_output=True,
        text=True,
    )
    errors = [line for line in (result.stderr or "").splitlines() if line.strip()]
    if result.returncode != 0:
        say(f"pg_restore reported {len(errors)} message(s). The first ones:")
        for line in errors[:8]:
            say("  " + line)
    else:
        say("pg_restore finished with no errors")


def table_counts(url: str) -> dict[str, int]:
    """Read the row count of every normal table in schema public."""
    sql = (
        "SELECT format('%I.%I', schemaname, relname), "
        "COALESCE(n_live_tup, 0) FROM pg_stat_user_tables ORDER BY 1"
    )
    counts: dict[str, int] = {}
    try:
        output = psql(url, sql)
    except RuntimeError:
        return counts
    for line in output.splitlines():
        if "|" not in line:
            continue
        name, value = line.split("|", 1)
        counts[name] = int(value or 0)
    return counts


def exact_counts(url: str) -> dict[str, int]:
    """Count the rows of every table with SELECT count(*)."""
    sql = (
        "SELECT format('%I.%I', schemaname, relname) FROM pg_stat_user_tables ORDER BY 1"
    )
    try:
        names = [line for line in psql(url, sql).splitlines() if line.strip()]
    except RuntimeError:
        return {}
    counts: dict[str, int] = {}
    for name in names:
        try:
            counts[name] = int(psql(url, f"SELECT count(*) FROM {name}") or 0)
        except RuntimeError:
            counts[name] = -1
    return counts


def compare(restored: dict[str, int], live: dict[str, int], max_drift: float) -> bool:
    """Print a table of counts and say if the restore looks complete."""
    say()
    say(f"{'table':<40}{'restored':>10}{'live':>10}{'drift':>10}  state")
    say("-" * 78)
    missing, drift, empty = [], [], []
    for name in sorted(set(restored) | set(live)):
        got = restored.get(name)
        want = live.get(name)
        if got is None:
            missing.append(name)
            state = "MISSING IN RESTORE"
            got_text, want_text, drift_text = "-", str(want), "-"
        elif want is None:
            state = "not in live"
            got_text, want_text, drift_text = str(got), "-", "-"
        elif want == 0:
            state = "ok" if got == 0 else "live is empty"
            got_text, want_text, drift_text = str(got), "0", "-"
        else:
            percent = abs(got - want) * 100.0 / want
            drift_text = f"{percent:.0f}%"
            got_text, want_text = str(got), str(want)
            if percent > max_drift:
                state = "DRIFT TOO BIG"
                drift.append(name)
            else:
                state = "ok"
        if got == 0 and (want or 0) > 0:
            empty.append(name)
        say(f"{name:<40}{got_text:>10}{want_text:>10}{drift_text:>10}  {state}")
    say()
    say(f"Tables restored: {len(restored)}, tables in live: {len(live)}")
    if missing:
        say("Tables missing in the restore: " + ", ".join(missing))
    if drift:
        say(f"Tables over {max_drift:.0f}% drift: " + ", ".join(drift))
    if empty:
        say("Tables restored empty but not empty in live: " + ", ".join(empty))
    ok = not missing and not drift and not empty
    say("RESULT: " + ("PASS" if ok else "CHECK"))
    return ok


def main() -> int:
    load_env_files()
    parser = argparse.ArgumentParser(description="Restore the newest backup and compare it with live.")
    parser.add_argument("--bucket", default=env("R2_BUCKET"))
    parser.add_argument("--prefix", default="daily/")
    parser.add_argument("--age-key", default=env("AGE_IDENTITY_FILE") or "mangucodes-recovery.agekey")
    parser.add_argument("--target-url", default="postgresql://postgres@localhost:5432/postgres")
    parser.add_argument("--live-url", default=env("SUPABASE_DATABASE_URL"))
    parser.add_argument("--workdir", default="")
    parser.add_argument("--max-drift-percent", type=float, default=25.0)
    parser.add_argument("--skip-live", action="store_true")
    parser.add_argument("--keep", action="store_true")
    parser.add_argument("--allow-remote-target", action="store_true")
    args = parser.parse_args()

    bucket = args.bucket
    if not bucket:
        fail("no bucket. Set R2_BUCKET or pass --bucket")

    live = "" if args.skip_live else args.live_url
    check_target(args.target_url, live, args.allow_remote_target)

    workdir = args.workdir or tempfile.mkdtemp(prefix="mangucodes-drill-")
    os.makedirs(workdir, exist_ok=True)
    say(f"Work folder: {workdir}")
    say()

    client = s3_client()
    key, sizes = newest_backup(client, bucket, args.prefix)
    local_dump, local_manifest = download(client, bucket, key, workdir)
    digest = check_hash(local_dump, local_manifest)
    plain = decrypt(args.age_key, local_dump, workdir)

    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d_%H%M%S")
    name = f"mangucodes_drill_{stamp}"
    target_url = create_database(args.target_url, name)
    restore(plain, target_url)

    restored = exact_counts(target_url)
    if not restored:
        fail("the restored database has no tables. The dump is empty or the load failed.")

    ok = True
    if live:
        live_counts = exact_counts(live)
        if not live_counts:
            say("WARN  could not read the live database; compare skipped")
        else:
            ok = compare(restored, live_counts, args.max_drift_percent)
    else:
        say(f"Restored {len(restored)} table(s). Live compare skipped.")

    say()
    say("Backup: " + f"s3://{bucket}/{key}")
    say("Hash:   " + digest)
    say("Target: " + target_url)
    if args.keep:
        say("Kept the database and the files for you to look at.")
    else:
        say("To look at the restored data: --keep")
        try:
            psql(args.target_url, f'DROP DATABASE IF EXISTS "{name}"')
            say("Removed the restored database.")
        except RuntimeError as error:
            say(f"Could not remove the database: {error}")
        shutil.rmtree(workdir, ignore_errors=True)
        say("Removed the work folder.")

    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
