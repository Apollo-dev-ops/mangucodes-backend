# ManguCodes AI Ecosystem — Screen Audit and Discovery

Audit date: 2026-12-25. Repository inspected: `work/backend` (the live copy of
`Apollo-dev-ops/mangucodes-app` + `mangucodes-backend` combined). Production URL:
`https://mangucodes-backend-production.up.railway.app`.

Rules used for this report:

- A claim is made only from source read in this audit, or from a named document.
- A route is not called complete because it exists.
- A table, module, TODO or plan item is not called a user-facing feature.
- Backend procedures named here exist in code. No procedure is invented.
- Screens that are proposed but have no code are marked as proposals with a
  proposed route.

---

## Part 0 — Baseline verification (AI Infrastructure Audit and Status)

The document `docs/AI_INFRASTRUCTURE_AUDIT.md` (last updated 2026-12-13) is the
previous description of the AI implementation. This audit re-checked it against the
current repository. The rule was: no claim kept because the document says it.

### 0.1 Claim check

| # | Baseline claim | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Miko modules exist (identity, prompts, context, knowledge, tools, permissions, chat, storage, proactive, multiStep) | Verified | All files present under `server/miko/` |
| 2 | `miko.chat` returns content, model, fallback, truncated, activity, usage, error | Verified | `server/miko/mikoChat.ts` returns exactly these fields |
| 3 | Judge calls external Judge0 CE with one retry | Verified, with an addition | `server/judge.ts`: `JUDGE0_URL` defaults to `https://ce.judge0.com`, 20 s timeout, one retry. **Addition:** a partial outage returns verdict `failed`, not `unavailable`, when some cases reach the service |
| 4 | `evaluateReasoning` exists and is never called | Verified | Definition in `server/judge/aiReasoningEvaluator.ts:99`; no caller |
| 5 | Provider manager covers NVIDIA and Groq and keeps keys server-side | Verified | `server/ai/providerManager.ts`; no procedure returns a key |
| 6 | Provider health is reported | **Corrected** | `checkProviderHealth` returns `healthy: configured`. It does not call the provider. The backend has no health measure, only key presence |
| 7 | Model registry is a code constant; `routeModel` returns the first matching model | Verified | `server/ai/modelRegistry.ts`, `routeModel` |
| 8 | Governors, usage, storage and reliability modules exist | Verified | `server/ai/governor/*`, `usage/*`, `storage/*`, `reliability/*` |
| 9 | AI tables were "created and applied with `drizzle-kit push`" | **Not verifiable, and the repo contradicts it** | Tables are in `drizzle/schema.ts`. SQL files exist (`0027_judge_tables.sql`, `0028_ai_phase3_persistence.sql`). There is **no** `drizzle/migrations/meta/_journal.json`, so `drizzle-kit migrate` has no recorded history. `package.json` `db:push` runs `drizzle-kit generate && drizzle-kit migrate`, not `push`. Which objects exist in production was not queried (no production DB access in this audit) |
| 10 | `integration` router has `requestAi`, `aiAction`, `listPending` | Verified | `server/routers.ts:4046`; `listPending` is admin and pending-only |
| 11 | Integration events are processed manually | Verified, stronger | No code consumes `integration_events`. The background bot worker processes `botEvents`, a different table |
| 12 | `aiFeedback.submit` and `list` (admin) exist | Verified | `server/routers.ts:4076`; the table has no status or resolution column |
| 13 | `knowledge.add`, `search`, `list` (admin) exist | Verified, with an addition | `add` is open to any signed-in user for **unverified** documents; only admins may set `verified` |
| 14 | `aiSecurity.listIncidents` and `recordIncident` exist (admin) | Verified | `server/routers.ts:4139` |
| 15 | Incidents are recorded by the security gateway | **Corrected** | Incidents are written only by the manual admin procedure. `runAssistant` throws on injection and policy block without recording an incident |
| 16 | `modelVersions.list` and `register` exist (admin) | Verified | No update, deactivate or rollback procedure |
| 17 | `evaluation.run` stores a row in `eval_runs` | Verified | `server/routers.ts:4195` |
| 18 | The suite reports `configured: false` without NVIDIA | Verified | `server/evaluation.ts` |
| 19 | One built-in suite | Verified, narrower | Only `basic` (2 cases: greet, math); an unknown suite name returns zero cases and is still stored |
| 20 | Embeddings store the producing model; `local-hash-v1` on fallback; jsonb; no pgvector | Verified | `server/embeddings.ts`, `knowledgeDocuments.embeddingModel` |
| 21 | Retrieval ranks at most 200 verified rows in application code | Verified | `knowledge.search` |
| 22 | Tests `tests/ai-db.test.ts` and `tests/evaluation.test.ts` exist | Files present | Not run in this audit |
| 23 | Security controls cover input, output, secrets, tools, untrusted text | Verified as functions | **Gap:** `inspectOutput` is not called in the live path; `aiClient` uses `sanitizeOutput` only. No blocked request becomes an incident row |
| 24 | No local sandbox; static analysis not implemented | Verified | `server/judge.ts` only |
| 25 | `sandbox_executions` records executions | **Corrected** | The table exists; no code writes it |
| 26 | No AI admin UI | Verified | Zero tRPC callers in `app/` for `miko.*`, `judge.*`, `aiFeedback.*`, `knowledge.*`, `aiSecurity.*`, `modelVersions.*`, `evaluation.*`, `integration.*` |
| 27 | Config names (`NVIDIA_API_KEY`, `NVIDIA_EMBED_MODEL`, `FREEBUFF_AI_URL`, `DATABASE_URL`) | Verified | `server/_core/env.ts`, `server/embeddings.ts` |

### 0.2 Four corrections that change the screen plan

1. **Usage is not persisted.** The token and request table has no live writer. The live
   counter is a process memory map. A usage page, a member allowance card and a budget
   page have no data until a writer is added. Adding a read procedure alone is not enough.
2. **Provider "health" is key presence.** A screen must not label a provider
   operational, healthy or degraded from this. It may say "configured" or "not
   configured". A live probe is new work.
3. **Security incidents and tool executions are not recorded automatically.** Both
   audit trails exist as tables and stay empty. Their screens would show an empty list
   that looks like "no problems", which is false. These screens ship only after writers,
   or they carry a visible notice that the trail is manual.
4. **Judge0 has no execution record and a partial outage looks like a failure.**
   `judgeCode` marks each unreachable case "Judge unavailable" but returns verdict
   `failed` when only some cases fail. A sandbox screen has no execution history, and a
   result screen can show a wrong answer that is really an outage.

### 0.3 What could not be verified

- The live database contents. No database was queried. Table existence, row counts and
  applied migrations are unconfirmed. Before any screen is built, compare the production
  schema with `drizzle/schema.ts` with a read-only check.
- Whether production runs a build that contains the files read here. The working tree is
  ahead of production, as recorded in Appendix A.
- Test results. The test files were found, not run.

---

## Part 1 — Executive assessment

### 1.1 What exists on the backend

The backend AI work is real and substantial. It is far ahead of the frontend.

| Area | Evidence | State |
| --- | --- | --- |
| Miko identity and prompts | `server/miko/identity.ts`, `mikoPrompts.ts` (`MIKO_SYSTEM_PROMPT`, `buildSystemPrompt`) | Present |
| Miko context build | `server/miko/mikoContext.ts`, `server/miko/context/userContext.ts`, `locationContext.ts`, `server/ai/context/mikoContext.ts` | Present |
| Miko knowledge layer | `server/miko/knowledge/`: `navigationRegistry.ts`, `featureCatalogue.ts`, `workflowDefinitions.ts`, `capabilityRegistry.ts`, `permissionRequirements.ts`, `index.ts` | Present |
| Miko tools | `server/miko/tools/`: `capabilityTools`, `featureTools`, `knowledgeTools`, `navigationTools`, `reminderTools`, `userContextTools`, `workflowTools`, `types`, `index` | Present, exposed through `miko.tools.*` |
| Miko permissions | `server/miko/permissions.ts` (classes A–E), `security.ts`, `storage.ts`, `errors.ts`, `proactive.ts`, `multiStep.ts`, `conversationBehaviour.ts` | Present |
| Miko chat | `server/miko/mikoChat.ts` → `runMikoChat`, returns `content, model, fallback, truncated, activity[], usage, error` | Present |
| Judge deterministic | `server/judge.ts` → `judgeCode` on external Judge0; `parseTestCases`, `SUPPORTED_LANGUAGES` | Present |
| Judge reasoning | `server/judge/aiReasoningEvaluator.ts` → `evaluateReasoning` | Present but never called (see 1.4) |
| Judge controls | `server/judge/`: `judgeAudit`, `dataIntegrity`, `fairness`, `independentValidation`, `judgeSecurity`, `questionTypeDetector`, `rubricCompliance` | Present |
| Shared platform | `server/ai/`: `providerManager`, `modelRegistry`, `governor/*`, `reliability/*`, `usage/*`, `storage/*`, `security/aiSecurityLayer`, `admin/monitoring`, `admin/controls` | Present |
| Judge tables | `judge_evaluations`, `judge_rubric_versions`, `judge_appeals`, `judge_review_decisions` in `drizzle/schema.ts`; migration `drizzle/migrations/0027_judge_tables.sql` | Present |
| AI tables | `ai_feedback`, `knowledge_documents`, `ai_security_incidents`, `model_versions`, `ai_daily_usage`, `ai_global_state`, `eval_runs`, `sandbox_executions`, `tool_audit_log`, `integration_events` | In `drizzle/schema.ts` and SQL migration files. **Live DB state not verified** (see Part 0.3) |
| RBAC | `server/rbac/roles.ts` (built-in roles), `permissions.ts` (includes `ai.view_metrics`, `ai.manage_config`), `router.ts`, migrations `0029_rbac.sql`, `0030_group_admin_and_rls.sql` (applied to production) | Present |

### 1.2 tRPC surface that already exists

Named from `server/routers.ts` (lines 428–432, 3694–3758, 4076–4170, 4187) and the
router files:

- `miko.chat`, `miko.context`, `miko.tools.list`, `miko.tools.count`,
  `miko.tools.execute`, `miko.tools.requiresConfirmation`, `miko.location.update`,
  `miko.location.resolve` — `server/mikoRouter.ts`.
- `judge.listEvaluations`, `judge.getEvaluation`, `judge.appeal`, `judge.review`
  (admin), `judge.integrity` (admin) — `server/judgeRouter.ts`.
- `ai.status`, `ai.chat`, `ai.codeHelp` — `server/routers.ts`.
- `aiFeedback.submit`, `aiFeedback.list` (admin only, role check in procedure).
- `knowledge.add`, `knowledge.search`, `knowledge.list` (list is admin).
- `aiSecurity.listIncidents`, `aiSecurity.recordIncident` (both admin).
- `modelVersions.list`, `modelVersions.register` (both admin).
- `evaluation.run`, `evaluation.list` (admin) — `server/evaluation.ts`.
- `council.status`, `council.review` (admin).
- `reminders.list`, `reminders.upcoming`, `reminders.create`, `reminders.cancel`,
  `reminders.processDue` (admin).
- `practice.problems`, `practice.problem`, `practice.submit`, `practice.assist`,
  `practice.submissions`.

Note: admin checks in several procedures are `ctx.user.role !== "admin"` inside the
handler, not the RBAC permission keys `ai.view_metrics` / `ai.manage_config`.

### 1.3 What exists on the frontend (AI related)

Source: `app/` route files and `code_search` for every AI tRPC call.

