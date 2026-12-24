# ManguCodes Backup and Disaster-Recovery Implementation Roadmap

Status: Approved as design. Not yet operational. R-07 stays OPEN until restore proof exists.

This roadmap uses the council revisions: separate recovery repository, incremental scope, verified restores, offline copy, and no R-07 closure without evidence.

## Council-approved direction

- Keep recovery code in a separate private repository.
- Start with PostgreSQL, Firebase, and Git mirrors.
- Add attachments only after Forge read access is verified.
- Keep export, validation, and restore as separate modules.
- Add one encrypted offline copy outside GitHub and Cloudflare.
- Measure RPO and RTO only after real restore tests.
- Do not enable Object Lock until retention and deletion rules are approved.
- Require a real Firebase import test before claiming password recovery.
- Treat a successful upload as a transport step, not proof of recovery.

## Stage 1: Inventory and access

Goal: know every data source and every export permission.

Checklist:

- [ ] List all persistent data sources: Supabase, Firebase, Forge, GitHub, Railway, external services.
- [ ] Record owner, location, data classes, export method, retention, and restore procedure for each.
- [ ] Verify the exact Forge provider, object keys, list/read access, sizes, metadata, and versioning.
- [ ] Verify a dedicated read-only database backup identity or document why it is not possible.
- [ ] Confirm which Supabase schemas and settings are excluded from dumps.
- [ ] Confirm whether `supabase_vault` stores any secrets and preserve the Vault key if so.
- [ ] Confirm no external client uses the anon key or Data API.
- [ ] Add a backup acceptance requirement to every new persistent integration.

Exit gate: no unknown persistent data source and no unexplained export permission.

## Stage 2: Recovery foundation

Goal: create the control plane and prove encryption.

Checklist:

- [ ] Create private repository `Apollo-dev-ops/mangucodes-recovery`.
- [ ] Protect its default branch and require reviewed workflow changes.
- [ ] Create private R2 bucket `mangucodes-recovery-eu` in the EU jurisdiction.
- [ ] Generate an age key pair. Keep the private key offline in two separate locations.
- [ ] Store only the public recipient in GitHub Actions.
- [ ] Create bucket-scoped R2 API tokens for upload and restore.
- [ ] Create a Healthchecks.io monitor with email alerts and a 30-hour grace period.
- [ ] Upload one encrypted test object, download it, and decrypt it.
- [ ] Add an encrypted Git mirror of the recovery repository in R2.
- [ ] Write one short recovery runbook usable from a phone.

Exit gate: encrypted test object uploads, downloads, and decrypts.

## Stage 3: Core backups

Goal: scheduled exports for PostgreSQL, Firebase, and Git.

Checklist:

- [ ] Export PostgreSQL schema, data, roles, grants, RLS, functions, sequences, extensions, and migration history.
- [ ] Export Firebase user UIDs, emails, metadata, provider identities, custom claims, and hash parameters where exportable.
- [ ] Export Firebase configuration inventory, including OAuth settings and authorised domains.
- [ ] Mirror both application repositories with branches and tags.
- [ ] Verify Git LFS usage and include LFS objects if present.
- [ ] Generate a recovery manifest with run id, timestamps, checksums, and source versions.
- [ ] Encrypt every package before upload.
- [ ] Upload all packages to R2 and verify checksums.
- [ ] Send the heartbeat only after all required domains succeed.
- [ ] Fail the workflow if any required domain fails.
- [ ] Run a restore into an isolated PostgreSQL or Supabase-compatible environment.
- [ ] Run a Firebase import test and verify UIDs and supported password hashes.
- [ ] Verify zero public-role grants after database restore.
- [ ] Record measured RPO and RTO from the test.

Exit gate: scheduled exports, checksums, and successful isolated restores.

## Stage 4: File recovery

Goal: prove or replace attachment backup.

Checklist:

- [ ] Verify Forge list and read access.
- [ ] Record object count, byte total, content types, and checksums.
- [ ] Build an incremental mirror to R2 with stable source identifiers and manifests.
- [ ] Verify a full or representative attachment restore.
- [ ] If Forge access is not sufficient, design a transactional outbox and background replication worker.
- [ ] Do not claim file backup exists until the restore test passes.

Exit gate: full file inventory and sample or full restore verification.

## Stage 5: Operational proof

Goal: monitoring, retention, runbook, and drills.

Checklist:

- [ ] Document retention rules and confirm they fit inside R2 limits.
- [ ] Measure real dump and attachment sizes before finalising retention.
- [ ] Set R2 usage alerts at 7 GB and 9 GB.
- [ ] Run a monthly database restore drill.
- [ ] Run a quarterly full-platform recovery drill.
- [ ] Produce a one-page status summary with the latest verified backup per domain.
- [ ] Add an encrypted monthly offline copy outside GitHub and Cloudflare.
- [ ] Keep the December audit-history loss documented.
- [ ] Re-run the council review with test evidence.

Exit gate: measured recovery report and council reassessment. R-07 may close only after this gate.