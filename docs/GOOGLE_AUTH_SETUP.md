# Direct Google sign-in setup for ManguCodes

## Study result (2026-12-25)

- Firebase provider check: calling `accounts:signInWithIdp` with `providerId=google.com`
  returns `INVALID_IDP_RESPONSE` (token parse error), not `OPERATION_NOT_ALLOWED`.
  Apple and Facebook return `OPERATION_NOT_ALLOWED`. Conclusion: the Google
  provider is enabled in the Firebase project, so server-side exchange is live.
- Client OAuth client IDs (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`,
  `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`)
  are not set in this environment. The app therefore hides the Google action
  until an owner provides them; the server helper and `loginWithGoogle` client
  helper remain in place.
- Frontend: `app/welcome.tsx` now contains the Expo AuthSession Google flow,
  gated on the presence of a client ID. No removal was needed.

ManguCodes currently has only the Manus identity-broker flow. Direct Google login for website visitors requires a separate Google OAuth Web application client and an app-owned callback/session flow. For this website implementation, use only the identity scopes `openid`, `email`, and `profile`; do not request unrelated Google API access.

In Google Cloud Console, create/select a project, configure Google Auth Platform branding and audience, then create an OAuth client of type **Web application**. Add the exact website origin under **Authorized JavaScript origins**. Add the exact API callback URI under **Authorized redirect URIs**; Google requires scheme, host, port, and path to match exactly. Proposed callback path for ManguCodes is `/api/oauth/google/callback` on the API's HTTPS origin. If the consent screen is in External testing mode, add test users. Keep the client secret server-side and provide credentials only through protected project secret input, never chat or source control.

Official sources: Google [OAuth 2.0 for Web Server Applications](https://developers.google.com/identity/protocols/oauth2/web-server), [Configure the OAuth consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent), [Get a Google API client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
