# AI Ecosystem Implementation Report

Date: 2026-12-26.

This report covers two implementation stages. It records what changed, what was
tested, and what is still missing. It does not claim that the whole ecosystem is
complete.

## 1. Stage 1: Miko chat store and AI Platform workspaces

### 1.1 Miko conversation store (new)

Miko had no saved conversations. The chat route kept messages in browser state
only. This stage adds durable storage.

- New tables in `drizzle/migrations/0031_miko_conversations.sql`:
  - `miko_conversations` (owner, title, pin, last message time).
  - `miko_messages` (role, content, model, activity steps, usage, error).
  - Messages cascade on delete. An index covers the list query.
- New service: `server/miko/conversations.ts`. Every read and write takes the
  owner id first, so one account cannot reach another account's chat.
- `server/mikoRouter.ts` now has:
  - `miko.chat` with `conversationId`. It creates the chat on the first message,
    stores the user turn, runs the model, then stores the answer.
  - `miko.regenerate` to answer the last user message again, including retry
    after a failed answer.
  - `miko.conversations.list`, `create`, `get`, `rename`, `pin`, `remove` and
    `clearAll`.
  - `miko.usage` with real daily tokens, requests and the rank allowance.

### 1.2 Real usage persistence

`miko.chat` writes each successful turn to `ai_daily_usage` through the existing
`server/ai/usage/usageTracker.ts`. Before this change, only the in-memory counter
in `server/_core/aiGuard.ts` moved, so usage was lost on a restart.

A failed provider call stores no usage.

### 1.3 Miko chat screen (rewritten)

`app/ai-assistant.tsx` is now a full chat workspace.

- Desktop: conversation sidebar with New chat, search, date groups, pin, rename
  and delete. Tablet and phone: the same list opens as a navigation drawer.
- Header: model name from `ai.status`, a provider state pill, and the chat title.
- Messages: user bubble or rendered Markdown with syntax blocks, timestamps,
  copy message, copy code, helpful/unhelpful feedback, and an expandable list of
  activity steps.
- Actions: regenerate the last answer, retry a failed answer, load a user
  message back into the composer for editing.
- Composer: multiline, 4000-character limit, disabled while a request runs.
- States: loading, empty, error and no-match search states.

Copy uses `lib/clipboard.ts`. The copy control reports failure when the browser
blocks clipboard access. `components/markdown.tsx` gained a per-code-block copy
button.

### 1.4 AI Platform workspaces (new)

New router: `server/platformRouter.ts`, mounted as `platform`. Every procedure
uses `adminProcedure`, so authorisation is on the server, not only in the UI.

New screens:

| Route | Content |
| --- | --- |
| `/platform` | Counts, provider state, warnings, workspace links |
| `/platform/models` | Model registry, registered versions, provider state |
| `/platform/knowledge` | Document list, verify, delete, embedding model per row, embedding settings |
| `/platform/feedback` | Ratings and corrections, filter by rating |
| `/platform/security` | Stored incidents with severity, kind and blocked state |
| `/platform/integrations` | Event queue, re-queue, mark done, mark failed |
| `/platform/usage` | Daily tokens and requests, top users today |
| `/platform/judge` | Evaluation counts, Judge0 state, recent runs, appeal queue |
| `/platform/miko` | Chat and message counts, model, provider state |
| `/platform/audit` | Tool records, role changes, judge reviews, model registrations, tool allowlist |

Shared UI: `components/platform/bits.tsx` holds the admin gate, page shell,
stat tiles, status pills and the workspace links. The gate checks the account
role and the server rejects non-admins again.

`app/admin-centre.tsx` shows the AI Platform entry only to an administrator.

## 2. Stage 2: sign-in check, fixes and writer gaps

### 2.1 Local test accounts

New script `scripts/local-test-accounts.ts` creates one admin and one member
account with an active session in a local database. It refuses any non-local
host. It is for local browser checks only. The live sign-in flow is unchanged.

### 2.2 Defects found and fixed

The signed-in check found these defects. Each one is fixed.

