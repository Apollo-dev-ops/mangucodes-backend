# Issue status study (from Notes_261217_194044.txt)

Date: 2026-12-25

Each item is checked against the codebase (frontend + backend) and the test
suite. Status: DONE = implemented and verified; PARTIAL = code present but not
fully verified; NOT DONE = not implemented.

1. Persistent login
   Status: DONE
   Evidence: session tokens in `authSessions` table, `issueSession`/`authenticateSession`
   in `server/_core/sessions.ts`, cookie-based session on web and native; logout clears
   cookie. Verified by `tests/auth.logout.test.ts` and `tests/account-security.test.ts`.

2. Post-quantum login security / enhanced security service
   Status: NOT DONE
   Evidence: no post-quantum crypto anywhere in `server/` or `lib/`. TOTP MFA is
   implemented (`server/_core/totp.ts`) but that is a second factor, not PQ.

3. Notifications / reminders to phone via app notifications
   Status: PARTIAL
   Evidence: client registration via `expo-notifications`, `push_tokens` table,
   `POST /api/push/register`, delivery in `server/_core/push.ts`. No retry/backoff
   and no device-level end-to-end verification. Verified by `tests/security-features.test.ts`.

4. No way to DM people; buttons under posts in commons not working
   Status: PARTIAL
   Evidence: `conversations`, `conversationMembers`, `messages` tables and
   conversation helpers exist in `server/routers.ts`; `app/messages.tsx` exists.
   Could not confirm the commons post buttons are wired; needs a browser pass.

5. Connect GitHub fully
   Status: PARTIAL
   Evidence: `server/_core/github.ts`, `githubConnections`, `githubOAuthStates`,
   github router in `server/routers.ts`, `app/connected-services.tsx`. Inbound
   webhooks via `githubWebhook.ts`. Not verified end to end with a real repo.

6. Connect Slack (replace Discord)
   Status: NOT DONE
   Evidence: no Slack integration anywhere. Discord exists
   (`server/_core/discord.ts`, `discordRouter` in `server/ecosystem.ts`). Slack
   would need to be added or Discord kept.

7. Connect bots via NVIDIA API key to automate tasks
   Status: PARTIAL
   Evidence: `server/_core/nvidia.ts`, `NVIDIA_API_KEY` env, AI assistant
   (`app/ai-assistant.tsx`), council seats use NVIDIA models. Automation tasks
   beyond chat/council not implemented.

8. Errors delivered direct to the app with friendly messages
   Status: PARTIAL
   Evidence: login error copy improved (Stage 1); `error_events` table and
   `recordErrorEvent` exist. Not all fetch failures show friendly messages.

9. Link videos and documents about coding/programming/robotics/CS/CP
   Status: PARTIAL
   Evidence: `library` router and `app/library.tsx` with private library access.
   Content population not verified in this pass.

10. Video and other media/file upload with an upload icon
    Status: PARTIAL
    Evidence: `attachmentsRouter` with `upload` in `server/ecosystem.ts`,
    malware scan hook, 20MB/30MB limits. Frontend upload icon wiring not verified.

11. Following one person makes all suggested accounts' follow icon spin; commons
    algorithm and design
    Status: NOT DONE (bug + design)
    Evidence: follow tables exist; no fix for the spinner bug or per-user commons
    algorithm found in the reviewed code.

12. Change colour palette and add dark mode with animation
    Status: PARTIAL
    Evidence: `lib/theme-provider.tsx` supports system/light/dark preference.
    No dark-mode animation or palette change found.

13. Change all search segments to use the webnovel design
    Status: NOT DONE
    Evidence: search screens exist (`app/search/*`); no webnovel layout found.

14. Change commons to a Slack theme with webnovel palettes
    Status: NOT DONE
    Evidence: no Slack theme or webnovel palette in commons.

15. Improve the judge system to be faster and more versatile
    Status: PARTIAL
    Evidence: `server/judge.ts` with `judgeCode` and `SUPPORTED_LANGUAGES`.
    Performance and versatility improvements not measured.

## Summary

Implemented and verified: 1.
Partially implemented: 9 (3, 4, 5, 7, 8, 9, 10, 12, 15).
Not implemented: 5 (2, 6, 11, 13, 14).

Google sign-in is deferred; the button is hidden unless client IDs are configured.
EOF
echo written