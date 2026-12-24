# ManguCodes One-Page Recovery Runbook

Use this on a phone. Keep the offline decryption key and credential vault access details with it.

## 1. Declare the incident
- Record the incident time.
- Freeze deployments and destructive operations.
- Preserve logs.

## 2. Recover access
- Get the offline age private key.
- Get the R2 restore credential.
- Get the password vault emergency copy.
- Use `age` 1.4.0, with `age-plugin-pq` on `PATH`. Older versions cannot open a post-quantum file. Test with `age --version` before you need it.

## 2a. Find the newest backup
- Files are in `mangucodes-recovery-eu/daily/YYYY/MM/DD/`.
- Each day has `database.dump.age`, `firebase-users.json.gz.age`, and `SHA256SUMS.txt`.
- Backups are kept for 30 days. Healthchecks.io sends an alert when a night fails.
- Check the hash first: `sha256sum -c SHA256SUMS.txt`.
- The dump needs `pg_restore` 17, because the database runs Postgres 17.

## 3. Validate the bundle
- Check the latest successful manifest.
- Check ciphertext checksums.
- Do not decrypt until validation passes.

## 4. Restore PostgreSQL
- Create a fresh isolated Supabase project.
- Restore roles, schema, data, and migration history.
- Configure extensions, Realtime publications, and project settings separately.

## 5. Reapply security controls
- Check RLS and policies.
- Check audit immutability.
- Check public-role grants are zero.
- Check migration state.
- Do not expose the restored system before all checks pass.

## 6. Restore Firebase identities
- Recreate users and provider configuration.
- Verify UIDs match database references.
- Verify supported password hashes.
- Require reauthentication after recovery.

## 7. Restore files
- Restore the file archive to the selected storage provider.
- Verify hashes and database references before allowing downloads.

## 8. Rebuild the backend
- Deploy verified backend source to Railway.
- Reconfigure environment variables from the credential vault.
- Rotate high-impact secrets.

## 9. Rebuild and reconnect the app
- Verify API URL, Firebase project, client configuration, and integrations.
- Release the app only after service checks pass.

## 10. Run acceptance tests
- Test registration, sign-in, learning, coding practice, projects, Commons, and attachment access.
- Confirm monitoring and backup jobs are healthy.

## Critical rule
Never restore a recovery bundle over production as an unreviewed operation. The first restore target is always an isolated environment.