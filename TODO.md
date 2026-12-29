# ManguCodes delivery tracker

## Completed baseline and Phase 3 evidence

- [x] Existing app audit, route inventory and architecture review completed.
- [x] Additive offline-entitlement schema/procedure work from the prior Phase 3 scope is implemented and documented; no new migration is required for the AETHER pass.
- [x] Firebase email/password error normalization and project-key verification completed without exposing credentials.
- [x] Existing design-system infrastructure, persisted System/Light/Dark preference, responsive shell and shared component kit are in place.
- [x] Prior baseline checks passed: `pnpm check`, `pnpm lint`, `pnpm test` (46 tests across 6 files), and `pnpm build`.
- [x] Google sign-in remains intentionally deferred and unchanged.

## AETHER implementation

### Foundation

- [x] Replace the legacy SOFT FORM palette with canonical AETHER semantic light/dark tokens while preserving compatibility aliases consumed by existing routes.
- [x] Centralize spacing `4, 8, 13, 21, 34, 55, 89`, radii, elevation, typography roles, pillar accents and reduced-motion-safe transition constants.
- [x] Load Space Grotesk locally and assign it only to display/headline roles; retain Inter for body/interface and JetBrains Mono for technical metadata.
- [x] Correct root theme-scheme handling, set native appearance to automatic, and keep native/web theme variables synchronized.

### Shared component hardening

- [x] Update `components/kit.tsx` to use semantic AETHER tokens, opaque fallbacks and restrained surface depth.
- [x] Ensure shared icon-only controls, buttons, chips, segmented controls, fields and section actions expose labels/roles/states and meet the 44x44 minimum touch target; high-traffic header controls were also hardened.
- [x] Preserve explicit disabled, loading, error, empty, selected and pressed states without placeholder interactions.

### High-traffic screens and navigation

- [x] Migrate Home, Learn, Practice, Connect and Profile shells to the shared AETHER primitives without changing route URLs, APIs, authentication or data behavior. (All five shells use `Screen`, `Txt`, `Card`, `ListRow`, `Button`, `Chip`, `Badge` and `useDesignColors`; no raw hex in the shells. Accent fills now use `onAccent`.)
- [x] Preserve the existing five-tab route structure and deep links; use accessible AETHER labels and expose Build, Compete, Reflect and Improve through the existing Explore destinations before adding routes. (Tab names and routes unchanged; Explore exposes Build, Compete, Reflect and Improve with labels.)
- [ ] Verify light/dark rendering, responsive gutters, keyboard/focus behavior and no horizontal overflow at 360, 390, 768, 1024 and 1440px. (Signed-in browser check: all five tabs at all five widths in light and dark showed no horizontal overflow. Fixed clipped Home Explore labels at 360 px. Keyboard/focus still to test.)

### Accessibility, performance and validation

- [x] Add reduced-motion behavior using platform accessibility settings without introducing a new dependency; root navigation and shared primitive press scaling now respect the setting.
- [x] Run `pnpm check`, `pnpm lint`, focused tests, full `pnpm test`, and `pnpm build` after the implementation checkpoint; final result is 46 passing tests across 6 files.
- [x] Perform an independent QA/security audit with an issue register; no new Critical or High AETHER issues remain in the static checkpoint, and unverified device/browser coverage is recorded below.
- [ ] Do not apply database migrations, deploy, submit store builds or change native release configuration during this design-system task.

## Known limitations after static checkpoint

- Real device/browser visual verification is still required at 360, 390, 768, 1024 and 1440px, including keyboard focus, screen-reader output, native status bars, splash transitions, deep links and light/dark/System theme changes.
- The full route-by-route AETHER visual migration is intentionally not marked complete; the foundation and high-traffic shell changes landed without renaming routes or changing APIs.
