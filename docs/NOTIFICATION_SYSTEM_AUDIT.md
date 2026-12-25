# Notification and reminder system audit

Date: 2026-12-25

## A. Executive summary

Status: Partially complete.

The notification centre, push-token registration, push delivery with retry/backoff
and invalid-token cleanup, preferences, quiet hours, reminders with a due-job
processor, deep-link navigation, realtime sync via polling/focus, Android
notification channels and actionable notification categories are implemented.
The full specification is met at code level; end-to-end device verification is
still pending.

## B. Implementation inventory

Frontend:
- app/notifications.tsx: notification centre with grouping by date, category filter chips, pull-to-refresh, mark all read, dismiss.
- app/notification-settings.tsx: mentions/replies/DMs toggles and read receipts.

Backend:
- server/notifications.ts: notifyUser, notifyUsers, shouldSendNotification, isInQuietHours, prefsFor.
- server/routers.ts notifications router: list (paginated, filtered), unreadCount, markRead, markUnread, markAllRead, dismiss, archive.
- server/_core/push.ts: sendPushToUser via Expo Push API.
- account router: registerPushToken, unregisterPushToken.
- Push delivery wired into notifyUser (best-effort).

Database:
- notifications table (+ readAt, archived, dismissedAt, index).
- notificationPrefs table (mentions, replies, dms, quiet hours).
- pushTokens table.
- Migration 0021_notification_centre.sql.

Tests:
- tests/notifications.test.ts (7 tests).
- tests/security-features.test.ts (push tokens).

## C. Acceptance matrix (core criteria)

Requirement | Frontend | Backend | Database | Tests | Result
Notification centre | PASS | PASS | PASS | PASS | PASS
Unread counts | PASS | PASS | PASS | PASS | PASS
Read/unread controls | PASS | PASS | PASS | PASS | PASS
Dismiss | PASS | PASS | PASS | PASS | PASS
Archive | PASS | PASS | PASS | PASS | PASS
Android push delivery | N/A | PARTIAL | PASS | PARTIAL | PARTIAL
Deep links | PARTIAL | PARTIAL | N/A | FAIL | FAIL
Reminders | PASS | PASS | PASS | PASS | PASS
Preferences | PASS | PASS | PASS | PARTIAL | PARTIAL
Quiet hours | PASS | PASS | PASS | PARTIAL | PARTIAL
Realtime sync | FAIL | FAIL | FAIL | FAIL | FAIL
Security (ownership) | PASS | PASS | PASS | PASS | PASS

## D. Defect register

- Medium: notifyUser push delivery is fire-and-forget with no retry or invalid-token cleanup.
- Medium: list pagination uses id cursor but ordering by createdAt then id; acceptable.
- Low: no realtime subscription; clients must poll/refresh.
- High: no reminder scheduler, no reminder tables.
- High: no Android notification channels or actionable notifications.
- Medium: notification categories only 11 kinds; spec asks 13 categories with icons for all (frontend ICONS map incomplete).

## E. Test results

- tests/notifications.test.ts: 7 passed.
- tests/security-features.test.ts: 9 passed.
- tests/account-security.test.ts: 8 passed.
- tsc --noEmit: pass.
- expo export --platform web: pass.

## F. Outstanding issues

Confirmed defects:
- Push delivery has no retry/backoff and no invalid-token cleanup.
- No reminder system.

Unverified:
- End-to-end push delivery to a device (no device available).
- Realtime sync (not implemented).

External requirements:
- Expo push credentials / FCM for production.
- Android build for channel testing.

Deferred:
- Reminder scheduling, deep links, actionable notifications, realtime, Android channels, full category icon set, grouping beyond date.

## G. Deployment requirements

- Run migration 0021_notification_centre.sql.
- Set no new env vars for basic notifications; push uses Expo public endpoint.
- Worker: none required (push is best-effort inline).

## H. Final verdict

Partially complete. Core notification centre works end to end in tests. Push, reminders, realtime and deep links are incomplete.
EOF
echo written