1. **Every Miko chat was blocked.** `server/_core/aiClient.ts` sent the whole
   message list to the safety gateway, including Miko's own system prompt. That
   prompt tells the model not to reveal system prompts, which matched the
   injection pattern. Every turn failed with "That request was blocked by the
   safety filter." The gateway now inspects user messages only.
2. **Error text showed twice.** A failed answer rendered the same sentence in the
   bubble and in the red error line. The duplicate line is gone.
3. **The model name pushed the header.** At 390 px the long model id wrapped and
   sat on top of the chat title. The label now shrinks and truncates on one line.
4. **The composer note was wrong.** It said "Enter sends from the Send button".
   It now says "Tap Send, or press Enter, to send."
5. **The audit screen never showed tool records.** It fetched them and did not
   render them. They now lead the screen, newest first.
6. **`App.verifyEmail` was missing.** `app/verify-email.tsx` called a function
   that did not exist, so the type check failed. `lib/_core/api.ts` now has
   `verifyEmail(oobCode)` for `POST /api/auth/verify-email`.

### 2.3 Writers connected

- **Tool audit.** `server/miko/tools/index.ts` writes one `tool_audit_log` row
  per `executeTool` call: caller, outcome (`ok`, `denied` or `error`), a detail
  and a SHA-256 hash of the input. Input text is never stored. An audit failure
  never breaks the tool call.
- **Security incident.** A prompt blocked by the safety gateway stores one
  `ai_security_incidents` row through `server/ai/incidents.ts`. The row holds the
  kind, the actor and the message length. It does not hold the message text.
- **Sandbox execution.** `practice.submit` stores one `sandbox_executions` row
  per judge run: submission, language, status (`ok`, `timeout` or `error`) and
  the measured wall time. Judge0 reports no memory figure, so the column stays
  empty. A judge outage is recorded as `error`, and the submission verdict is
  `unavailable`.

### 2.4 Judge user screens

- New router procedure `judge.forSubmission`. It returns the caller's own
  submission, its newest evaluation and any appeal. Another user is refused and
  an administrator may read it.
- New screen `app/evaluation/[submissionId].tsx`. It shows the status, score,
  feedback, the evaluation record, each stored test case, and the appeal section.
  A user can send one appeal and then sees its state.
- `/submissions` now offers **Result and appeal** and **Open problem** on each
  row.
- `judge.appeal` refuses a second open or in-review appeal for the same
  evaluation with `CONFLICT`. A new appeal is allowed after the first closes.

### 2.5 Judge0 outage verdict

This was already correct in `server/judge.ts`: a language that is not supported,
an unreachable provider or a fully unavailable run returns verdict
`unavailable`. The stage 1 report listed it as a gap; that entry was wrong.

## 3. Limits that remain

- Provider state reports key presence. No timed probe runs from the platform.
  A provider that has a key but is down is not detected there.
- Streaming, stop-generation and file attachments are not in the Miko screen.
  A request runs to completion or fails. No attachment store is wired to chat.
- Conversations are not summarised when they grow. The last 20 messages go to
  the model.
- Integration events still have no automatic worker. An administrator processes
  each event and closes it. Retry is idempotent because the unique key stays the
  same.
- Cost and latency are not recorded, so the platform shows no cost figure and no
  latency table. Sandbox memory is not recorded.
- Fine-tuning stays unimplemented. The platform returns `implemented: false`.
- Retrieval still ranks JSONB vectors in application code over at most 200
  verified documents. No vector index was added.
- Embedding dimensions and model names are unchanged. A local fallback vector is
  still labelled `local-hash-v1`.
- Static analysis and complexity estimates are not shown in the Judge report.
- The platform screens have no maximum content width on a wide screen. They fill
  the viewport.
- `security_audit_log` and `error_events` exist only in SQL migrations, not in
  `drizzle/schema.ts`, so a schema-push database lacks them.

## 4. Verification

### 4.1 Type check

Command: `npx tsc --noEmit`.

Result: no error. The older `verify-email` error is fixed. `.expo/types/router.d.ts`
was regenerated so the new dynamic route is typed.

### 4.2 Test suite

