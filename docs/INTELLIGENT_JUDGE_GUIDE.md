# Intelligent Judge Guide

Judge evaluates programming submissions. It keeps test results authoritative and
keeps AI reasoning separate from the score. This guide records what exists in the
repository today, including the parts that are still missing.

## How a submission is judged

1. The existing Practice flow sends the code to `practice.submit`.
2. `server/judge.ts` sends it to the external Judge0 CE service
   (`JUDGE0_URL`, default `https://ce.judge0.com`) with a 20-second timeout and
   one retry.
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

- `JUDGE0_URL` sets the execution host.
- Provider credentials stay on the server.
- Judge0 key presence is not measured. The platform shows the host and says that
  no probe ran.
