# AI Platform User Guide

The AI Platform is the administration workspace for Miko, Judge and the shared
AI services. It is open to platform administrators only. The server checks the
role on every request.

Open it at `/platform`, or from **Admin centre**.

## Overview

Shows counts from the database: knowledge documents, Miko chats, incidents,
pending integration events, evaluation runs in the last 7 days, and open Judge
appeals. It also lists provider state and three standing warnings.

## Models and providers

- **Model registry**: the models the server may call, with provider, role,
  output limit, context window, rate limit and timeout.
- **Registered versions**: rows stored in `model_versions`. A row can be marked
  active, but routing still reads the registry.
- **Providers**: NVIDIA NIM and Groq. The label says CONFIGURED when the key is
  present. It does not prove that the provider answers.

No key is ever shown. No procedure returns a credential.

## Knowledge

- Filter documents by title or source.
- **Verify** or **Unverify** a document. Only verified documents are searched.
- **Delete** removes a document after a confirmation.
- Each row shows the producing embedding model and the vector size.
- A local fallback vector is labelled `local-hash-v1`, never as an NVIDIA model.
- The panel states that vectors are JSONB and ranked in application code over at
  most 200 verified rows.

## Feedback

Ratings and corrections that users sent. Filter by Helpful or Not helpful. A row
links to a message or submission by id. Private conversation text is not shown.

## AI security

Stored incidents with kind, severity and blocked state. A prompt blocked by the
Miko safety gateway writes one row here. The row holds the reason, the actor and
the message length, not the message text. Incidents an administrator adds by
hand also appear. An empty list still does not prove that no attempt happened.

## Integrations

The Freebuff and AI event queue.

- **Re-queue** puts a failed event back to pending.
- **Mark done** or **Mark failed** closes an event after a person handled it.
- The idempotency key is shown. The payload is hidden because it can hold member
  content.

No automatic worker consumes these events in this version.

## Usage and limits

- Daily token and request totals for the last 14 days.
- Top users for today.
- Cost and latency are not instrumented, and the page says so.

## Judge

- Evaluation count, waiting review and open appeals.
- Judge0 host and timeout. No timed probe runs here.
- **Recent runs**: the newest 10 sandbox rows with status and measured
  duration.
- Appeal queue: start review, resolve or dismiss.

## Miko

- Chat and message counts, users with chats, unhelpful feedback in 7 days.
- Companion model and provider state.
- Private conversations are not readable from this workspace.

## Audit and tools

- **Tool records**: one row per tool call, with the caller, the result (`OK`,
  `DENIED` or `ERROR`), a detail and the time. The input is stored as a hash, not
  as text. These rows lead the screen.
- Role changes, Judge review decisions and model registrations, newest first.
- **Tool allowlist**: every registered tool, its permission class, its allowlist
  state, and whether it needs confirmation or admin rights.

## Limits in this version

- Provider state is key presence, not a connectivity test.
- Cost, latency and memory are not recorded. Only measured sandbox duration is
  shown.
- Fine-tuning is not implemented.
- No page sets a maximum content width, so each page fills a wide screen.
