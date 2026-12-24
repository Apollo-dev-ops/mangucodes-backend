# Phase 2 Account Setup

Date: 2026-12-24

This page lists the accounts and keys that Phase 2 needs. It follows the approved roadmap. Do not paste secret values into chat. Save them in Freebuff under **Settings → Project settings → Secrets**.

## Tools ready in this workspace

- `age` 1.4.0: `.tools/age/age` and `.tools/age/age-keygen`
- `gh` 2.108.0: `.tools/gh`
- Python verifier environment: `.tools/venv` with `boto3`, `google-auth`, and `requests`

## Accounts and secrets

| Account | Why it is needed | Where to set it up | Secret names |
| --- | --- | --- | --- |
| Manus Forge | File storage, LLM, image, data API, notifications | Manus project settings, or the Railway service variables | `BUILT_IN_FORGE_API_URL`, `BUILT_IN_FORGE_API_KEY` |
| Cloudflare R2 | Encrypted backup bucket | https://dash.cloudflare.com/?to=/:account/r2/overview | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` |
| GitHub | Private recovery repository and Actions secrets | https://github.com/new | `GITHUB_TOKEN`, `GITHUB_OWNER` |
| Healthchecks.io | Nightly backup dead-man switch | https://healthchecks.io/ | `HEALTHCHECKS_API_KEY`, `HEALTHCHECKS_PING_URL` |
| Firebase | User export and password-hash export | Google Cloud console → IAM → Service Accounts | `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID` |
| age | Encrypt every backup before upload | Your own computer, not this VM | `AGE_RECIPIENT` |

## Step 1: Manus Forge

1. Sign in at https://manus.im/.
2. Open the ManguCodes project.
3. Open project settings or environment variables.
4. Copy `BUILT_IN_FORGE_API_KEY` and `BUILT_IN_FORGE_API_URL`.
5. If the project does not show them, open the Railway service for `mangucodes-backend` and check its variables.
6. Save both values as project secrets.

Important: a normal Manus API key from `https://manus.im/app#settings/developers` is not the same as the project Forge key. Forge is a built-in service for Manus projects. If you cannot find a Forge key, stop and tell me. Do not create a normal Manus API key and assume it will work.

## Step 2: Cloudflare R2

1. Create or sign in to a Cloudflare account.
2. Open **R2 object storage** and enable R2.
3. Create a bucket named `mangucodes-recovery-eu`.
4. Select the EU jurisdiction.
5. Leave public access off. Do not enable an `r2.dev` URL.
6. Open **Manage R2 API Tokens** and create an **Account API token**.
7. Give it **Object Read & Write** permission.
8. Scope it to `mangucodes-recovery-eu` only.
9. Copy the **Access Key ID**, **Secret Access Key**, and your **Account ID**.
10. Save them as project secrets.

## Step 3: GitHub

1. Create a private repository named `Apollo-dev-ops/mangucodes-recovery`.
2. Do not add a README, licence, or gitignore yet. The recovery code will fill it.
3. Protect the default branch. Require a pull request and review for workflow changes.
4. Create a fine-grained token for this repository with **Administration: Read and write**, **Contents: Read and write**, and **Secrets: Read and write**.
5. Save the token as `GITHUB_TOKEN` and set `GITHUB_OWNER` to `Apollo-dev-ops`.

Branch protection is not available on this repository yet. GitHub returns: "Upgrade to GitHub Pro or make this repository public to enable this feature." The account is on the free plan and the repository is private. To get protection, do one of these:

- Make the repository public. The backups are encrypted, so this is safe.
- Upgrade the account to GitHub Pro.

Until then, only the owner has write access to the repository. Do not add collaborators.

## Step 4: Healthchecks.io

1. Create an account at https://healthchecks.io/.
2. Create a project named `ManguCodes Recovery`.
3. Add a check named `mangucodes-nightly-backup`.
4. Set the period to 24 hours.
5. Set the grace time to 6 hours. The alert then fires after 30 hours without a ping.
6. Add an email integration and confirm the email.
7. Copy the check ping URL and the project API key.
8. Save them as `HEALTHCHECKS_PING_URL` and `HEALTHCHECKS_API_KEY`.

## Step 5: Firebase service account

The Firebase project for ManguCodes is `ecodev-a8122`. This is the value of `FIREBASE_PROJECT_ID`. Make the key inside this project. A key from another project cannot read the users of `ecodev-a8122`. You can spot this error: the key works, but the user export returns "INSUFFICIENT_PERMISSION".

1. Open the Google Cloud console for project `ecodev-a8122`.
2. Go to **IAM & Admin → Service Accounts**.
3. Create a service account named `mangucodes-backup`.
4. Grant the smallest role that can read Authentication users and export them. Start with **Firebase Authentication Viewer**.
5. Create a JSON key for the service account. Your computer downloads a file, for example `mangucodes-backup.json`.
6. Turn the file into one base64 line. A secret is a single line, so raw JSON is awkward to paste. Run one command on your computer:

   macOS or Linux:

   ```sh
   base64 -w0 mangucodes-backup.json > mangucodes-backup.b64
   ```

   Windows PowerShell:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("mangucodes-backup.json")) | Set-Content -NoNewline mangucodes-backup.b64
   ```

7. Open `mangucodes-backup.b64` and copy all of it. Paste it as the value of `FIREBASE_SERVICE_ACCOUNT_JSON`.
8. Save the project ID as `FIREBASE_PROJECT_ID`.
9. Delete `mangucodes-backup.json` and `mangucodes-backup.b64` from your computer.

The checker also accepts raw JSON on one line, or a path to the JSON file. Base64 is the safest way to paste a secret.

Do not save the JSON over several lines inside single quotes. Some programs read such a value as one broken line. Use one base64 line instead. `scripts/env_loader.py` can still read an old multi-line value, but base64 is the safer form.

The export must use the Identity Toolkit export path, not only `listUsers`. `listUsers` does not return password hashes.

## Step 6: age key pair

Run this on your own computer, not in this cloud VM:

```sh
age-keygen -o mangucodes-recovery.agekey
age-keygen -y mangucodes-recovery.agekey
```

1. Keep `mangucodes-recovery.agekey` offline in two separate places.
2. Never commit it or upload it to GitHub.
3. Save only the public key as `AGE_RECIPIENT`. Never save the private key.
4. Two kinds of public key exist:
   - Post-quantum hybrid key: starts with `age1pq1` and has about 1959 characters. This is the default in age 1.4.0 and later. It is the better choice.
   - Classic key: starts with `age1` and has 62 characters. It is not safe against future quantum computers.
5. Keep the `age` tool at version 1.3.0 or later. Older versions cannot use a post-quantum key.
6. Both kinds work with this backup. Use the post-quantum key if you have one.

## Step 7: Check the connections

After you save the secrets, run:

```sh
cd work/backend
../../.tools/venv/bin/python scripts/verify-recovery-connections.py
```

The checker only reads. It does not upload, create, or delete anything.

## Exit gate

Phase 2 is complete when:

- [ ] The Forge key can read a presigned storage URL.
- [ ] The R2 token can list the recovery bucket.
- [ ] The private GitHub repository exists and branch protection is on.
- [ ] The Healthchecks check exists with email alerts.
- [ ] The Firebase service account can read the project.
- [ ] `AGE_RECIPIENT` is set and the private key is offline.
- [ ] One encrypted test object uploads, downloads, and decrypts.
