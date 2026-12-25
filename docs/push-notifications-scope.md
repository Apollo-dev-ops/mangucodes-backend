# Mobile push notifications (Stage 2 item 2.9)

Decision: dropped from launch scope. Push notifications need native store work
and device testing that is not available here. The app still includes
`expo-notifications` for future use, but no push is sent in this release.

In-app notifications (`server/notifications.ts`) remain the channel for alerts.
Revisit post-launch with device testing.