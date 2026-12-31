# GitHub integration setup

GitHub is an optional repository-linking provider, not a ManguCodes sign-in method. Users keep signing in through ManguCodes email/password and the existing Firebase-backed session flow. A user must connect their own GitHub identity explicitly; matching email addresses never link accounts. Application records remain in Manus-managed MySQL, and the scheduled-task/Cron authentication path is unchanged.

## GitHub App registration

Create a GitHub App for ManguCodes. Set its **User authorization callback URL** to:

```text
https://mangucodes-production.up.railway.app/api/github/oauth/callback
```

Set the App's **Setup URL** to:

```text
https://mangucodes-production.up.railway.app/api/github/install/callback
```

The callback URL is for GitHub account authorization. The setup URL is for personal-account or organization App installations. If the published ManguCodes domain changes, update both GitHub App URLs and `GITHUB_OAUTH_CALLBACK_URL` together. Keep the callback URL exact and do not add query parameters. The user authorization flow uses a random one-use state and PKCE; the setup callback's `installation_id` is not trusted on its own and must be confirmed against the linked user's GitHub authorization.

Use the minimum permissions needed for repository discovery and metadata association:

- Repository permissions: **Metadata: Read-only**. GitHub grants this baseline permission for repository metadata. Do not grant Contents, Issues, Pull requests, Administration, or write access for this feature.
- Organization permissions: **No additional permissions** for the current integration.
- Account permissions: **No additional permissions**.
- Webhooks: leave inactive; this phase does not consume webhook events.

The App must be installable on individual accounts and on the `mang-u-codes` organization. Organization installation and any repository selection are completed by a GitHub organization owner or an administrator authorized by GitHub. Installing the App does not give an individual ManguCodes member permissions they do not already have. Private repositories are enumerated through the connected user's authorized installation/repository endpoint, so the member's GitHub access still applies.

## Server secrets

Configure these as protected server/project secrets in the runtime that serves the app. Do not put them in the client bundle, source control, project rows, URLs, or chat messages.

| Secret | Purpose |
| --- | --- |
| `GITHUB_APP_CLIENT_ID` | GitHub App client ID used by the user authorization flow. |
| `GITHUB_APP_CLIENT_SECRET` | GitHub App client secret; server-only, used for code exchange and token revocation. |
| `GITHUB_APP_SLUG` | GitHub App URL slug used to start personal or organization installation. |
| `GITHUB_OAUTH_CALLBACK_URL` | Exact callback URL above; must match the GitHub App registration. |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | Base64-encoded, cryptographically random 32-byte AES-256 key for encrypting provider tokens and temporary PKCE verifiers in MySQL. |

Generate the encryption key in a trusted secret-management environment, for example with `openssl rand -base64 32`. Store it only in the server's protected secret configuration. GitHub status will remain unavailable until all required values are configured.

## Token and data handling

The authorization request uses the GitHub App's `offline_access` option for expiring user access and refresh tokens; it requests no broad OAuth `repo` scope. Tokens are encrypted with AES-256-GCM before they are stored in Manus-managed MySQL. OAuth state is stored as a hash, expires after ten minutes, and is consumed once. Access tokens, refresh tokens, PKCE verifiers, and OAuth codes must never be returned to the client or written to logs.

Repository identity and metadata are saved only after the server confirms the selected repository through the connected user's authorized installation. Public repository metadata may be shown on public project pages. Private and internal repository metadata is returned only to the project owner and is revalidated against that owner's current GitHub access; it is redacted for other viewers. Unverified legacy GitHub URLs are also hidden from non-owners. A repository association does not copy files, mirror a repository, or authorize collaboration in GitHub.

## Key and credential rotation

Rotate the GitHub App client secret through GitHub and update `GITHUB_APP_CLIENT_SECRET` in the protected runtime configuration, then verify an authorization/revocation flow. Do not rotate `GITHUB_TOKEN_ENCRYPTION_KEY` as an ordinary secret refresh: existing database tokens can be decrypted only by the key that encrypted them. This implementation has no in-place key-version migration. If the encryption key is lost or must be changed, plan a controlled migration that can decrypt with the old key and re-encrypt with the new key before removing the old key. If the old key is unavailable, affected users must reconnect GitHub; never discard the only decryption key while encrypted credentials still need use.

## Disconnect behavior

Disconnecting GitHub attempts to revoke the GitHub App authorization, deletes the stored connection and encrypted tokens, and removes private/internal GitHub associations from the user's projects. Public project links remain. If provider revocation cannot be confirmed, the app still removes its local connection and tells the user how to remove the ManguCodes authorization from GitHub's account settings. GitHub App installations are managed separately in GitHub and are not automatically uninstalled by disconnecting a user's linked identity.

## Live configuration status (2026-12-30)

The production host is `https://mangucodes-production.up.railway.app`. The old
`mangucodes-backend-production.up.railway.app` host returns 404 and must not be
used in `GITHUB_OAUTH_CALLBACK_URL`, the GitHub App registration, or `eas.json`.

Live checks on 2026-12-30:

- The GitHub App `mangucodes` exists and answers from the GitHub API.
- A token-endpoint probe with the configured client id, client secret and
  callback returned `bad_verification_code`. GitHub accepted the credentials;
  the probe used a deliberately invalid code.
- The authorize URL returns 302 to the GitHub login page.
- The deployed callback route answers 400 with the expected expiry message for
  an invalid state, so the route is present.

Still unverified: a full user authorization and GitHub App installation need a
person to sign in at GitHub. The GitHub App registration callback URL and the
Railway `GITHUB_OAUTH_CALLBACK_URL` variable must be updated by an owner if they
still name the old host. The repository `.env` and `eas.json` preview URL now
point at the live host.

## Migration and verification status

The integration schema changes are additive Drizzle/MySQL changes. Generate and review the migration before applying it. Do not apply it to shared development/published MySQL until its deployment impact and migration timing are approved. No GitHub App credentials or live GitHub authorization flow have been configured or verified by this implementation task. Unit tests validate crypto tampering, PKCE/no broad scopes, redirect origin checks, single-use state, installation-ID/account verification, repository access isolation, and metadata redaction. Live installation behavior and configured OAuth remain untested until the App is configured.

## Official references

- [Generating a user access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) — `offline_access`, PKCE, and the web authorization flow.
- [GitHub App setup URL](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url) — setup callback semantics and the warning that `installation_id` can be spoofed.
- [Choosing permissions for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app) — least-privilege permission selection.
- [REST API installations](https://docs.github.com/en/rest/apps/installations) — installation and user-authorized repository endpoints.
- [GitHub REST API versions](https://docs.github.com/rest/overview/api-versions) — currently supported versions and support windows. The integration sends `X-GitHub-Api-Version: 2026-03-10`. That version removes the deprecated `has_downloads` property from repository responses, including the user-installation repository listing; the integration does not read that property. Recheck the fields used here against GitHub's breaking-change list before upgrading API versions.
- [REST API version 2026-03-10 release notice](https://github.blog/changelog/2026-03-12-rest-api-version-2026-03-10-is-now-available/) — release and compatibility guidance.
