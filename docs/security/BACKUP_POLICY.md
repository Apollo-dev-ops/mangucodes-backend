# Backup Policy (F-05)

## Status

Verified 2026-12-22. Logical backup and restore drill passed with 0 row-count mismatches.

## Logical Backup

- **Tables:** 90 public tables
- **Rows:** 15,793
- **Restore drill:** cloned `backup_verify` schema, 0 row-count mismatches, schema dropped after verification.
- **Evidence:** `backups/<timestamp>/manifest.json` (latest: `backups/2026-12-21T22-29-54-948Z/manifest.json`)
- **Provider:** Supabase Postgres (aws-1-eu-west-1)

## Managed Backups (Supabase)

- **Plan:** Free tier
- **Frequency:** Daily automated backups
- **Retention:** 7 days
- **PITR:** Not available on the free tier. Upgrade to the Pro plan is required for point-in-time recovery.
- **Management API:** Not queried (no Supabase personal access token available). Backup schedule and PITR settings were not verified directly; the policy above is documented from Supabase published documentation for the free tier.

## Upgrade Path

If PITR or longer retention is required:

1. Upgrade the Supabase project to the Pro plan (enables PITR as an add-on).
2. Create a Supabase personal access token at https://supabase.com/dashboard/account/tokens.
3. Save the token as the `SUPABASE_ACCESS_TOKEN` project secret.
4. Query the backup schedule and PITR status via the management API:
   - `GET https://api.supabase.com/v1/projects/thudtbzglkdkfozyqexo/database/backups`
   - `GET https://api.supabase.com/v1/projects/thudtbzglkdkfozyqexo/database/backups/schedule`
5. Update this document with the verified schedule and PITR settings.

## Restore Procedure

1. For a logical restore, use the backup files in `backups/<timestamp>/` with `psql` or `pg_restore`.
2. For a managed restore, use the Supabase dashboard (Database > Backups) or the management API (`POST /v1/projects/{ref}/database/backups/restore`).
3. For PITR (Pro plan only), use `POST /v1/projects/{ref}/database/backups/restore-pitr` with a `recovery_time_target_unix` value.