# Mobile push notifications (Stage 2 item 2.9)

Decision: implemented. Token registration via `expo-notifications` (client,
`hooks/use-auth.ts`) and `POST /api/push/register`; storage in `push_tokens`
(migration 0020); best-effort delivery via `server/_core/push.ts` using the
Expo Push API.

In-app notifications (`server/notifications.ts`) remain the channel for alerts.
Revisit post-launch with device testing.