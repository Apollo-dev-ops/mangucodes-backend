# Direct Google sign-in setup for ManguCodes

ManguCodes currently has only the Manus identity-broker flow. Direct Google login for website visitors requires a separate Google OAuth Web application client and an app-owned callback/session flow. For this website implementation, use only the identity scopes `openid`, `email`, and `profile`; do not request unrelated Google API access.

In Google Cloud Console, create/select a project, configure Google Auth Platform branding and audience, then create an OAuth client of type **Web application**. Add the exact website origin under **Authorized JavaScript origins**. Add the exact API callback URI under **Authorized redirect URIs**; Google requires scheme, host, port, and path to match exactly. Proposed callback path for ManguCodes is `/api/oauth/google/callback` on the API's HTTPS origin. If the consent screen is in External testing mode, add test users. Keep the client secret server-side and provide credentials only through protected project secret input, never chat or source control.

Official sources: Google [OAuth 2.0 for Web Server Applications](https://developers.google.com/identity/protocols/oauth2/web-server), [Configure the OAuth consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent), [Get a Google API client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
