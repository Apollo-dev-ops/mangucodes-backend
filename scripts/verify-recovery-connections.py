#!/usr/bin/env python3
"""Read-only checks for the Phase 2 backup accounts.

This script never uploads, creates, or deletes anything.
It prints OK, MISSING, or FAIL for each account.
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

import boto3
from botocore.config import Config
from google.auth.transport.requests import Request
from google.oauth2 import service_account


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from env_loader import env, find_roots, load_env_files  # noqa: E402


def present(name: str) -> bool:
    return bool(env(name))


def report(label: str, state: str, detail: str) -> None:
    print(f"{state:7} {label}: {detail}")


def http_json(url: str, headers: dict[str, str], timeout: int = 20) -> tuple[int, dict]:
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
            try:
                return response.status, json.loads(body)
            except json.JSONDecodeError:
                return response.status, {"body": body[:300]}
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", "replace")
        try:
            return error.code, json.loads(body)
        except json.JSONDecodeError:
            return error.code, {"body": body[:300]}


def check_app_storage() -> None:
    """Primary application bucket. Read-only list of one key. No write, no probe file."""
    names = ("R2_ACCESS_KEY_ID2", "R2_SECRET_ACCESS_KEY2", "R2_BUCKET2")
    missing = [name for name in names if not env(name)]
    if not env("R2_ACCOUNT_ID2") and not env("R2_ACCOUNT_ID"):
        missing.append("R2_ACCOUNT_ID2 or R2_ACCOUNT_ID")
    if missing:
        report("R2 app", "MISSING", ", ".join(missing))
        return
    account = env("R2_ACCOUNT_ID2") or env("R2_ACCOUNT_ID")
    bucket = env("R2_BUCKET2")
    if bucket == env("R2_BUCKET"):
        report("R2 app", "FAIL", "the application bucket name equals the recovery bucket name")
        return
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
        aws_access_key_id=env("R2_ACCESS_KEY_ID2"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY2"),
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 2}),
    )
    try:
        client.head_bucket(Bucket=bucket)
        report("R2 app", "OK", f"bucket {bucket} is reachable with its own token")
    except Exception as error:  # noqa: BLE001
        report("R2 app", "FAIL", str(error)[:240])


def check_r2() -> None:
    names = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")
    missing = [name for name in names if not env(name)]
    if missing:
        report("R2", "MISSING", ", ".join(missing))
        return
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 2}),
    )
    try:
        client.list_objects_v2(Bucket=env("R2_BUCKET"), MaxKeys=1)
        report("R2", "OK", f"bucket {env('R2_BUCKET')} is readable")
    except Exception as error:  # noqa: BLE001
        report("R2", "FAIL", str(error)[:240])


def check_github() -> None:
    token = env("GITHUB_TOKEN") or env("GH_TOKEN")
    owner = env("GITHUB_OWNER") or "Apollo-dev-ops"
    repo = "mangucodes-recovery"
    if not token:
        report("GitHub", "MISSING", "GITHUB_TOKEN")
        return
    status, body = http_json(
        f"https://api.github.com/repos/{owner}/{repo}",
        {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
    )
    if status == 200:
        report("GitHub", "OK", f"{owner}/{repo} exists")
    elif status == 404:
        report("GitHub", "FAIL", f"{owner}/{repo} not found")
    else:
        report("GitHub", "FAIL", f"HTTP {status}: {str(body)[:200]}")


def check_healthchecks() -> None:
    key = env("HEALTHCHECKS_API_KEY")
    ping_url = env("HEALTHCHECKS_PING_URL")
    missing = [name for name, value in (("HEALTHCHECKS_API_KEY", key), ("HEALTHCHECKS_PING_URL", ping_url)) if not value]
    if missing:
        report("Healthchecks", "MISSING", ", ".join(missing))
        return
    status, body = http_json(
        "https://healthchecks.io/api/v3/checks/",
        {"X-Api-Key": key},
    )
    if status != 200:
        report("Healthchecks", "FAIL", f"API HTTP {status}: {str(body)[:200]}")
        return
    checks = body.get("checks", [])
    if any(ping_url in str(check) or check.get("name") == "mangucodes-nightly-backup" for check in checks):
        report("Healthchecks", "OK", "nightly backup check found")
    else:
        report("Healthchecks", "FAIL", "check name not found")


def firebase_payload(raw: str) -> dict:
    """Accept raw JSON, base64 of the JSON, or a path to the key file."""
    text = raw.strip()
    if len(text) < 20:
        raise ValueError("the value looks like a placeholder, not a service account JSON")
    if text.startswith("{"):
        return json.loads(text)
    try:
        decoded = base64.b64decode(text, validate=False).decode("utf-8").strip()
        if decoded.startswith("{"):
            return json.loads(decoded)
    except Exception:  # noqa: BLE001
        pass
    path = os.path.expanduser(text)
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    raise ValueError("not raw JSON, base64 JSON, or a path to a JSON file")


FIREBASE_REQUIRED = ("type", "project_id", "private_key", "client_email", "token_uri")


def check_firebase() -> None:
    raw = env("FIREBASE_SERVICE_ACCOUNT_JSON")
    project = env("FIREBASE_PROJECT_ID")
    if not raw or not project:
        missing = [name for name in ("FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_PROJECT_ID") if not env(name)]
        report("Firebase", "MISSING", ", ".join(missing))
        return

    try:
        data = firebase_payload(raw)
    except Exception as error:  # noqa: BLE001
        report("Firebase", "FAIL", f"service account JSON is invalid: {error}")
        return

    missing_keys = [key for key in FIREBASE_REQUIRED if not str(data.get(key, "")).strip()]
    if missing_keys:
        report("Firebase", "FAIL", f"service account JSON lacks: {', '.join(missing_keys)}")
        return
    if data["type"] != "service_account":
        report("Firebase", "FAIL", f"type is {data['type']!r}, not 'service_account'")
        return
    if "BEGIN PRIVATE KEY" not in str(data["private_key"]):
        report("Firebase", "FAIL", "private_key is not a PEM key")
        return
    key_project = str(data["project_id"]).strip()

    try:
        credentials = service_account.Credentials.from_service_account_info(
            data,
            scopes=["https://www.googleapis.com/auth/cloud-platform"],
        )
        credentials.refresh(Request())
    except Exception as error:  # noqa: BLE001
        report("Firebase", "FAIL", f"the key cannot get a token: {str(error)[:200]}")
        return

    headers = {"Authorization": f"Bearer {credentials.token}"}
    auth_status, auth_body = http_json(
        f"https://identitytoolkit.googleapis.com/v1/projects/{project}/accounts:batchGet?maxResults=1",
        headers,
    )
    if auth_status == 200:
        users = auth_body.get("users", [])
        note = "" if key_project == project else f"; the key belongs to project {key_project}"
        report(
            "Firebase",
            "OK",
            f"user export works for {project} ({len(users)} account(s) in the first page){note}",
        )
        return

    if key_project != project:
        report(
            "Firebase",
            "FAIL",
            f"the key belongs to project {key_project!r}, but the app uses {project!r}. "
            f"User export for {project} is denied (HTTP {auth_status}). Make the key inside {project}.",
        )
        return

    report(
        "Firebase",
        "FAIL",
        f"user export for {project} is denied (HTTP {auth_status}): {str(auth_body)[:160]}",
    )


def find_age_binary() -> str | None:
    for root in find_roots():
        for relative in (".tools/age/age", ".tools/age", ".tools/bin/age"):
            candidate = os.path.join(root, *relative.split("/"))
            if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
                return candidate
    return shutil.which("age")


def check_age() -> None:
    recipient = env("AGE_RECIPIENT")
    if not recipient:
        report("age", "MISSING", "AGE_RECIPIENT is not set")
        return
    if "AGE-SECRET-KEY" in recipient.upper():
        report("age", "FAIL", "AGE_RECIPIENT holds the PRIVATE key. Remove it and make a new key pair.")
        return
    if not re.fullmatch(r"age1[0-9a-z]+", recipient):
        report("age", "FAIL", f"AGE_RECIPIENT has {len(recipient)} characters and is not an age public key.")
        return
    age_binary = find_age_binary()
    if not age_binary:
        report("age", "OK", "public recipient format is valid (age tool not found, so not tested)")
        return
    kind = "post-quantum" if recipient.startswith("age1pq1") else "legacy X25519, not post-quantum"
    try:
        with tempfile.TemporaryDirectory() as folder:
            output = os.path.join(folder, "probe.age")
            environment = dict(os.environ)
            environment["PATH"] = os.path.dirname(age_binary) + os.pathsep + environment.get("PATH", "")
            result = subprocess.run(
                [age_binary, "-r", recipient, "-o", output],
                input=b"phase-2 probe",
                capture_output=True,
                timeout=60,
                env=environment,
            )
            if result.returncode == 0 and os.path.getsize(output) > 0:
                report("age", "OK", f"encryption to the public key works ({kind}, {len(recipient)} characters)")
            else:
                report("age", "FAIL", result.stderr.decode("utf-8", "replace")[:200])
    except Exception as error:  # noqa: BLE001
        report("age", "FAIL", str(error)[:200])


def main() -> int:
    load_env_files()
    check_app_storage()
    check_r2()
    check_github()
    check_healthchecks()
    check_firebase()
    check_age()
    if not env("SUPABASE_DATABASE_URL"):
        report("Supabase", "MISSING", "SUPABASE_DATABASE_URL")
    else:
        report("Supabase", "OK", "database URL is set")
    return 0


if __name__ == "__main__":
    sys.exit(main())
