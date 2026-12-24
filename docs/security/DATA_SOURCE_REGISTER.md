# ManguCodes Data Source Register

Status: Phase 1 inventory. Read-only findings from 2026-12-23.

This register lists every known persistent data source. Add a new row before any new storage or identity provider goes live.

## Sources

| Source | Owner | Location | Data classes | Export method | Read access verified | Backup status |
| --- | --- | --- | --- | --- | --- | --- |
| Supabase PostgreSQL | Database owner | aws-1-eu-west-1.pooler.supabase.com | Application tables, RLS, policies, roles, audit log | pg_dump via session pooler | Yes (owner connection) | Not yet scheduled |
| Firebase Authentication | Firebase project owner | Firebase project | User UIDs, emails, metadata, provider identities, custom claims, password hashes | Firebase CLI / Admin SDK export | Not yet verified | Not yet scheduled |
| Cloudflare R2 primary application bucket | Application owner | Bucket named by `R2_BUCKET2` | User uploads, avatars, chat and community files, learning resource PDFs | S3 API, bucket-scoped token | Configured in code (`server/storage/primary.ts`), not yet verified against a live bucket | Not scheduled; files are reloadable by users |
| Cloudflare R2 recovery bucket | Application owner | `mangucodes-recovery-eu` | Encrypted database backups and restore material | S3 API, bucket-scoped token, age decryption offline | Yes (`scripts/verify-recovery-connections.py`) | Nightly encrypted backup workflow |
| GitHub repositories | Repository owner | Apollo-dev-ops/mangucodes-app, mangucodes-backend | Source code, workflows, configuration | Git mirror | Yes | Not yet scheduled |
| Railway service | Railway project owner | mangucodes-backend | Service config, env var names, domains, volumes | Manual inventory / Railway API | Not yet verified | Not yet scheduled |
| Supabase Vault | Database owner | vault.secrets | Secrets | SQL export | Yes (0 rows found) | Not applicable |

## Findings

- `supabase_vault` extension version 0.3.2 is installed. `vault.secrets` contains 0 rows. No Vault key recovery is required at this time.
- No external client uses the Supabase anon key or Data API in the last 24 hours of logs.
- Migration 0016 is applied. `anon` and `authenticated` hold 0 grants on public tables and functions.
- Application file storage moved from Manus Forge to a dedicated Cloudflare R2 bucket on 2026-12-24. The encrypted backup bucket is separate and unchanged. See `STORAGE_TWO_BUCKET_ARCHITECTURE.md`.
- Firebase export identity and password-hash import are not yet tested.

## Phase 1 status

Completed:

- [x] List all persistent data sources.
- [x] Record owner, location, data classes, export method, and status for each.
- [x] Verify `supabase_vault`: extension installed, 0 secrets.
- [x] Confirm migration 0016 is applied (0 grants).
- [x] Confirm no external client uses the anon key or Data API in recent logs.

Deferred:

- [x] Replace Manus Forge file storage with the primary Cloudflare R2 bucket. The old provider is no longer used for application files.
- [ ] Dedicated read-only database backup identity: not created. Requires separate approval before any database change.
- [ ] Firebase export identity: only `FIREBASE_WEB_API_KEY` is present. No service account or Admin SDK credentials exist.

Open actions:

- [ ] Run `scripts/verify-storage-buckets.ts` with the live primary bucket keys, then do one real upload, approval and download.
- [ ] Set a Cloudflare R2 usage alert at 7 GB and 9 GB as a second guard. The application counters are an estimate only.
- [ ] Verify or document the dedicated read-only database backup identity (pending approval).
- [ ] Verify Firebase export identity and minimum IAM permissions (pending credentials).
- [ ] Add backup acceptance requirement to every new persistent integration.
- [ ] Update this register whenever a source changes.