# Intelligent Judge Guide

Judge evaluates programming submissions. It keeps test results authoritative and
keeps AI reasoning separate from the score. This guide records what exists in the
repository today, including the parts that are still missing.

## How a submission is judged

1. The existing Practice flow sends the code to `practice.submit`.
2. `server/judge.ts` sends it to a Judge0-compatible service with a 20-second
   timeout (`JUDGE0_TIMEOUT_MS` overrides it) and one retry. Provider order:
   - `JUDGE0_URL` (any Judge0 or Judge0-compatible server, optional
     `JUDGE0_API_KEY`; RapidAPI hosts get `x-rapidapi-key`, others get
     `X-Auth-Token`).
   - `ONLINECOMPILER_API_KEY` (OnlineCompiler.io Judge0 API at
     `https://api.onlinecompiler.io/api/judge0`, free plan 50,000 runs/month).
   - No settings: the free OnlineCompiler.io guest API at
     `https://api.onlinecompiler.io/api/guest/run-code/` (no key, 20 runs per
     hour per server address).
   The public Judge0 CE trial server (`https://ce.judge0.com`) returned HTTP
   502 on every submission during the 2026-12-30 check, so it is not the
   default.
3. Test results come back to the submission. A failed test or a compilation
   error is reported as it is. An outage returns verdict `unavailable`, never
   `failed`.
4. The run writes one `judge_evaluations` row and one `sandbox_executions` row.

AI reasoning is not allowed to change a passing or failing test. Miko has no path
to a Judge score or decision.

## What a user can do today

- Submit code through Practice.
- Read the result and the test outcome on the submission.
- Open the submission history at `/submissions`.
- Select **Result and appeal** on a submission to open `/evaluation/<submissionId>`.

The result screen shows the status, the score, the feedback, the evaluation
record and every stored test case. It also holds the appeal form.

## What an administrator can do today

At `/platform/judge`:

- See the evaluation count, the number waiting review and the open appeals.
- See the Judge0 host and timeout.
- Work the appeal queue: start review, resolve or dismiss.

Judge review decisions are stored in `judge_review_decisions` and listed in
`/platform/audit`.

## What is stored for each run

- One `judge_evaluations` row with the model, question type, route, score and
  the test results.
- One `sandbox_executions` row with the language, status (`ok`, `timeout` or
  `error`) and the measured duration. Judge0 reports no memory figure, so the
  memory column stays empty.
- The submission keeps its own status, score, feedback and the public test
  evidence.

An administrator sees the newest runs on `/platform/judge`.

## Known gaps

- Static analysis runs beside execution only where the existing modules support
  it. Complexity estimates are not shown because they are not reliable.
- No secure local sandbox exists. Untrusted code runs only on the external
  provider.
- A judge outage is reported as `unavailable`, but the appeal form does not stop
  a user from appealing a result that never ran. The reviewer sees the reason and
  can dismiss it.

## Appeal rules

- Only the owner of the submission can open an appeal.
- One open or in-review appeal is allowed for each evaluation. A second attempt
  is refused. A new appeal is allowed after the first one is resolved or
  dismissed.
- Only an administrator can decide an appeal, on `/platform/judge`.
- An appeal decision does not change a deterministic test result without a
  recorded review decision in `judge_review_decisions`.

## Configuration

- `JUDGE0_URL` sets a Judge0-compatible execution host.
- `JUDGE0_API_KEY` sends the provider key (`X-Auth-Token`, or `x-rapidapi-key`
  for a RapidAPI host). It is never logged or returned to the client.
- `ONLINECOMPILER_API_KEY` selects the free OnlineCompiler.io Judge0 API when
  `JUDGE0_URL` is not set.
- `ONLINECOMPILER_URL` overrides the OnlineCompiler.io base URL (default
  `https://api.onlinecompiler.io`).
- `JUDGE0_TIMEOUT_MS` sets the per-attempt timeout in milliseconds (default 20000).
- Provider credentials stay on the server.
- The platform shows the provider host and timeout. No timed probe runs from
  that screen.

## Live provider check (2026-12-30)

- `ce.judge0.com`: `/languages`, `/statuses`, `/about` answer 200, but
  `POST /submissions` returns 502 from Cloudflare. The free trial host is not
  usable.
- `api.onlinecompiler.io/api/judge0`: `/languages` answers 200; a submission
  without a key answers 403 `Missing Authorization header`. A free key is made
  after a Google sign-in at `https://api.onlinecompiler.io/compilers/api-keys/`.
- `api.onlinecompiler.io/api/guest/run-code/`: a real Python run answered 200
  with output `Hello, World!` and `exit_code: 0`; the response reported 19 of
  20 runs left for the hour. This is the active no-key default.