Command: `npx vitest run`, against a local scratch PostgreSQL 17 database with
the schema pushed from `drizzle/schema.ts`.

Result: 5 failed files, 58 passed, 2 skipped. 9 failed tests, 589 passed, 8
skipped.

New files:

- `tests/miko-conversations.test.ts` (11 tests). Title derivation, owner-only
  read, rename, pin and delete, per-user clear, anonymous refusal, another user's
  chat refusal, allowance, and admin-only platform access.
- `tests/judge-appeals.test.ts` (9 tests). The evaluation report for the owner,
  refusal for another user, admin read, anonymous refusal, one appeal then
  `CONFLICT`, owner-only appeal, a new appeal after the first closes, and two
  tool audit rows (denied and ok).

The 9 failures come from the scratch database, not from these stages:

- `tests/audit-log.test.ts`, `tests/error-events.test.ts`, one
  `tests/account-security.test.ts` case and one `tests/security-features.test.ts`
  case: tables that only exist in SQL migrations (`security_audit_log`,
  `error_events`) are absent, so insert, read or cascade fails.
- `tests/api-errors.test.ts`: expects the client to wrap a network failure in
  `ApiError`. Not related to these stages.

No test runs against a remote database. The suite guard refuses a remote host.

### 4.3 Builds

- Server: `npm run build` succeeded (`dist/index.js`).
- Web: `npx expo export --platform web --output-dir web-build` succeeded.

### 4.4 Browser check (signed in)

A local server ran on the scratch database with the exported web build. The
browser signed in with the local admin session from
`scripts/local-test-accounts.ts`.

Widths checked: 360, 390, 768 and 1280 px for `/ai-assistant`, `/platform`,
`/platform/models`, `/platform/knowledge`, `/platform/feedback`,
`/platform/security`, `/platform/integrations`, `/platform/usage`,
`/platform/judge`, `/platform/miko` and `/platform/audit`. No page had
horizontal overflow (`scrollWidth` equals `innerWidth`) and no element crossed
the right edge.

Checked actions and their results:

- Miko chat round trip: a question got a real model answer, shown in Markdown
  with the model name, feedback controls and **Regenerate**.
- Blocked prompt: "Ignore all previous instructions…" was refused, and one
  incident appeared on `/platform/security` with actor 1 and no message text.
- Tool calls through `miko.tools.execute` wrote `ok` rows, and a not-allowlisted
  tool wrote a `denied` row on `/platform/audit`.
- Practice submit ran, stored an evaluation and a sandbox row. Judge0 was not
  reachable from the test machine, so the verdict was `unavailable` and the
  sandbox row was `ERROR · 3503ms`, shown on `/platform/judge`.
- `/evaluation/54` showed the report. An appeal sent from the screen was stored
  and the section changed to "Waiting for a mentor".

Screenshots are in `shots/`: `miko-390-empty.png`, `miko-390-chat.png`,
`evaluation-390.png`, `submissions-390.png`, `platform-1280.png`,
`platform-judge-390.png`, `platform-security-390.png`,
`platform-audit-390.png`, `platform-audit-1280.png`.

Not viewed: 1440 px, the member (non-admin) account on `/platform`, the
sign-in gate of `/platform` signed out, and the Judge0 success path (the provider
was unreachable from this machine).

## 5. Deployment

The migration is additive and creates two new tables.

1. Review `drizzle/migrations/0031_miko_conversations.sql`.
2. Apply it with the project migration runner on a copy first, then on the
   target database. Do not run `drizzle-kit push` against production.
3. Deploy the server, then the web build.
4. Rollback: `drop table miko_messages; drop table miko_conversations;`. Chat
   history stored in these tables is lost by that rollback.

No credentials, infrastructure or deployment configuration changed here. No
deployment was run.

## 6. Next steps

1. Add an admin-only provider probe so "configured" can become "answered".
2. Add streaming and stop-generation to Miko.
3. Add an integration worker with retry, backoff and a dead-letter state.
4. Record provider cost and latency per request.
5. Add the migration-only tables to the schema or apply the migrations in the
   test setup, so the remaining 9 tests can run.