| Screen | Route | File | AI behaviour |
| --- | --- | --- | --- |
| AI assistant chat | `/ai-assistant` | `app/ai-assistant.tsx` | Calls **only** `trpc.ai.chat`. Heading says "Nemotron." No Miko, no history, no usage, no tools, no confirmation, no attachments, no streaming, no copy/retry. |
| Problem page + judge submit | `/problem/[slug]` | `app/problem/[slug].tsx` | Calls `practice.submit` (server runs `judgeCode`, writes `judge_evaluations` and `practice_submissions.judgeResult`). Renders verdict, summary and per-test rows. Mounts `AiCoach` (line ~301). |
| AI coach panel | embedded | `components/ai-coach.tsx` | Streams `POST /api/coach/assist` (server route `server/_core/index.ts:183`). Modes: hint, explain, debug, guided, optimise, solution. |
| Submissions list | `/submissions` | `app/submissions.tsx` | `practice.submissions` only. No evaluation detail, no appeal, no Judge evidence. |
| Reminders | `/reminders` | `app/reminders.tsx` | `reminders.upcoming` + `reminders.cancel`. No create, no edit, no timezone UI. |
| Admin centre | `/admin-centre` | `app/admin-centre.tsx` | RBAC screens only. No AI entries. |
| Council review | `/council-review` | `app/council-review.tsx` | `council.status`, `council.review` (admin). Model council advice. Not Miko, not Judge. |
| Connected services | `/connected-services` | `app/connected-services.tsx` | No AI provider row. Search for `nvidia`, `provider`, `AI` found no AI provider block. |
| Settings | `/settings` | `app/settings.tsx` | Profile, appearance, privacy/feed, GitHub. No AI, memory, personalisation or usage settings. |

Every tRPC AI router call observed in the app: `trpc.ai.chat` (`app/ai-assistant.tsx:20`),
`trpc.practice.submit` (`app/problem/[slug].tsx:41`), `trpc.practice.submissions`,
`trpc.reminders.upcoming`, `trpc.reminders.cancel`, `trpc.council.status`,
`trpc.council.review`, `trpc.voice.status`, `trpc.voice.token`.

### 1.4 Backend capabilities with no frontend caller (verified by search)

- `miko.*` — 0 callers in `app/`. Miko is unreachable by any user.
- `judge.*` — 0 callers in `app/`. No appeal, no review, no evidence view.
- `aiFeedback.*`, `knowledge.*`, `aiSecurity.*`, `modelVersions.*`,
  `evaluation.*` — 0 callers in `app/`.
- `reminders.create` — 0 callers. A member cannot make a reminder in the UI.
- `server/ai/admin/monitoring.ts` `getMonitoringSnapshot` — defined, 0 callers.
- `server/ai/admin/controls.ts` `requireAdmin`, `buildAdminAction` — 0 callers.
- `server/ai/usage/rankUsage.ts` `summarizeRankUsageForUser` — 0 callers.
- `server/judge/aiReasoningEvaluator.ts` `evaluateReasoning` — 0 callers. Reasoning
  evaluation is not part of any live path.
- `independentValidation`, `rubricCompliance`, `fairness`, `judgeSecurity` helpers are
  called only by the reasoner/validation modules, which no router calls.

### 1.5 Major gaps

1. No Miko screen. The one AI chat screen uses the generic `ai.chat` path and
   presents itself as "Nemotron", not Miko.
2. No conversation persistence. `miko.chat` receives history from the client. There
   are no Miko conversation or message tables, so history, search and memory screens
   have no data source.
3. No Miko tool approval UI. `miko.tools.execute` with `confirmed` exists; no surface
   asks for confirmation or shows tool activity (`activity[]` is returned and unused).
4. No Judge lifecycle UI beyond the pass/fail panel. Reasoning output, criterion
   scores, evidence, appeals, review and audit have no screens.
5. No AI Platform control plane. Monitoring, provider health, usage, quotas and
   governance exist as services or code constants, not as procedures + screens.
6. No member-visible AI usage. Rank-based allowance (`rankUsage`) is not called and
   `ai_daily_usage` has no read procedure.
7. Usage is not written to the database by any live path. `ai_daily_usage` stores
   `userId, day, tokens, requests, reserved` only, and its writer
   (`usageTracker.recordUsage`) has no caller outside tests. Live AI paths call the
   in-memory counter `recordTokenUsage` in `server/_core/aiGuard.ts`. A usage screen
   today would show zero rows, not just missing dimensions. Cost, provider, model and
   system dimensions also need schema work. Evidence: Part 16.
8. No persisted operational metrics. Governors and circuit breakers keep state in
   memory. A monitoring screen cannot show history or request details.
9. Provider credentials are environment variables only. No stored, encrypted
   credential record exists, so a credential screen needs new backend work.
10. AI permissions exist as keys (`ai.view_metrics`, `ai.manage_config`) but AI
    procedures use `role === "admin"`. Judge review, appeals and evidence access are
    not mapped to RBAC roles.

### 1.6 Main architectural risks

1. Judge independence is not enforced in code. `practice.submit` writes
   `judge_evaluations` in a `try/catch` that only warns on failure, so an evaluation
   row can be missing while the submission shows a verdict. Reasoner wiring must keep
   deterministic results authoritative.
2. `aiSecurity` and `aiFeedback` procedures gate on `ctx.user.role === "admin"`, while
   the RBAC work describes finer roles. Exposing those screens widens the gap between
   the permission model and the checks.
3. One chat screen calling a generic assistant, plus a separate coach endpoint, will
   become three visible AI identities (assistant, coach, Miko) unless the coach is
   reframed as a Miko surface.
4. Mobile first. The header already collapses shortcuts into a menu on mobile
   (`components/kit.tsx`, `BrandHeader`). Admin dashboards must not be desktop-only
   tables.
5. No cost guard. `ai_daily_usage` counts tokens but nothing tracks money, provider
   spend or model price, so budget screens have no data source today.

---

## Part 2 — Source register

| # | Document / source | Location | Version / date | Main requirements | Design implications | Conflicts / notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Code Copilot original + modernized instructions | `code-copilot-original-and-modernized.md` (repo root) | Archived v2024.04.02.40; modern set "2026.1" | Coding assistant behaviour, full function bodies, repo-aware edits, no invented results | Code Copilot is a third AI system sharing the platform | Root file, outside `work/backend`; nothing in the app imports it |
| 2 | AI ecosystem implementation plan | `docs/AI_ECOSYSTEM_PLAN.md` | Undated (651 lines) | 38 steps across Miko, Judge, Platform, Audit | Defines module names that now exist | Plan, not status |
| 3 | AI ecosystem roadmap | `docs/AI_ECOSYSTEM_ROADMAP.md` | Undated (735 lines) | Phase checklists with tick boxes | Cites three design documents as source of truth | Check boxes are inconsistent: many `✅` headers contain unchecked items |
| 4 | AI infrastructure audit and status | `docs/AI_INFRASTRUCTURE_AUDIT.md` | 2026-12-13 | What AI code exists now | States "No dedicated UI yet" for the admin endpoints | Treated as the baseline. Every claim is re-checked in Part 0. Most claims hold. Four claims need correction: table deployment, usage persistence, incident recording and tool audit |
| 5 | Ecosystem audit | `docs/ECOSYSTEM_AUDIT.md` | 2026-12-17 | Systems, tables, tests, gaps | Practice judge uses Judge0 + coach | Predates RBAC and Miko router work |
| 6 | Screen and feature inventory | `docs/audit/02_SCREEN_AND_FEATURE_INVENTORY.md` | 2026-12-24 | Route sweep, a11y, gaps | "No single admin dashboard" | Route list lacks `/ai-assistant`, `/admin-centre`, `/reminders`, `/submissions` |
| 7 | Design system | `docs/DESIGN_SYSTEM.md` | Undated | Token names, contrast, type scale | One token file `theme.config.js` | **Conflict:** doc says fonts DM Sans + Space Grotesk; the brief says Inter + Manrope. Code uses DMSans + SpaceGrotesk |
| 8 | Colour tokens | `theme.config.js`, `constants/design.ts` | Current code | Semantic tokens light/dark | All UI colour through tokens | **Conflict:** brief palette (paper `#F7F3E8`, ink `#141416`, cobalt `#2F44D8`, lime `#C6F432`) is not in code. Code uses background `#F1F4F7`, foreground `#08080B`, primary `#1525C5`, no lime (lime alias = primary) |
| 9 | Security docs | `docs/security/*` (60+ files) | 2026-12 | RLS, audit log, retention, incident runbooks | Audit-log and retention patterns to reuse | `AUDIT_LOG_RETENTION_DESIGN.md` is a design, not an AI log |
| 10 | RBAC audit | `RBAC_AUDIT.md`, `server/rbac/*`, `docs/rbac` | 2026-12 | Roles, scopes, permissions, audit | Provides `ai.view_metrics`, `ai.manage_config` | No AI-specific roles beyond those two keys |
| 11 | Miko instructions | **Missing** as a file. `docs/AI_ECOSYSTEM_ROADMAP.md` names `MIKO_INSTRUCTIONS_SET.txt` as source of truth | — | — | Miko behaviour is only visible in `server/miko/mikoPrompts.ts` and `identity.ts` | Recorded as missing. Not reconstructed |
| 12 | Judge instructions | **Missing** as a file. Roadmap names `JUDGE_INSTRUCTIONS_SET.txt` | — | — | Judge behaviour visible only in `server/judge/*` | Recorded as missing |
| 13 | Full AI design document | **Missing**. Roadmap names `AI_FULL_DESIGN.txt` | — | — | Cited section 24 for acceptance criteria; only the paraphrase in the roadmap is available | Recorded as missing |
| 14 | ManguCodes App Complete Section Guide | **Not found** in the workspace | — | — | Section map taken from `app/` routes instead | Recorded as missing |
| 15 | README / TODO / ROADMAP | `README.md`, `TODO.md`, `ROADMAP.md` | Current | Build, run, deploy, roadmap | Deployment serves `web-build` from Express | No AI screen plans |
| 16 | Production observations | `mangucodes-backend-production.up.railway.app`; earlier turn's checks | 2026-12-24/25 | — | `ai.status` returns configured: true, model `nvidia/nemotron-3.5-lightning-30b-a3b` | Production build is older than the working tree |

---

## Part 3 — Existing screen inventory (AI-relevant and adjacent)

Route table generated from `app/**/*.tsx` (Expo Router) plus the shared components.

### 3.1 Navigation shell

| Item | File | Notes |
| --- | --- | --- |
| Tab bar | `app/(tabs)/_layout.tsx` | Five tabs: Home, Learn, Practise, Connect, Profile; left rail on desktop |
| Root stack | `app/_layout.tsx` | Stack with all route files; presents screens, no persistent AI surface |
| Brand header | `components/kit.tsx` `BrandHeader` | Brand, collapse menu on mobile, colour-tinted shortcuts, `AssistantButton` |
| Copilot shortcut | `components/kit.tsx` `AssistantButton` | Opens `/ai-assistant`; hidden on that route |
| Back bar | `components/kit.tsx` `BackBar` | Adds `AssistantButton` on every detail screen |
| Commons rail | `components/commons-rail.tsx` | Profile, discover links; desktop only |
| Profile menu | `app/(tabs)/me.tsx` `MENU_GROUPS` | Learning, Community, Admin & access, Account |
| Community quick links | `app/(tabs)/community.tsx` `QUICK_LINKS` | Includes "AI assistant" (`cpu` icon) → `/ai-assistant` |

### 3.2 Screens relevant to the AI ecosystem

