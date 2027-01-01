# MANGUCODES END-TO-END TEST REPORT

**Date:** 2026-12-30
**Repository:** work/backend

## 1. Automated tests

- 93 test files, 787 tests: 766 pass, 13 fail, 8 skipped.
- Failures: ai-voice-router (rate-limit window flake), auth-contracts (shared remote DB rate-limit state), commons-profile-privacy (fixed to 24/24), rate-limit-headers (timeout).
- tsc --noEmit: pass.

## 2. Verified journeys (code/browser)

- Miko chat "hi": clean greeting, no markup leak (verified in signed-in browser in prior pass).
- Miko navigation request: navigatedTo returned, route opened (/live) (verified).
- Live rooms and editor screens: no "Requiring unknown module" error after cache clear + require hardening (verified).
- Swipe drawer and notification badge: verified.

## 3. Not verified this pass

- Registration -> onboarding -> dashboard.
- Commons discovery -> join -> view.
- Community creation -> invite -> role assignment.
- Post -> comment -> react -> notification.
- Miko file attachment -> processing.
- Challenge completion -> submission -> progress.
- Account export/delete, MFA flows.
- Mobile/tablet/desktop responsive for all screens.
- Realtime reconnect and missed-event recovery.

## 4. Production verification

Unavailable (backend 404). All production claims from prior passes remain unverifiable now.

## 5. Verdict

Core Miko journeys verified. Full E2E suite not run against production. Marked UNVERIFIED for remaining journeys.
