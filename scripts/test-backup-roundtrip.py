#!/usr/bin/env python3
"""Prove the backup path works end to end.

This script does these steps:
1. Make a small test file.
2. Encrypt it with AGE_RECIPIENT.
3. Upload the encrypted file to the R2 bucket.
4. Download it again and compare the checksums.
5. Print the object key so the owner can decrypt it on their own computer.

The script never prints secret values. It leaves the object in the bucket so the
owner can run the decrypt step. The owner deletes it after the check.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

import boto3
from botocore.config import Config


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from env_loader import env, find_roots, load_env_files  # noqa: E402


def find_age_binary() -> str | None:
    for root in find_roots():
        for relative in (".tools/age/age", ".tools/age", ".tools/bin/age"):
            candidate = os.path.join(root, *relative.split("/"))
            if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
                return candidate
    return shutil.which("age")


def sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def stop(message: str) -> int:
    print(f"FAIL {message}")
    return 1


def main() -> int:
    load_env_files()

    missing = [
        name
        for name in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "AGE_RECIPIENT")
        if not env(name)
    ]
    if missing:
        return stop(f"missing values: {', '.join(missing)}")

    age_binary = find_age_binary()
    if not age_binary:
        return stop("the age tool was not found")

    bucket = env("R2_BUCKET")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    object_key = f"probes/roundtrip-{stamp}.txt.age"

    client = boto3.client(
        "s3",
        endpoint_url=f"https://{env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 2}),
    )

    with tempfile.TemporaryDirectory() as folder:
        plain = os.path.join(folder, "probe.txt")
        encrypted = plain + ".age"
        downloaded = os.path.join(folder, "downloaded.age")

        with open(plain, "w", encoding="utf-8") as handle:
            handle.write(f"ManguCodes backup round trip test. Time {stamp}.\n")

        environment = dict(os.environ)
        environment["PATH"] = os.path.dirname(age_binary) + os.pathsep + environment.get("PATH", "")
        encrypt = subprocess.run(
            [age_binary, "-r", env("AGE_RECIPIENT"), "-o", encrypted, plain],
            capture_output=True,
            timeout=120,
            env=environment,
        )
        if encrypt.returncode != 0:
            return stop(f"encrypt failed: {encrypt.stderr.decode('utf-8', 'replace')[:200]}")

        local_hash = sha256(encrypted)
        print(f"OK   encrypt: {os.path.getsize(encrypted)} bytes, sha256 {local_hash[:16]}...")

        try:
            client.upload_file(encrypted, bucket, object_key)
        except Exception as error:  # noqa: BLE001
            return stop(f"upload failed: {error}")
        print(f"OK   upload: s3://{bucket}/{object_key}")

        try:
            client.download_file(bucket, object_key, downloaded)
        except Exception as error:  # noqa: BLE001
            return stop(f"download failed: {error}")

        remote_hash = sha256(downloaded)
        if remote_hash != local_hash:
            return stop("the downloaded file does not match the uploaded file")
        print("OK   download: the file came back with the same sha256")

    print("")
    print("Next step, on your own computer with your private key:")
    print(f"  age -d -i mangucodes-recovery.agekey -o probe.txt roundtrip-{stamp}.txt.age")
    print(f"  download it from the bucket with: rclone copyto r2:{bucket}/{object_key} roundtrip-{stamp}.txt.age")
    print("  Then delete the object:")
    print(f"  rclone deletefile r2:{bucket}/{object_key}")
    print("  The plain text must read: ManguCodes backup round trip test.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