| Screen | Route | File | AI content today | Status |
| --- | --- | --- | --- | --- |
| Home | `/` | `app/(tabs)/index.tsx` | None; header has search, messages, bell, avatar | No AI surface |
| Learn | `/learn` | `app/(tabs)/learn.tsx` | None | No AI surface |
| Lesson | `/learn/[path]`, `/learn/[path]/[lesson]` | `app/learn/[path].tsx` | None | No AI surface |
| Practise | `/practice` | `app/(tabs)/practice.tsx` | "The judge is open" label, leaderboard link | Judge entry |
| Problem | `/problem/[slug]` | `app/problem/[slug].tsx` | Submit → judge verdict + test rows; AI coach; history tab | Existing, partial |
| Submissions | `/submissions` | `app/submissions.tsx` | List + filter; links back to problem | Existing, partial |
| AI assistant | `/ai-assistant` | `app/ai-assistant.tsx` | Generic chat via `ai.chat` | Existing, incomplete, misbranded |
| Reminders | `/reminders` | `app/reminders.tsx` | List + cancel | Existing, partial |
| Council review | `/council-review` | `app/council-review.tsx` | Admin model council | Existing, admin only, no entry in `admin-centre` |
| Admin centre | `/admin-centre` | `app/admin-centre.tsx` | None (RBAC only) | Existing |
| Community admin | `/community-admin` | `app/community-admin.tsx` | None | Existing |
| Platform staff | `/platform-staff` | `app/platform-staff.tsx` | None | Existing |
| Role builder | `/role-builder` | `app/role-builder.tsx` | None | Existing |
| Scope access | `/scope-access` | `app/scope-access.tsx` | None | Existing |
| Group admin | `/group-admin` | `app/group-admin.tsx` | None | Existing |
| Approval queue | `/approval-queue` | `app/approval-queue.tsx` | None | Existing |
| Expiring assignments | `/expiring-assignments` | `app/expiring-assignments.tsx` | None | Existing |
| Audit centre | `/audit-centre` | `app/audit-centre.tsx` | Role change history only | Existing |
| Settings | `/settings` | `app/settings.tsx` | None | No AI settings |
| Connected services | `/connected-services` | `app/connected-services.tsx` | No AI provider row | Partial for AI |
| Developer hub | `/developer` | `app/developer.tsx` | None | Not AI |
| Live / voice | `/live`, `/voice` | `app/live.tsx` | `voice.status`, `voice.token` (LiveKit) | Adjacent, not Miko |
| Notifications | `/notifications` | `app/notifications.tsx` | Delivery target for Miko reminders | Existing |
| Search | `/search` | `app/search/*` | Content search only | No conversation search |
| Moderation | `/moderation` | `app/moderation.tsx` | None | Precedent for admin queues |
| Support | `/support` | `app/support.tsx` | Ticket form | Candidate for AI errors |
| About, legal, welcome | `/about`, `/legal`, `/welcome` | files | None | Not AI |

### 3.3 Shared components that matter for AI work

`components/kit.tsx` (`Screen`, `Card`, `Txt`, `Button`, `IconButton`, `ListRow`,
`Chip`, `Badge`, `Segmented`, `Avatar`, `EmptyState`, `ErrorView`, `LoadingView`,
`Skeleton`, `Toast`, `Pagination`, `SearchField`), `components/markdown.tsx`,
`components/ai-coach.tsx`, `components/copilot-icon.tsx`,
`hooks/use-responsive.ts` (`isMobile`, `isTablet`, `isDesktop`, `horizontalGutter`),
`hooks/use-colors.ts`, `hooks/use-design-colors.ts`, `hooks/use-auth.ts`.

There is no drawer component in the app. The only collapsible navigation is the
mobile header menu in `BrandHeader`. Modals are React Native `Modal`/inline
overlays where used; no global modal host.

---

## Part 4 — Complete AI screen inventory

Legend for status: **Existing-complete**, **Existing-incomplete**,
**Existing-inaccessible**, **Missing-required**, **Missing-optional**,
**Future**, **Backend-missing**, **Permission-missing**.
Priority: P0–P3 as defined in Part 12.

Defaults that apply to every screen unless stated: responsive at 390 / 768 / 1280+;
loading skeleton; empty state with one action; error state with retry; success
feedback via `Toast`; server-side permission check; no provider key in the client.

### 4.1 Miko AI (member-facing)

**M-01 Miko workspace (main conversation)**
- Owner: Miko. User: signed-in member.
- Purpose: one place to talk to Miko with context, activity and usage.
- Function: send message, stream answer, stop, retry, copy, regenerate, attach file
  (deferred), show activity list from `miko.chat` `activity[]`, show model fallback
  notice, show remaining allowance.
- Components: message list, composer, activity strip, usage chip, empty prompt chips.
- Entry: header Copilot button, Connect quick link, home card.
- Existing route: `/ai-assistant`. Proposed: keep the route, rename the screen.
- Backend: `miko.chat`, `miko.context`, `miko.tools.list`.
- Permissions: member. Denied state for guests.
- Status: Existing-incomplete (wrong endpoint, no Miko identity, no activity, no usage).
- Priority: P1.

**M-02 Conversation history panel**
- Owner: Miko. User: member. Purpose: reopen a past conversation.
- Entry: left sheet on mobile, side column on desktop, inside M-01.
- Backend: none. No conversation tables exist. **Backend-missing**.
- Status: Missing-required (blocked). Priority: P1.

**M-03 Conversation search**
- Owner: Miko. User: member. Purpose: find an earlier message.
- Entry: search field at the top of M-02. Backend: none (**Backend-missing**).
- Status: Missing-required (blocked). Priority: P2.

**M-04 Contextual Miko panel (embedded)**
- Owner: Miko. User: member. Purpose: ask about the current lesson, problem or
  project with page context.
- Components: collapsed pill that opens a sheet, seeded prompt from `miko.location.resolve`.
- Entry: lesson screen, problem screen, project screen, contest screen.
- Backend: `miko.chat` with `currentRoute`, `miko.location.update`.
- Status: Missing-required. Existing `AiCoach` is the precedent and should be
  reframed as this panel, not duplicated. Priority: P1.

**M-05 Memory overview**
- Owner: Miko. User: member. Purpose: see what Miko remembers.
- Backend: none (**Backend-missing**). Status: Missing-optional. Priority: P3.

**M-06 Memory inspect / correct / delete**
- Owner: Miko. User: member. Same block. Screen depends on M-05 backend.
- Status: Missing-optional, Permission-missing (deletion audit). Priority: P3.

**M-07 Personalisation settings (embedded card in `/settings`)**
- Owner: Miko. User: member. Purpose: tone, explanation depth, proactive on/off,
  preferred language.
- Backend: none for preferences beyond `proactive.ts` in-memory prefs
  (**Backend-missing**, needs persistence).
- Status: Missing-required. Priority: P2.

**M-08 Tool approval sheet (confirmation modal)**
- Owner: Miko. User: member. Purpose: approve a consequential action.
- Backend: `miko.tools.requiresConfirmation`, `miko.tools.execute({confirmed})`.
- Status: Missing-required. Priority: P1.

**M-09 Activity and transparency strip (embedded in M-01 and M-04)**
- Owner: Miko. User: member. Shows states: understanding, retrieving, checking
  permissions, waiting for provider, generating, validating, completed, failed.
- Backend: `activity[]` from `miko.chat` (already returned). Status: Missing-required.
- Priority: P1.

**M-10 Reminder manager (extend `/reminders`)**
- Owner: Miko. User: member. Purpose: create, edit, cancel, see timezone and status.
- Backend: `reminders.create`, `reminders.list`, `reminders.upcoming`,
  `reminders.cancel`. `reminders.edit` does not exist (**Backend-missing** for edit).
- Status: Existing-incomplete. Priority: P2.

**M-11 Proactive suggestions surface**
- Owner: Miko. User: member. Purpose: lesson-done → practise, contest → prep,
  error → troubleshooting.
- Backend: `server/miko/proactive.ts` (module, no procedure, in-memory state).
  **Backend-missing** for real data. Status: Missing-optional. Priority: P3.

**M-12 Miko usage and allowance card**
- Owner: Miko + shared. User: member. Purpose: tokens left today, rank allowance,
  reset time.
- Backend: `usageTracker.getDailyUsage`, `rankUsage.summarizeRankUsageForUser` exist,
  no procedure. **Backend-missing** (one read procedure).
- Status: Missing-required. Priority: P2.

**M-13 Response feedback control (embedded)**
- Owner: Miko. User: member. Thumbs up/down, category, correction.
- Backend: `aiFeedback.submit` exists. Status: Missing-required. Priority: P2.

**M-14 Voice and interaction settings**
- Owner: Miko. User: member. Voice exists only as a separate LiveKit room feature
  (`voice.*`, `/live`). Miko voice is **Future**. Priority: P3.

### 4.2 Judge AI (member-facing)

**J-01 Submission result panel (extend `/problem/[slug]`)**
- Owner: Judge. User: member. Purpose: show verdict, per-test results, score and
  summary. Add: route used, evaluation version, review status.
- Backend: `practice.submit` result + `judge_evaluations` row.
- Status: Existing-complete for verdict, Existing-incomplete for evidence.
- Priority: P1 (evidence fields), P2 (full detail).

**J-02 Submission detail screen**
- Owner: Judge. User: member (own only) and staff.
- Purpose: one attempt with code, judge output, evaluation, history.
- Proposed route: `/submission/[id]`.
- Backend: `practice.submissions`, `judge.listEvaluations({submissionId})`,
  `judge.getEvaluation`, `judge.integrity` (admin).
- Permissions: ownership check exists on the server.
- Status: Missing-required. Priority: P1.

**J-03 Appeal form (modal from J-02)**
- Owner: Judge. User: member (own submission only).
- Backend: `judge.appeal` exists.
- Status: Missing-required. Priority: P2.

**J-04 Appeal status (embedded in J-02)**
- Owner: Judge. User: member. Purpose: see the appeal state and decision.
- Backend: **Backend-missing** (no list/detail procedure for `judge_appeals` for
  the appellant). Status: Missing-required (blocked). Priority: P2.

### 4.3 Judge AI (staff)

**J-05 Evaluation review queue**
- Owner: Judge. User: reviewer, mentor, admin. Purpose: list evaluations that need
  review, filter by status, route and date.
- Proposed route: `/admin/judge/queue`, linked from `/admin-centre`.
- Backend: `judge.listEvaluations` (admin list, limit 50, no filters, no pagination).
- Status: Missing-required. Priority: P1.

**J-06 Evaluation detail and evidence**
- Owner: Judge. User: reviewer, admin. Purpose: criterion scores, deterministic
  results, validation flags, model, rubric and evaluation version, integrity check.
- Backend: `judge.getEvaluation`, `judge.integrity`.
- Status: Missing-required. Priority: P1.

**J-07 Review decision form**
- Owner: Judge. User: reviewer, admin. Uphold, override, refer, with note and score.
- Backend: `judge.review` exists (writes `judge_review_decisions`,
  sets `reviewStatus = "reviewed"`). Status: Missing-required. Priority: P1.

**J-08 Appeals inbox**
- Owner: Judge. User: reviewer, admin. Purpose: all appeals, newest first, open → decided.
- Backend: **Backend-missing** (no procedure reads `judge_appeals`).
- Status: Missing-required (blocked). Priority: P2.

**J-09 Suspicious or ambiguous submission queue**
- Owner: Judge. User: reviewer, admin.
- Backend: **Backend-missing** for the query. `fairness.ts` has distribution flags;
  `judge_evaluations.validationFlags` exists but nothing aggregates it.
- Status: Missing-optional. Priority: P2.

**J-10 Evaluation history and audit (per submission and global)**
- Owner: Judge. User: reviewer, admin, auditor.
- Backend: `judge_evaluations` + `judge_review_decisions` exist; no audit listing
  procedure. Status: Missing-required. Priority: P2.

**J-11 Scoring policy and rubric versions**
- Owner: Judge. User: judge administrator (new role). Purpose: inspect rubric
  versions, see which are immutable because evaluations exist.
- Backend: `judge_rubric_versions` table, `rubricCompliance.isRubricVersionImmutable`;
  no CRUD procedure. **Backend-missing**. Status: Missing-optional. Priority: P3.

**J-12 Test-case administration**
- Owner: Judge. User: problem author, contest manager.
- Backend: problems are seeded; `problems` has `testCases`, but no create/update
  procedure exists (`server/routers.ts` has no `problems.create`). **Backend-missing**.
- Status: Missing-required. Priority: P2.

**J-13 Language and runtime configuration**
- Owner: Judge. User: judge administrator. Source of truth today:
  `server/judge.ts` `LANGUAGE_IDS`, `JUDGE0_URL`. Read-only view is possible from
  `ai.status`-style endpoint only after a new procedure. **Backend-missing**.
- Status: Missing-optional. Priority: P3.

**J-14 Judge service health**
- Owner: Judge + Platform. User: operator. Purpose: Judge0 reachable, queue depth,
  last failure. Backend: **Backend-missing** (no health probe; `judgeCode` fails
  inline). Status: Missing-required. Priority: P2.

**J-15 Judge banner on problem page for contest mode**
- Owner: Judge. User: member. Purpose: "AI coach disabled during a timed round".
  Note: contests page already states no AI assistants during a timed round
  (`app/contests.tsx:85`), but no code enforces it. **Permission-missing**.
- Status: Missing-required. Priority: P1 (policy enforcement, not a new screen).

### 4.4 Shared AI Platform (administration)

All platform screens are staff-only. Entry is `/admin-centre` (new "AI platform"
group) and, for operators, a dedicated hub. Screens marked **Backend-missing** need
new procedures before any UI.

**P-01 AI operations dashboard**
- User: operator, AI platform admin. Purpose: one view of Miko, Judge, Code Copilot,
  provider health, queue depth, errors, budget.
- Backend: `getMonitoringSnapshot` (unused), `checkAllProviders`, `getGlobalState`.
  **Needs a procedure**. Status: Missing-required. Priority: P1.

**P-02 Provider directory and health**
- User: operator. Shows NVIDIA, Groq: configured, healthy, last check, limits.
- Backend: `checkAllProviders`, `isProviderConfigured`, `MODEL_REGISTRY`.
  Status: Missing-required (read-only is cheap). Priority: P1.

**P-03 Provider configuration and credentials**
- User: security admin / platform owner. Purpose: set companion and judge keys,
  test connection, rotate.
- Backend: `getProviderCredentials` reads env only. No encrypted credential store.
  **Backend-missing**, and the UI must never render a key value.
- Status: Missing-optional (env-managed is acceptable short term). Priority: P2.

**P-04 Connection test**
- User: operator. Runs one cheap call per provider and shows latency.
- Backend: `checkProviderHealth` is a configuration check, not a live call.
  **Backend-missing** (live probe). Status: Missing-optional. Priority: P2.

**P-05 Model registry**
- User: operator. Lists registered models, role (companion/judge/shared), limits,
  enabled.
- Backend: `MODEL_REGISTRY` (code constant), `modelVersions.list`/`register` (DB
  table, admin). Two sources of truth — pick one before building the screen.
- Status: Missing-required. Priority: P2.

**P-06 Model assignment and fallback configuration**
- User: AI platform admin. Purpose: choose companion and judge models, order of
  fallback, budget per system.
- Backend: `routeModel` returns the first registered model; no persistence.
  **Backend-missing**. Status: Missing-required. Priority: P2.

**P-07 System configuration (Miko / Judge / Code Copilot)**
- User: AI platform admin. Purpose: enable or disable each system, set limits,
  show which model and prompt version each uses.
- Backend: prompts are code (`mikoPrompts.ts`, judge prompts inside the evaluator).
  No version table. **Backend-missing**. Priority: P2.

**P-08 Miko configuration and prompt versions**
- User: AI platform admin. Read current prompt version, view change history.
- Backend: **Backend-missing** (prompts are string constants).
- Status: Missing-optional. Priority: P3.

**P-09 Judge configuration (thresholds, partial credit, rubric defaults)**
- User: judge administrator. Backend: **Backend-missing**.
- Status: Missing-optional. Priority: P3.

**P-10 Usage dashboard (global, by system, provider, model)**
- User: operator, admin, billing manager. Purpose: tokens, requests, trends.
- Backend: `ai_daily_usage` has no system/provider/model columns. **Backend-missing**
  (schema change), then a read procedure. Status: Missing-required. Priority: P2.

**P-11 Cost and budget**
- User: billing manager, owner. Purpose: spend, thresholds, alerts.
- Backend: none. **Backend-missing**. Priority: P3.

**P-12 Quotas and rate-limit configuration**
- User: AI platform admin. Backend: `allowanceConfig.ts` (code), `globalGovernor`,
  `userGovernor` (in-memory). **Backend-missing** for persisted settings.
- Status: Missing-optional. Priority: P3.

**P-13 Live request monitoring**
- User: operator. Purpose: recent requests with system, model, latency, outcome.
- Backend: **Backend-missing** (no request log table). Priority: P3.

**P-14 Error and latency monitoring**
- User: operator. Backend: **Backend-missing** (no metrics store).
- Status: Missing-optional. Priority: P3.

**P-15 Queue and background-job monitoring**
- User: operator. Backend: in-memory governor state only; `_core/index.ts` exposes
  admin reminder-processing and usage-cleanup hooks. **Backend-missing** for history.
- Priority: P3.

**P-16 Security incidents (screen for existing router)**
- User: security admin. Purpose: list `ai_security_incidents`, record one.
- Backend: `aiSecurity.listIncidents`, `aiSecurity.recordIncident`.
- Status: Existing-inaccessible (API only). Priority: P2.

**P-17 Knowledge base management**
- User: admin, content editor. Purpose: add, verify, search and list knowledge docs.
- Backend: `knowledge.add`, `knowledge.search`, `knowledge.list`.
- Status: Existing-inaccessible. Priority: P2.

**P-18 AI feedback review**
- User: admin, learning manager. Purpose: read ratings and corrections, mark handled.
- Backend: `aiFeedback.list`; no status field, so "handled" needs schema work.
- Status: Existing-inaccessible. Priority: P2.

**P-19 Model versions admin**
- User: operator. Purpose: list and register model versions with config and active flag.
- Backend: `modelVersions.list`, `modelVersions.register`. There is no update or
  deactivate procedure, and no rollback.
- Status: Existing-inaccessible. Priority: P2.

**P-20 Evaluation suite runner**
- User: operator. Purpose: run the built-in AI suite and compare past runs.
- Backend: `evaluation.run`, `evaluation.list`, table `eval_runs`.
- Status: Existing-inaccessible. Priority: P2.

**P-21 Model playground / prompt testing**
- User: operator, AI platform admin. Purpose: one prompt, several models, compare.
- Backend: `council.review` does this for admin seats (council screen exists);
  a general playground is **Backend-missing**. Status: Missing-optional. Priority: P3.

**P-22 AI access control and permission mapping**
- User: platform owner, security admin. Purpose: map `ai.view_metrics`,
  `ai.manage_config`, Judge review and appeal rights to roles.
- Backend: RBAC tables and screens exist; AI procedures still check
  `role === "admin"`. **Permission-missing**. Priority: P1 (blocker for P-screens).

**P-23 AI audit log**
- User: auditor, security admin. Purpose: who changed models, prompts, providers,
  budgets, and who read Judge evidence.
- Backend: `tool_audit_log` table and `role_audit_log` exist; **no writer for AI
  admin actions** (`buildAdminAction` is unused) and no reader procedure.
- Status: Missing-required. Priority: P1 (blocker before any write screen).

**P-24 Storage and retention settings**
- User: security admin. Purpose: 48 h conversation / 24 h file retention, 15 MB file,
  100 MB user quota.
- Backend: constants in `server/miko/storage.ts`; no persisted policy or cleanup UI.
- Status: Missing-optional. Priority: P3.

**P-25 Provider failure and recovery history**
- User: operator. Backend: circuit breaker is in memory; **Backend-missing**.
- Status: Missing-optional. Priority: P3.

### 4.5 Shared screens and extensions

**S-01 Admin centre AI group (extend `/admin-centre`)**
- Purpose: one entry to all AI platform and Judge administration screens.
- Status: Missing-required. Priority: P1.

**S-02 Header Copilot shortcut (exists)**
- `AssistantButton` in `components/kit.tsx`. Change target and label when Miko
  ships. Status: Existing-complete, needs relabel. Priority: P2.

**S-03 AI availability notice**
- Purpose: tell a member when a provider is down instead of a failed send.
- Backend: `ai.status` (configured only). Extend to health. Priority: P2.

**S-04 Connected services AI row (extend `/connected-services`)**
- Purpose: show AI provider configured state without secrets.
- Status: Missing-optional. Priority: P3.

---

## Part 5 — Missing screen report

Grouped by dependency. "Blocked" means the screen cannot be safe or useful until the
named backend work exists.

| Screen | Route proposal | Blocked by |
| --- | --- | --- |
| J-02 Submission detail | `/submission/[id]` | none (APIs exist) |
| J-03 Appeal modal | modal in J-02 | none |
| J-04 Appeal status | embedded in J-02 | `judge_appeals` read procedure |
| J-05 Review queue | `/admin/judge/queue` | filters/pagination in `judge.listEvaluations` |
| J-06 Evaluation detail | `/admin/judge/evaluation/[id]` | none |
| J-07 Review decision | modal/section in J-06 | none |
| J-08 Appeals inbox | `/admin/judge/appeals` | appeals list procedure |
| J-09 Ambiguous queue | `/admin/judge/flagged` | aggregation query |
| J-10 Judgment audit | `/admin/judge/audit` | audit listing procedure |
| J-11 Rubric versions | `/admin/judge/rubrics` | rubric CRUD |
| J-12 Test-case admin | `/admin/problems` | problems CRUD |
| J-13 Runtime config | `/admin/judge/runtimes` | config read procedure |
| J-14 Judge health | embedded in P-01 | Judge0 health probe |
| M-01 Miko workspace | `/ai-assistant` (rebuild) | none (miko.chat exists) |
| M-02 Conversation history | panel in M-01 | conversations tables |
| M-03 Conversation search | panel in M-02 | conversations tables + search |
| M-04 Contextual Miko | embedded | M-01 first |
| M-05/06 Memory | `/miko/memory` | memory store + deletion |
| M-07 Personalisation | card in `/settings` | preference persistence |
| M-08 Tool approval | modal | none (tools exist) |
| M-09 Activity strip | embedded | none |
| M-11 Proactive | home card / banner | persistence + preference |
| M-12 Usage card | embedded | usage writer, then read procedure |
| M-13 Feedback control | embedded | none |
| P-01 Operations dashboard | `/admin/ai` | monitoring procedure |
| P-02 Provider health | `/admin/ai/providers` | monitoring procedure |
| P-03 Credentials | `/admin/ai/providers/[id]` | encrypted credential store |
| P-05 Model registry | `/admin/ai/models` | decide source of truth |
| P-06 Assignments/fallback | `/admin/ai/routing` | persisted routing |
| P-07 System config | `/admin/ai/systems` | prompt/config versioning |
| P-10 Usage dashboard | `/admin/ai/usage` | usage writer + schema columns + procedure |
| P-16 Security incidents | `/admin/ai/security` | none |
| P-17 Knowledge base | `/admin/ai/knowledge` | none |
| P-18 Feedback review | `/admin/ai/feedback` | handled-status column |
| P-19 Model versions | `/admin/ai/model-versions` | update/deactivate procedures |
| P-20 Eval suite | `/admin/ai/evaluation` | none |
| P-23 AI audit log | `/admin/ai/audit` | writer + reader |
| P-26 Integration events | `/admin/ai/integrations` | processing path, retry, failure reason |
| P-27 Tool governance | `/admin/ai/tools` | `tool_audit_log` writer |
| P-28 Sandbox monitoring | `/admin/judge/sandbox` | `sandbox_executions` writer, Judge0 probe |
| P-29 Miko administration | `/admin/ai/miko` | prompt versions, tool state |
| S-01 Admin centre AI group | `/admin-centre` | none |

Optional or future screens are listed in Part 4 and excluded here to avoid inflating
the count.

---

## Part 6 — Existing screen extension report

| Existing screen | File | AI extension | Risk if added |
| --- | --- | --- | --- |
| Home `/` | `app/(tabs)/index.tsx` | One Miko prompt card and one usage line; no chat surface | Clutter; keep it one card |
| Learn `/learn` | `app/(tabs)/learn.tsx` | Miko pill ("explain this path") | None |
| Lesson | `app/learn/[path].tsx` | M-04 contextual panel seeded with the lesson | Must send only public lesson text |
| Practise `/practice` | `app/(tabs)/practice.tsx` | Judge status line, link to submissions | None |
| Problem | `app/problem/[slug].tsx` | Reframe `AiCoach` as M-04, add Judge evidence fields, add contest-mode block | Do not weaken judge visibility rules |
| Submissions | `app/submissions.tsx` | Row opens J-02 | Needs detail route |
| AI assistant | `app/ai-assistant.tsx` | Rebuild as M-01 (Miko) | Users see a new name; keep old URL |
| Reminders | `app/reminders.tsx` | Add create/edit, timezone, status | Reminder time must resolve on server |
| Settings | `app/settings.tsx` | M-07 card, M-12 usage card | Settings screen is already long; use two cards, not a new page |
| Admin centre | `app/admin-centre.tsx` | S-01 "AI platform" and "Judge" groups | RBAC gates must render per role |
| Connected services | `app/connected-services.tsx` | AI provider row | Never show a key |
| Notifications | `app/notifications.tsx` | Reminder delivery rows already flow here | None |
| Support | `app/support.tsx` | "Report an AI answer" prefill | None |
| Projects | `app/project/[slug].tsx` | M-04 project context | Project must be visible to the user |
| Commons / Connect | `app/(tabs)/community.tsx` | Quick link label "Miko" instead of "AI assistant" | None |
| Council review | `app/council-review.tsx` | Move under `/admin/ai` and rename to model council | Admin only |
| Contests | `app/contests.tsx` | Enforce the no-AI-during-round rule on Miko and coach | Needs server-side round check |

Screens that must **not** get an AI surface: legal, welcome, auth, message composer,
moderation, follower lists.

---

## Part 7 — Navigation architecture

Current shell: five tabs (Home, Learn, Practise, Connect, Profile), bottom bar on
mobile and left rail on desktop (`app/(tabs)/_layout.tsx`), plus a collapsible header
menu (`BrandHeader`) that holds shortcuts including the Copilot button.

Proposal, keeping the shell:

- **Member surfaces (no new tab).** Miko lives behind the existing header Copilot
  button and the Connect quick link (`/ai-assistant`). Contextual Miko is a panel on
  lesson, problem and project screens. Judge detail hangs off `/submissions` and the
  problem result panel. Nothing new goes in the bottom bar — five tabs stay.
- **Mobile.** Miko opens as a full-screen modal route (`presentation: "modal"`) from
  the Copilot button so the tab bar is not covered awkwardly. Conversation history is
  a sheet inside Miko. Judge detail is a pushed screen from `/submissions`.
- **Tablet.** Miko uses a two-pane layout: conversation list (280 px) + chat. Judge
  detail uses a single column with sticky header.
- **Desktop.** Miko uses a three-column layout: history, conversation, context
  (activity + usage + tools). Admin screens use the left rail with a sub-list.
- **Admin navigation.** `/admin-centre` gains two groups: "Judge operations"
  (queue, appeals, flagged, audit, rubrics, problems, runtimes, health) and
  "AI platform" (dashboard, providers, models, routing, systems, usage, security,
  knowledge, feedback, model versions, evaluation suite, audit, storage policy).
  Each row is hidden when the role lacks the permission.
- **Entry rules.** Miko is one tap from any screen via the header. Judge is one tap
  from a submission and one tap from `admin-centre`. Platform is three taps from the
  Profile tab at most.
- **No duplicate surfaces.** `AiCoach` becomes the contextual Miko panel. The generic
  assistant screen becomes Miko. `council-review` becomes a platform tool. No second
  chat screen, no second judge result page.

---

## Part 8 — Role and permission matrix

Roles as they exist today: `user.role` (`user`, `admin`, plus mentor/staff values in
code) and `profiles.staffRole`; RBAC built-in roles in `server/rbac/roles.ts`
(`platform.owner`, `platform.admin`, `platform.security_admin`,
`platform.operations_manager`, `platform.technical_operator`,
`platform.billing_manager`, `platform.learning_manager`, `platform.mentor`,
`platform.contest_manager`, community, group and workspace roles).

| Screen group | Member | Mentor / reviewer | Contest manager | Security admin | AI platform admin / technical operator | Platform owner |
| --- | --- | --- | --- | --- | --- | --- |
| M-01, M-04, M-09, M-13 | yes (own) | yes | yes | yes | yes | yes |
| M-02, M-03 (own conversations) | yes | yes | yes | no cross-user | no cross-user | no cross-user by default |
| M-05, M-06 memory | yes (own) | own | own | no | no | no |
| M-07, M-12 | yes (own) | own | own | own | own | own |
| J-01, J-02, J-03 (own) | yes | yes | yes | no | no | no |
| J-05, J-06, J-07 | no | yes (`learning.review_submissions`, `competitions.review_submissions`) | yes (`competitions.review_submissions`) | read-only | no | yes |
| J-08 appeals adjudication | no | yes | yes | read-only | no | yes |
| J-09 flagged | no | yes | yes | read-only | no | yes |
| J-10 Judge audit | no | read | read | read | read | yes |
| J-11 rubrics, J-12 test cases, J-13 runtimes | no | no | yes (own contests) | no | no | yes |
| J-14 Judge health | no | no | no | yes | yes | yes |
| P-01, P-02, P-14, P-15, P-25 | no | no | no | yes | yes | yes |
| P-03 credentials | no | no | no | yes (no value shown) | no | yes |
| P-05, P-06, P-07 | no | no | no | read | yes (`ai.manage_config`) | yes |
| P-10 usage | no | no | no | read | yes (`ai.view_metrics`) | yes |
| P-11 cost and budget | no | no | no | read | read | yes (`platform.manage_billing`) |
| P-16 security incidents | no | no | no | yes | read | yes |
| P-17 knowledge, P-18 feedback | no | no | no | no | yes | yes |
| P-19, P-20 | no | no | no | no | yes | yes |
| P-22 access control | no | no | no | yes | no | yes |
| P-23 AI audit | no | no | no | yes | read | yes |
| P-26 integration events | no | no | no | read | read | yes |
| P-27 tool governance | no | no | no | yes | read | yes |
| P-28 sandbox monitoring | no | no | no | read | yes | yes |
| P-29 Miko administration | no | no | no | read | yes (`ai.manage_config`) | yes |

Missing permissions to add before these screens ship:

- `judge.view_evaluations`, `judge.review_evaluations`, `judge.adjudicate_appeals`,
  `judge.manage_policies`, `judge.manage_test_cases`, `judge.view_audit`.
- `ai.manage_providers`, `ai.manage_models`, `ai.view_usage`, `ai.manage_budgets`,
  `ai.view_audit`, `ai.manage_retention`.
- `miko.view_user_conversations` should **not** exist as a broad permission.
  Any support access to conversations must be scoped, time-boxed and audited.

Least-privilege notes: `platform.admin` today has no AI keys; that is correct and
should stay. `platform.technical_operator` currently has `ai.view_metrics` and
`ai.manage_config`; that is the closest thing to an AI operator role and should not
be granted to community roles.

---

## Part 9 — Backend dependency matrix

| Screen | Procedures / services | Data | Existing? | Missing work |
| --- | --- | --- | --- | --- |
| M-01 | `miko.chat`, `miko.context`, `miko.tools.list` | none persisted | yes | streaming transport (tRPC mutation is not streaming), conversation tables |
| M-02 / M-03 | — | — | no | `miko_conversations`, `miko_messages`, expiry job, search |
| M-04 | `miko.chat` with `currentRoute`, `miko.location.update`, `miko.location.resolve` | in-memory location | partial | server-side route allow check already exists |
| M-05 / M-06 | — | — | no | memory store, deletion + audit |
| M-07 | — | — | no | persisted preferences |
| M-08 | `miko.tools.execute`, `miko.tools.requiresConfirmation` | tool definitions | yes | audit of approvals |
| M-09 | `miko.chat` → `activity[]` | none | yes | UI only |
| M-10 | `reminders.*` | `reminders` | yes | `reminders.edit`, timezone UI, create form |
| M-11 | `server/miko/proactive.ts` | in-memory | partial | persistence, procedure, preference gate |
| M-12 | `usageTracker.getDailyUsage`, `rankUsage.summarizeRankUsageForUser` | `ai_daily_usage` | module only, **no live writer** | persist usage from live paths, then a read procedure, then allowance exposure |
| M-13 | `aiFeedback.submit` | `ai_feedback` | yes | UI only |
| J-01 | `practice.submit` | `practice_submissions`, `judge_evaluations` | yes | reliability of the audit insert (currently warns on failure) |
| J-02 | `practice.submissions`, `judge.listEvaluations`, `judge.getEvaluation` | same | yes | submission detail query, appeal state |
| J-03 | `judge.appeal` | `judge_appeals` | yes | UI only |
| J-04 | — | — | no | appellant read procedure |
| J-05 | `judge.listEvaluations` | `judge_evaluations` | partial | filters, pagination, review-status query |
| J-06 | `judge.getEvaluation`, `judge.integrity` | same | yes | join to submission and problem |
| J-07 | `judge.review` | `judge_review_decisions` | yes | UI, audit record |
| J-08 | — | `judge_appeals` | no | list/detail procedure |
| J-09 | — | `validationFlags` | no | aggregation query |
| J-10 | — | `judge_evaluations`, `judge_review_decisions` | no | audit listing |
| J-11 | `rubricCompliance.isRubricVersionImmutable` | `judge_rubric_versions` | partial | CRUD |
| J-12 | — | `problems.testCases` | no | problem CRUD |
| J-13 | — | `LANGUAGE_IDS`, `JUDGE0_URL` | no | read procedure |
| J-14 | — | — | no | Judge0 health probe |
| P-01 | `getMonitoringSnapshot`, `getGlobalState`, `checkAllProviders` | `ai_global_state` | services only | procedure + UI |
| P-02 | `checkAllProviders`, `MODEL_REGISTRY` | none | services only | procedure + UI |
| P-03 | `getProviderCredentials` | env | partial | encrypted credential table, write procedure |
| P-05 | `modelVersions.list/register`, `MODEL_REGISTRY` | `model_versions`, code | partial | update/deactivate, one source of truth |
| P-06 | `routeModel` | code | partial | routing table + procedure |
| P-07 | `buildSystemPrompt`, judge prompts | code | partial | prompt/config version table |
| P-10 | `usageTracker` | `ai_daily_usage` | partial | system/provider/model columns, read procedure |
| P-11 | — | — | no | price table, budgets, alert thresholds |
| P-12 | `allowanceConfig`, governors | in-memory | partial | persisted settings + procedure |
| P-13 / P-14 / P-15 | — | — | no | request log, metrics store |
| P-16 | `aiSecurity.listIncidents`, `recordIncident` | `ai_security_incidents` | yes | UI only |
| P-17 | `knowledge.add/search/list` | `knowledge_documents` | yes | UI only |
| P-18 | `aiFeedback.list` | `ai_feedback` | partial | handled status |
| P-19 | `modelVersions.list/register` | `model_versions` | yes | UI only |
| P-20 | `evaluation.run/list` | `eval_runs` | yes | UI only |
| P-21 | `council.review` (admin) | none | partial | general playground |
| P-22 | RBAC routers | `role_*` tables | yes | AI permission keys + procedure checks |
| P-23 | `requireAdmin`, `buildAdminAction` | `tool_audit_log`, `role_audit_log` | partial | writer + reader |
| P-24 | `server/miko/storage.ts` constants | none | partial | policy table |
| P-26 | `integration.listPending` | `integration_events` | partial | detail, retry, process, done/failed list |
| P-27 | `TOOL_ALLOWLIST`, `miko.tools.list` | `tool_audit_log` | partial | audit writer, per-tool read procedure |
| P-28 | `judgeCode` inline result | `judge_evaluations`, `sandbox_executions` | partial | execution writer, health probe |
| P-29 | prompt, identity, permission and storage constants | `knowledge_documents` | partial | prompt versions, tool state, config procedure |

---

## Part 10 — UX and responsive requirements

Shared interaction rules:

- **Chat.** Composer sits above the keyboard and above the tab bar. Enter sends on
  web (`Shift+Enter` newline); the send button sends on mobile. Stop replaces send
  while streaming.
- **Streaming.** Tokens appear as they arrive. A cancelled send keeps the partial
  text and offers Retry. Retries reuse the same input; no duplicate tool side effects
  (`miko.tools.execute` must be idempotent per confirmation).
- **Activity.** A single collapsed line ("Reading your problem, waiting for the
  model…") expands to the returned `activity[]` list. Never show hidden reasoning.
- **Confirmation.** Class C and D tools open a sheet with the exact action, the
  target and Cancel. The confirm button is never the default focus on mobile.
- **Judge results.** Verdict first, then score, then per-test rows, then evidence.
  Compilation, runtime, wrong answer, timeout, memory and infrastructure failures use
  different labels and colours. Infrastructure failure says "judge unavailable", never
  "wrong answer".
- **Appeals.** One appeal per evaluation. The form shows the preserved evaluation and
  the reason field. Submitted state is visible afterwards.
- **Admin lists.** Search + filter chips + pagination (`Pagination` in kit). Row
  opens a detail screen. Destructive actions (override score, disable model) require
  a confirmation with the reason typed in.
- **Denied states.** Every admin screen renders "You do not have access" with the
  required permission key, never a blank page.
- **Mobile admin.** Tables become stacked cards. Sticky filter row. One primary action
  per card.
- **Empty and error.** Each list has an empty state with one action, an error state
  with Retry, and a skeleton while loading. `LoadingView`, `ErrorView`, `EmptyState`
  already exist in `components/kit.tsx`.
- **Offline.** Sends fail with "You are offline" and keep the draft. No queue of AI
  requests.
- **Success.** `Toast` for saves, model changes, appeals and review decisions.

Screen-specific layouts:

| Screen | Mobile 390 | Tablet 768 | Desktop 1280 |
| --- | --- | --- | --- |
| M-01 | Full-screen modal, one column | Two panes (history + chat) | Three panes (+ context) |
| M-02 | Bottom sheet | Left pane | Left column |
| M-04 | Bottom sheet over content | Right panel 360 px | Right panel 420 px |
| J-01 | Inline card under the result | Same | Same, wider test rows |
| J-02 | Single column, sticky verdict | Two columns | Two columns + side evidence |
| J-05 / J-08 | Card stack with filters | Card stack | Table with sticky header |
| P-01 | Status cards stacked | 2-column grid | 3-column grid + trend rows |
| P-10 | Totals then one chart | Two charts | Charts + table |

---

## Part 11 — Security and governance gaps

Ordered as blockers before a screen can be exposed.

1. **Judge writes are best-effort.** `practice.submit` wraps the `judge_evaluations`
   insert in `try/catch` and only warns. A queue screen would show missing rows.
   Make the write transactional with the submission status.
2. **Reasoning evaluator unauthenticated path.** `evaluateReasoning` is not wired. When
   it is wired, submissions must stay wrapped as untrusted, validation must gate the
   score (`independentValidation`), and deterministic results must stay authoritative.
3. **AI admin checks ignore RBAC.** `aiSecurity`, `aiFeedback`, `knowledge`,
   `modelVersions`, `evaluation`, `judge.review` use `role === "admin"`. Before the
   platform screens ship, these must check `ai.manage_config` / `ai.view_metrics` /
   judge permissions.
4. **No AI admin audit write.** `buildAdminAction` is unused. Any write screen
   (model change, credential, budget, review decision) needs an audit row before it
   is exposed.
5. **Conversation privacy.** No conversation store exists today, which is safe but
   blocks history. When it is added: per-user RLS, 48 h expiry, no staff browse-all,
   any support access time-boxed and audited.
6. **Provider credentials in the client.** The UI must show only
   `configured: true/false` and a masked last-four. No procedure may return a key.
   `getProviderCredentials` is server-only today and must stay that way.
7. **Prompt injection through submissions and files.** `judgeSecurity.containsInjection`
   and `aiSecurity` exist. The Judge detail screen must not render raw model prompts
   and must mark untrusted submission text.
8. **Contest integrity.** `app/contests.tsx:85` tells members not to use AI in a timed
   round, but no server check exists. Miko and coach must be blocked during a live
   round once a screen exposes them.
9. **Cost abuse.** Sends are limited by `aiGuard` and `userGovernor`, but there is no
   visible quota and no budget cap. Exposing Miko widely without M-12 and P-11 is a
   cost risk.
10. **Data retention.** Retention values live in code (`server/miko/storage.ts`).
    Expose them only after they are enforced by a cleanup job with evidence.
11. **Judge evidence access.** No permission distinguishes a reviewer from an admin.
    Add judge permissions before the queue ships.

---

## Part 12 — Prioritised implementation roadmap

**P0 — blockers (no new member surface until done)**

1. Make the `judge_evaluations` write transactional with `practice.submit`.
2. RBAC checks for AI and Judge procedures; add the judge permission keys.
3. AI admin audit writer + reader (`buildAdminAction` → `tool_audit_log`).
4. Decide the single model source of truth (`MODEL_REGISTRY` vs `model_versions`).
5. Contest-mode block for Miko and coach, server-side.
6. Add member usage read procedure (`summarizeRankUsageForUser`) so cost is visible.

**P1 — first usable ecosystem**

7. M-01 Miko workspace (rebuild `/ai-assistant` on `miko.chat`).
8. M-09 activity strip + M-08 tool approval sheet.
9. M-04 contextual Miko panel, with `AiCoach` folded in.
10. J-02 submission detail + J-01 evidence fields.
11. J-05 queue, J-06 detail, J-07 review decision.
12. S-01 admin centre AI groups.
13. P-01 operations dashboard (read-only, from `getMonitoringSnapshot`).
14. P-02 provider health (read-only).

**P2 — full operations**

15. M-02 conversation history (+ tables), M-03 search, M-12 usage card, M-13 feedback.
16. M-07 personalisation, M-10 reminder create and edit.
17. J-03 appeal, J-04 appeal status, J-08 appeals inbox.
18. J-10 Judge audit, J-12 test-case admin, J-14 Judge health.
19. P-05 model registry, P-06 routing, P-07 system config (after P0-4).
20. P-10 usage dashboard (needs schema columns).
21. P-16 security incidents, P-17 knowledge base, P-18 feedback review,
    P-19 model versions, P-20 evaluation suite, P-22 access control, P-23 audit screen.

**P3 — advanced**

22. M-05/M-06 memory, M-11 proactive, M-14 voice.
23. J-09 flagged queue, J-11 rubrics, J-13 runtimes.
24. P-03/P-04 credentials and connection tests, P-11 budgets, P-12 quotas,
    P-13/P-14/P-15 monitoring history, P-21 playground, P-24 retention, P-25 recovery.

Sequencing notes: Miko first for user value, but P0-1 to P0-6 first because every
later screen depends on the data being trustworthy. Judge staff screens depend on
P0-2 and P0-3. Usage and cost screens depend on the schema change in P2-20, which must
land before P-10 and P-11. Routing screens depend on P0-4.

---

## Part 13 — Acceptance criteria

For any screen to be called complete:

1. The route renders at 390, 768 and 1280 px with no horizontal scroll.
2. Every data view has loading, empty and error states, and error has Retry.
3. Every shown value comes from a named procedure; no placeholder counts.
4. Permission is enforced on the server, and the client shows a denied state.
5. Guests see a sign-in state on member screens; non-staff see a denied state on staff
   screens.
6. Destructive or consequential actions ask for confirmation and write an audit row.
7. No provider key, system prompt or hidden test case appears in the client payload.
8. Judge screens never present an infrastructure failure as a wrong answer.
9. Miko screens never present a failed send as success; the activity strip matches the
   server response.
10. Type check passes; the web export builds; the screen was viewed at the three
    widths on a real build (mobile width verified in a browser at minimum).
11. A focused test covers each new procedure that writes data.
12. The screen is reachable from navigation without typing a URL.

---

## Part 14 — Final recommendations

Recommended screen count. Full pages are counted once; panels, sheets, modals and
reusable components are counted separately and never as pages.

**Miko — 10 units**
- Full pages: 1 (M-01 Miko workspace). Optional future page: 1 (M-05 memory).
- Panels/sheets: 3 (M-02 history, M-03 search, M-04 contextual panel).
- Modals/embedded: 5 (M-07 settings card, M-08 approval sheet, M-09 activity strip,
  M-12 usage card, M-13 feedback).
- Existing screen extension: 1 (M-10 reminders).
- Future/optional: 2 (M-05/M-06 memory page, M-11 proactive surface).

**Judge — 11 units**
- Member pages: 1 (J-02 submission detail) + extension of J-01 and `/submissions`.
- Member modal: 1 (J-03 appeal), member embedded: 1 (J-04 status).
- Staff pages: 6 (J-05 queue, J-06 detail, J-08 appeals inbox, J-09 flagged,
  J-10 audit, J-12 test cases).
- Staff modals/config: 2 (J-07 review decision, J-11 rubrics). Read-only:
  J-13 runtimes, J-14 health (embed in P-01).

**AI Platform — 14 primary units, plus 4 pages added in Part 17**
- Pages added after baseline verification: 4 (P-26 integration events, P-27 tool
  governance, P-28 sandbox monitoring, P-29 Miko administration).
- Pages: 8 (P-01 dashboard, P-02 providers, P-05 models, P-06 routing, P-07 systems,
  P-10 usage, P-16 security, P-23 audit).
- Pages for existing APIs: 4 (P-17 knowledge, P-18 feedback, P-19 model versions,
  P-20 evaluation suite).
- Pages dependent on new backend: 6 optional (P-03 credentials, P-11 cost,
  P-12 quotas, P-13 monitoring, P-21 playground, P-24 retention).
- Embedded: P-22 access control (extend existing RBAC screens), P-04/P-14/P-15/P-25
  (inside P-01/P-02).

**Shared — 3 units**
- S-01 admin centre AI groups (extension), S-03 availability notice (component),
  S-04 connected-services AI row (extension). S-02 header button exists.

**Existing ManguCodes screens requiring AI extension — 12**
Home, Learn, Lesson, Practise, Problem, Submissions, Reminders, Settings,
Admin centre, Connected services, Contests, Council review.
No AI surface: legal, welcome, auth, composer, moderation, followers.

**Totals**
- Full pages to build: 1 Miko + 7 Judge + 16 Platform = **24 pages**
  (P-26 to P-29 added after baseline verification; further platform pages are optional
  or blocked on new backend).
- Panels, sheets, modals, embedded components: **12**
- Existing screens to extend: **12**
- Duplicate screens eliminated: `AiCoach` folded into M-04; generic assistant
  becomes M-01; `council-review` becomes a platform tool. No second chat, no second
  judge result page.

Recommended first slice: M-01 + M-09 + M-08, J-02 + J-05 + J-06 + J-07, S-01, and a
read-only P-01/P-02, all after the P0 items in Part 12 and the three added in Part 17.

---

## Part 15 — Discovery category inventory (15 categories)

This part covers every discovery category the request names. It does not add screens
for their own sake. Related functions are consolidated.

The detailed description of each existing screen is in Part 4. This part adds the
record the request asks for: status, procedures and data, missing dependency,
permission, available data, unavailable data, states and responsive behaviour.

State codes used below:

- **L** loading skeleton. **E** empty state with one action. **X** error state with
  Retry. **D** denied state that names the required permission. **G** guest sign-in
  state.
- Every staff screen also needs **D**; every member screen also needs **G**.

Responsive shorthand: **phone → tablet → desktop**.

### 15.1 Category map

| # | Category | Screens | Shape | System |
| --- | --- | --- | --- | --- |
| 1 | Overview and system health | P-01, P-02, J-14, S-03 | 1 page + embedded health rows + notice | Shared, Judge |
| 2 | Model registry and model versions | P-05, P-19 | 1 page, 1 tab inside it | Shared |
| 3 | AI provider management | P-02, P-03, P-04, P-25 | 1 page + 1 detail panel; test and history embedded | Shared |
| 4 | Knowledge and retrieval management | P-17 | 1 page + retrieval test panel | Shared |
| 5 | Evaluation management | P-20, P-21 | 1 page + optional playground | Shared |
| 6 | Feedback management | P-18, M-13 | 1 page + embedded control | Shared, Miko |
| 7 | AI security and incident management | P-16 | 1 page (read-first) | Shared |
| 8 | Integration-event management | P-26 | 1 page (new) | Shared |
| 9 | Tool governance and audit | P-27, P-23 | 1 page + 1 audit page (new) | Shared |
| 10 | Usage, quotas and cost | P-10, P-11, P-12, M-12 | 1 page with tabs + 1 member card | Shared, Miko |
| 11 | Practice sandbox and Judge0 monitoring | P-28, J-12, J-13 | 1 page + test-case admin (new) | Judge |
| 12 | Administrative audit history | P-23, J-10 | 1 page + Judge audit tab | Shared, Judge |
| 13 | Miko-specific administration | P-29, M-01…M-14 | 1 admin page + member surfaces | Miko |
| 14 | Judge-specific administration | J-01…J-15 | 7 pages + embedded surfaces | Judge |
| 15 | Shared AI configuration and governance | P-07, P-22, P-24, S-01 | 1 page + RBAC extensions (new page P-29 is Miko-only) | Shared |

Consolidation decisions:

- P-04 connection test is a button and result row inside P-02. It is not a page.
- P-14 error and latency monitoring, P-15 queue monitoring and P-25 provider failure
  history are panels inside P-01 and P-02. None is a page.
- P-22 access control extends the existing RBAC screens. It is not a new page.
- P-24 retention settings is a card inside P-07.
- J-13 runtime configuration is a read-only tab inside P-28.
- J-14 Judge health is a block on P-01, not a page.
- P-21 playground stays optional. `council.review` already exists and is not a reason
  to build a general playground.

### 15.2 Full screen records

#### Miko member surfaces

| ID | Status | Available data | Unavailable data | Permission | States | Responsive |
| --- | --- | --- | --- | --- | --- | --- |
| M-01 workspace | Existing-incomplete | `miko.chat` answer, model, fallback, truncation, `activity[]`, per-call usage; `miko.context`; `miko.tools.list` | history, search, memory, server-streamed answer, persisted usage | member (own) | L E X G | modal → 2-pane → 3-pane |
| M-02 history | Backend-missing | none | every conversation | member (own) | L E X G | sheet → pane → column |
| M-03 search | Backend-missing | none | every message | member (own) | E G | sheet |
| M-04 contextual panel | Missing-required | route context, `miko.location.resolve`, chat | page text, lesson body, contest check | member | L X G | sheet → 360 px → 420 px |
| M-05 memory | Backend-missing | none | every memory item | member (own) | E G | page → 2-col |
| M-06 memory edit | Backend-missing | none | delete and correction audit | member (own) | E D G | page |
| M-07 personalisation | Backend-missing | none persisted | tone, depth, proactive, language | member | E G | card |
| M-08 tool approval | Missing-required | `requiresConfirmation`, `execute({confirmed})` | approval audit | member | X | sheet |
| M-09 activity strip | Missing-required | `activity[]` | nothing (data exists) | member | L X | collapsed line |
| M-10 reminders | Existing-incomplete | `reminders.upcoming`, `cancel`, `list`; `create` API unused | edit procedure, timezone control, create form | member | L E X G | list → list |
| M-11 proactive | Missing-optional | none persisted | every suggestion | member | E G | card |
| M-12 usage card | Backend-missing | allowance from code, per-call usage | **daily totals (no live writer)** | member | L E X G | card |
| M-13 feedback | Missing-required | `aiFeedback.submit` | handled state | member | X | inline |
| M-14 voice | Future | none | all | member | — | — |

#### Judge surfaces

| ID | Status | Available data | Unavailable data | Permission | States | Responsive |
| --- | --- | --- | --- | --- | --- | --- |
| J-01 result panel | Existing-incomplete | verdict, score, summary, per-test rows, `practice.submissions` | evaluation id, route, review status, infrastructure flag | member (own); reviewer read | L X G | card |
| J-02 submission detail | Missing-required | submissions, `judge.listEvaluations({submissionId})`, `getEvaluation` | appeal state, criterion scores (null for code judge) | owner or admin | L E X D G | single col → 2-col |
| J-03 appeal modal | Missing-required | `judge.appeal` | one-appeal rule (server allows duplicates) | owner | X | modal |
| J-04 appeal status | Backend-missing | none | open/decided state | owner | E | inline card |
| J-05 review queue | Missing-required | `judge.listEvaluations` (50, newest) | filters, pagination, review-status filter | admin (role) today | L E X D | cards → cards → table |
| J-06 evaluation detail | Missing-required | `getEvaluation`, `judge.integrity` | submission code, rubric text, prompt version | admin | L X D | 1 col → 2-col → +evidence |
| J-07 review decision | Missing-required | `judge.review` | audit row, appeal link | admin | X D | modal |
| J-08 appeals inbox | Backend-missing | none | every appeal | admin | L E X D | cards → table |
| J-09 flagged queue | Backend-missing | `validationFlags` per row | aggregation and reason labels | admin | L E X D | cards → table |
| J-10 Judge audit | Missing-required | evaluations, review decisions | listing procedure, reviewer names | admin, auditor | L E X D | table |
| J-11 rubrics | Missing-optional | `judge_rubric_versions` | create/edit/immutability check exposed | judge admin (new) | L E X D | table |
| J-12 test cases | Missing-required | `problems.testCases` | any write path | contest manager, admin | L E X D | form |
| J-13 runtimes | Missing-optional | `LANGUAGE_IDS`, `JUDGE0_URL` default | read procedure | operator | L D | table |
| J-14 Judge health | Backend-missing | none | reachability, latency, failure rate, queue | operator | L X D | status block |
| J-15 contest banner | Existing-incomplete | `app/contests.tsx:85` text | server-side enforcement | member | — | banner |

#### Shared AI Platform surfaces

| ID | Status | Available data | Unavailable data | Permission | States | Responsive |
| --- | --- | --- | --- | --- | --- | --- |
| P-01 operations | Missing-required | `getMonitoringSnapshot` (unused), `getGlobalState` | history, latency, failures, budget, queue depth | operator | L E X D | cards → 2-col → 3-col |
| P-02 providers | Missing-required | `checkAllProviders` (configured only), `MODEL_REGISTRY` | real health, latency, limits in force | operator | L E X D | rows → rows → table |
| P-03 credentials | Missing-optional | env presence | any key value, rotation, encrypted store | security admin, owner | L X D | panel |
| P-04 connection test | Backend-missing | none | a live call and its latency | operator | X D | inline |
| P-05 models | Missing-required | `MODEL_REGISTRY`, `modelVersions.list` | one agreed source of truth | AI admin | L E X D | table |
| P-06 routing | Backend-missing | `routeModel` (first match) | persisted routing and fallback order | AI admin | E X D | form |
| P-07 system config | Missing-required | prompt and limit constants in code | enable/disable, prompt versions, limits | AI admin | L E X D | form |
| P-08 Miko prompt history | Backend-missing | `mikoPrompts.ts` text | version history | AI admin | E X D | list |
| P-09 Judge thresholds | Backend-missing | code constants | persisted policy | judge admin | E X D | form |
| P-10 usage | Backend-missing | `ai_daily_usage` schema only | rows, dimensions, trends | operator, billing | L E X D | totals → 2 charts → charts+table |
| P-11 cost | Backend-missing | none | price table, spend, thresholds | billing, owner | L E X D | cards |
| P-12 quotas | Backend-missing | `allowanceConfig`, in-memory governors | persisted settings | AI admin | L E X D | form |
| P-13 request log | Backend-missing | none | any request row | operator | L E X D | table |
| P-14 errors/latency | Backend-missing | tRPC errors in `error_events` | AI latency, provider failures, history | operator | L E X D | panel |
| P-15 queues | Backend-missing | in-memory governor state | history, backlog trend | operator | L E X D | panel |
| P-16 incidents | Existing-inaccessible | `aiSecurity.listIncidents`, `recordIncident` (manual only) | automatic incidents, status, owner | security admin | L E X D | cards → table |
| P-17 knowledge | Existing-inaccessible | `knowledge.add/search/list`, embedding model per row | file upload, chunking, verification workflow, retrieval diagnostics | AI admin | L E X D | cards → table |
| P-18 feedback | Existing-inaccessible | `aiFeedback.list` (100 newest) | handled status, filters, aggregates | AI admin, learning manager | L E X D | cards → table |
| P-19 model versions | Existing-inaccessible | `modelVersions.list/register` | update, deactivate, rollback | operator | L E X D | table |
| P-20 evaluation | Existing-inaccessible | `evaluation.run/list`, `eval_runs` with per-case latency | more suites, comparison, model join | operator | L E X D | form + table |
| P-21 playground | Backend-missing | `council.review` (admin seats) | general prompt playground | AI admin | E X D | 2-col |
| P-22 access control | Permission-missing | RBAC screens, `ai.view_metrics`, `ai.manage_config` | judge keys, enforcement in AI procedures | owner, security admin | L E X D | existing |
| P-23 AI audit | Missing-required | `tool_audit_log`, `role_audit_log` | AI admin writer, reader, actor names | security admin, auditor | L E X D | table |
| P-24 retention | Missing-optional | constants in `server/miko/storage.ts` | policy store, cleanup evidence | security admin | L E X D | card |
| P-25 provider recovery | Backend-missing | in-memory breaker | any history | operator | E X D | panel |
| P-26 integration events | Existing-inaccessible | `integration.listPending` (pending, 50) | detail, retry, processing, done/failed list, failure reason | operator | L E X D | cards → table |
| P-27 tool governance | Missing-required | `TOOL_ALLOWLIST`, `miko.tools.list`, tool permission classes | execution audit rows, per-tool usage, revoke action | security admin, AI admin | L E X D | table |
| P-28 sandbox monitoring | Backend-missing | `judge_evaluations`, `practice_submissions.judgeResult` | `sandbox_executions` rows, queue depth, Judge0 status, latency | operator | L E X D | cards → table |
| P-29 Miko administration | Missing-required | prompt text, identity, permission classes A–E, tool catalogue, storage constants | prompt versions, tool on/off, per-user conversation access (deliberately none) | AI admin, security admin | L E X D | tabs |

#### Shared components

| ID | Status | Available data | Unavailable data | Permission | States | Responsive |
| --- | --- | --- | --- | --- | --- | --- |
| S-01 admin centre groups | Missing-required | RBAC screens | AI and Judge entries | per row permission | L D | list |
| S-02 header Copilot | Existing-complete | route link | Miko label | member | — | icon |
| S-03 availability notice | Missing-optional | `ai.status.configured` | real provider availability | member | X | banner |
| S-04 connected services AI row | Missing-optional | configured/not configured | usage, health | member | E | row |

### 15.3 New screens that need a short record

**P-26 Integration event inbox**
- Owner: Shared AI Platform. User: operator, AI admin.
- Purpose: show queued Freebuff ↔ AI actions and decide which need a person.
- Data: `integration.listPending` returns at most 50 pending rows with payload,
  direction, kind, idempotency key and timestamps. `aiAction` writes `done` at once
  for non-sensitive kinds; sensitive kinds require approval.
- Missing: no processing path, no retry, no failure reason, no detail route, no list of
  done or failed rows. `payload` and `result` are `jsonb` with no schema, so the screen
  must render them as opaque JSON with redaction, never as trusted data.
- States: L, E ("No queued events"), X, D. Empty must not suggest the queue is healthy.
- Responsive: stacked cards on phone, table on desktop. Payload opens in a sheet.

**P-27 Tool governance and execution audit**
- Owner: Shared. User: security admin, AI admin.
- Purpose: show which tools Miko and the bots may call, at which permission class, and
  which calls happened.
- Data available: `TOOL_ALLOWLIST` (code) via a new read procedure; `miko.tools.list`
  for the Miko tool set; per-tool `permissionClass` from the tool registry.
- Data unavailable: execution rows. `tool_audit_log` has no writer, and
  `miko.tools.execute` writes no audit row.
- Rule: do not show a "no tool misuse" summary. Show the catalogue and a notice that
  execution auditing is not active yet, or wait for the writer.
- Permission: read for security admin; any enable/disable action needs
  `ai.manage_config` and an audit row before it exists.
- States: L, E, X, D. Responsive: table → cards on phone.

**P-28 Practice sandbox and Judge0 monitoring**
- Owner: Judge. User: operator, judge admin.
- Data available: `judge_evaluations` rows (route, question type, scores, flags),
  `practice_submissions.judgeResult`, `LANGUAGE_IDS`, `JUDGE0_URL` presence.
- Data unavailable: `sandbox_executions` (no writer), queue depth, provider status,
  per-run duration and memory, failure reasons beyond the inline message.
- Must show: a partial-outage warning, because `judgeCode` can return `failed` when
  cases were unreachable. Per-test `status` is the only reliable outage signal today.
- Permission: admin today; operator after RBAC keys.
- States: L, E, X, D. Responsive: cards → table.

**P-29 Miko administration**
- Owner: Miko. User: AI platform admin, security admin.
- Purpose: one page for the Miko system: prompt version, tool catalogue, permission
  classes, storage and retention constants, and the knowledge sources it can read.
- Data available: prompt text (`mikoPrompts.ts`), identity, tools, permission classes
  A–E, storage constants, `knowledge.list`.
- Data unavailable: prompt version history, tool enable/disable state, per-user
  conversation access. That access is deliberately absent, not pending.
- Permission: `ai.view_metrics` to read; `ai.manage_config` for any future write.
- States: L, E, X, D. Responsive: tabs on phone, side tabs on desktop.

---

## Part 16 — Recorded operational data (verified)

This table answers the request to verify what is recorded. A signal marked "no" has no
screen data today, whatever the UI may suggest.

| Signal | Recorded? | Where | Consequence |
| --- | --- | --- | --- |
| Provider configured | Yes | Env presence, checked per request (`isProviderConfigured`) | Safe to show "configured" |
| Provider available | **No** | `checkProviderHealth` sets `healthy = configured` | Never show "healthy" or "operational" |
| Requests per user per day | **No (live)** | `ai_daily_usage.requests` exists; writer has no caller | Usage totals would be zero |
| Tokens per user per day | **No (live)** | In-memory map in `aiGuard`; `usageTracker` used only by tests | Member allowance is not enforceable from data |
| Cost and spend | **No** | No price field, no budget table | No cost screen |
| Latency per request | **No** | Returned per call, written to console | No latency chart |
| Latency per eval case | Yes | `eval_runs.metrics.results[].latencyMs` | Small real sample exists |
| AI failures | Partial | tRPC errors reach `error_events` via the `onError` hook; coach stream failures log only | Error counts only at tRPC level, no provider detail |
| Judge executions | **No execution record** | `sandbox_executions` has no writer | No sandbox history |
| Judge results per submission | Yes | `practice_submissions.judgeResult`, `judge_evaluations` | Result and queue data is real |
| Evaluation runs | Yes | `eval_runs` (suite, metrics, passed) | History is real, but only 2 cases |
| Security incidents | **Manual only** | Tenant admin `recordIncident`; no automatic writer | Empty list is not evidence of safety |
| Tool executions | **No** | `tool_audit_log` unused | No tool misuse history |
| AI admin actions | **No** | `buildAdminAction` unused; `role_audit_log` covers roles only | No AI change history |
| Integration events | Yes, unprocessed | `integration_events` rows; no consumer | Queue is real, processing is manual |
| Knowledge documents | Yes | `knowledge_documents` with `verified`, `embeddingModel` | Real retrieval data |
| Embedding provenance | Yes | `embeddingModel` = NVIDIA model or `local-hash-v1` | Real, but mixed dimensions can score 0 |
| Secret redaction events | **No count** | Redaction runs, nothing records how often | No leak statistics |

Two smaller findings recorded here because they affect screens:

- Mixed embedding dimensions. `rankByEmbedding` treats a vector longer than 128 as a
  real provider vector. `cosine` returns 0 when lengths differ. A knowledge base with
  both 4096-dimension and 128-dimension rows can rank some documents at zero.
- Duplicate appeals. `judge.appeal` inserts without checking an existing open appeal,
  so "one appeal per evaluation" is a UI rule only until the server enforces it.

---

## Part 17 — Changes to the plan after verification

1. **The page count changes.** Four required platform pages were missing from the
   earlier count: P-26 integration events, P-27 tool governance, P-28 sandbox
   monitoring, P-29 Miko administration. Platform pages go from 12 to 16. Total full
   pages go from 20 to 24 (1 Miko, 7 Judge, 16 Platform).
2. **Add P0-7: persist usage.** Call `usageTracker.recordUsage` or the reservation path
   from `ai.chat`, `miko.chat`, coach and code help. Without it, M-12, P-10, P-11 and
   P-12 have no data and Miko spending is invisible.
3. **Add P0-8: record AI security events.** Write an incident row when `runAssistant`
   blocks input, when `inspectOutput` finds a leak and when a tool call is denied. Without
   it, P-16 shows an empty list and P-27 has no misuse history.
4. **Add P0-9: separate Judge0 outage from failure.** Make `judgeCode` return
   `unavailable` when any case was unreachable, or mark the result as partial. Then
   J-01/J-02 can honour "never show an outage as a wrong answer".
5. **Extend P0-3 to tool executions.** Write `tool_audit_log` on
   `miko.tools.execute`, with the confirmation decision.
6. **Rename P-02 in the UI.** The page shows provider configuration status. It must not
   claim availability until P-04 exists.
7. **Raise M-12 to P1.** A member allowance card is a cost control, not a nicety, and it
   is blocked on P0-7 rather than on a read procedure alone.
8. **Keep the first slice.** M-01 + M-09 + M-08, J-02 + J-05 + J-06 + J-07, S-01 and a
   read-only P-01/P-02 are still the right first slice. It now depends on P0-7 and P0-9
   as well as P0-1 to P0-6.

---

## Appendices

### A. Uncertainty register

- `MIKO_INSTRUCTIONS_SET.txt`, `JUDGE_INSTRUCTIONS_SET.txt`, `AI_FULL_DESIGN.txt`
  and the "ManguCodes App Complete Section Guide" are not in the workspace. Their
  content is not reconstructed. Behaviour statements come from code only.
- The production build was last checked in the previous turn; production does not
  include the uncommitted RBAC and header work. Screen status here describes the
  working tree.
- `tool_audit_log` exists in the schema; no writer was found in this audit, so AI
  admin auditing is marked missing.
- Streaming: `miko.chat` accepts `onDelta` in `mikoChat.ts`, but the tRPC mutation
  returns a complete object, so the current transport is not streamed. The coach
  stream uses `POST /api/coach/assist`.
- `role === "admin"` is used for AI admin checks; whether production `users.role`
  values include mentor/reviewer values was not enumerated in this audit.

### B. Files inspected (primary evidence)

`app/`: `_layout.tsx`, `(tabs)/_layout.tsx`, `(tabs)/index.tsx`, `(tabs)/learn.tsx`,
`(tabs)/practice.tsx`, `(tabs)/community.tsx`, `(tabs)/me.tsx`, `ai-assistant.tsx`,
`problem/[slug].tsx`, `submissions.tsx`, `reminders.tsx`, `settings.tsx`,
`admin-centre.tsx`, `council-review.tsx`, `connected-services.tsx`, `contests.tsx`.

`components/`: `kit.tsx`, `ai-coach.tsx`, `copilot-icon.tsx`, `commons-rail.tsx`.

`server/`: `routers.ts`, `mikoRouter.ts`, `judgeRouter.ts`, `rbac/router.ts`,
`rbac/roles.ts`, `rbac/permissions.ts`, `judge.ts`, `judge/*`, `miko/*`,
`miko/tools/*`, `miko/knowledge/*`, `ai/*`, `_core/index.ts`, `_core/aiGuard.ts`,
`_core/coachStream.ts`, `evaluation.ts`, `reminders.ts`.

`drizzle/schema.ts`, `drizzle/migrations/0027_judge_tables.sql`,
`0029_rbac.sql`, `0030_group_admin_and_rls.sql`.

`docs/`: `AI_ECOSYSTEM_PLAN.md`, `AI_ECOSYSTEM_ROADMAP.md`,
`AI_INFRASTRUCTURE_AUDIT.md`, `ECOSYSTEM_AUDIT.md`, `DESIGN_SYSTEM.md`,
`audit/02_SCREEN_AND_FEATURE_INVENTORY.md`, `security/*` (selected).

`theme.config.js`, `constants/design.ts`, `code-copilot-original-and-modernized.md`.
