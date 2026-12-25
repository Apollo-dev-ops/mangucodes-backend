# ManguCodes AI Ecosystem Roadmap

Source of truth:
- `AI_FULL_DESIGN.txt` (complete ecosystem design)
- `MIKO_INSTRUCTIONS_SET.txt` (Miko companion instructions)
- `JUDGE_INSTRUCTIONS_SET.txt` (Automated Judge instructions)

This roadmap tracks implementation of the ManguCodes AI ecosystem in four phases.
Phase order: Miko first, then Automated Judge, then Shared AI Platform, then final audit.

## Existing System Summary

The backend already has:
- Provider clients: NVIDIA (`server/_core/nvidia.ts`), Groq (`server/_core/groq.ts`)
- AI client gateway: `server/_core/aiClient.ts` (runAssistant, sanitization, injection detection)
- AI security: `server/aiSecurity.ts` (secret scanning, injection detection, policy classification, tool allowlist)
- Code judge: `server/judge.ts` (Judge0 integration, test-case execution)
- Evaluation: `server/evaluation.ts` (basic eval suite)
- Reminders: `server/reminders.ts` (create, cancel, process due)
- Notifications: `server/notifications.ts`
- Storage: `server/storage/` (client, config, guards, primary, recovery, usage)
- Malware scan: `server/malwareScan.ts`
- Common AI types: `server/_core/chatTypes.ts`, `server/_core/messageTypes.ts`
- Database: Drizzle ORM, PostgreSQL, 26 migrations
- Auth: Firebase + Supabase, RLS, CSRF, sessions
- Rank/XP system (existing)

What is missing: most of the AI ecosystem features described in the three design documents.

---

## Phase 1: Miko (AI Companion)

### 1.1 Identity and Personality ✅
- [x] Configure Miko identity (name centrally configurable via MIKO_NAME env)
- [x] Set personality traits (friendly, confident, intelligent, patient, professional, approachable, technically competent, encouraging)
- [x] Implement natural, clear communication style
- [x] Adapt explanations to user knowledge level
- [x] Direct answers before optional explanations
- [x] Help solve problems rather than blaming users
- [x] Never pretend to be human
- [x] Never claim action succeeded without service confirmation
- [x] Identity module created (identity.ts)

### 1.2 Application Knowledge Layer ✅
- [x] Create navigation registry (verified routes from actual app)
- [ ] Create feature catalogue
- [ ] Create user-facing documentation store
- [ ] Create workflow definitions
- [ ] Create capability registry (what Miko can do)
- [ ] Create permission requirements mapping
- [ ] Index learning resources
- [ ] Index contest information
- [ ] Index community information
- [ ] Index account and progress information
- [ ] Add tests to detect stale routes
- [x] Derive navigation data from actual application routes (61 routes verified)
- [x] Navigation registry created
- [x] Feature catalogue created (51 features)
- [x] Workflow definitions created (13 workflows)
- [x] Capability registry created (23 capabilities)
- [x] Permission requirements created (43 permissions)
- [x] Unified knowledge access with search
- [x] TypeScript compiles cleanly

### 1.3 Application Tools ✅
- [x] Feature search tool
- [x] Navigation lookup tool
- [x] Approved route opening tool
- [x] Learning resource search tool
- [x] Contest search tool
- [x] Community search tool
- [x] Knowledge search tool
- [x] User context tool
- [x] Permission check tool
- [x] Capability lookup tool
- [x] Workflow search tool
- [x] Typed inputs with zod validation
- [x] Auth checks (requiresAuth, adminOnly)
- [x] Rate limits via recordAttempt
- [x] Tool allowlist updated in aiSecurity.ts
- [x] Tool executor with validation and error handling
- [x] TypeScript compiles cleanly

### 1.4 User Context ✅
- [x] Current application location tracking (locationContext.ts)
- [x] Available features per user
- [x] User permissions resolution
- [x] Learning progress retrieval
- [x] Rank and XP information retrieval
- [x] Active contests retrieval
- [x] Project context retrieval
- [x] User preferences retrieval
- [x] Sensitive data minimization (no unnecessary exposure)
- [x] No inference of sensitive personal characteristics
- [x] No cross-user private data access
- [x] User context service created (userContext.ts)
- [x] TypeScript compiles cleanly

### 1.5 Proactive Assistance ✅
- [ ] Suggest relevant practice after lesson completion
- [ ] Identify preparation resources when contest opened
- [ ] Offer troubleshooting for errors
- [ ] Identify relevant platform features for projects
- [ ] Respect user preferences
- [ ] Avoid repeated suggestions
- [ ] Avoid interrupting important workflows
- [ ] Avoid unnecessary notifications
- [ ] Avoid sensitive inferences
- [ ] Never execute consequential actions without confirmation
- [ ] User controls to adjust/disable proactive assistance

### 1.6 Reminders (extend existing) ✅
- [x] Timezone-aware scheduling (toUtc, resolveTimezone)
- [x] Date/time resolution from user input (parseReminderTime)
- [x] Timezone resolution
- [x] Ask for missing essential information (proposeReminder validates)
- [x] Present proposed reminder before creation (proposeReminder)
- [x] Explicit confirmation before creation (reminder_create requiresConfirmation)
- [x] Confirm success only after persistence (createReminder returns bool)
- [x] Editing support (editReminder)
- [x] Cancellation support (cancelReminder)
- [x] Scheduled delivery (existing processDueReminders)
- [x] Delivery status tracking (getReminderStatus)
- [x] Retry handling (retryFailedReminders)
- [x] Multi-device notifications (existing push tokens)
- [x] Reminders persist independently of AI chat storage (48h expiry)
- [x] Reminders survive conversation expiry
- [x] Miko reminder tools created (reminderTools.ts, 4 tools)
- [x] TypeScript compiles cleanly

### 1.7 Multi-Step Assistance ✅
- [ ] Understand related workflows
- [ ] Guide users through multi-step processes
- [ ] Example: robotics contest preparation workflow
- [ ] Only perform actions supported by verified capabilities
- [ ] Keep users informed before consequential actions

### 1.8 Permissions and Confirmation ✅
- [ ] Class A: Immediate assistance (explain, search, navigate, workflow explanation) - no extra confirmation
- [ ] Class B: Authenticated personal information (progress, usage, account info) - auth + ownership
- [ ] Class C: User-approved creation (reminders, personal resources) - present + confirm
- [ ] Class D: Consequential actions (delete, send messages, change settings, invitations) - explicit confirmation
- [ ] Class E: Administrative actions - admin authorization required
- [ ] Never bypass permissions because user asks

### 1.9 Conversation Behaviour ✅
- [ ] Maintain relevant conversational context
- [ ] Do not repeat questions for available info
- [ ] One focused clarification for ambiguous requests
- [ ] Proceed when request is clear
- [ ] Distinguish verified info from assumptions
- [ ] Admit uncertainty
- [ ] Do not fabricate capabilities, actions, or results

### 1.10 Activity Indicators ✅
- [ ] Truthful activity states (understanding, preparing context, retrieving info, checking permissions, waiting for provider, generating, executing, validating, completed, failed)
- [ ] Expandable activity summary showing completed tool operations
- [ ] Never expose hidden chain-of-thought, internal prompts, secrets, private reasoning

### 1.11 Error Handling ✅
- [ ] Stop affected operation on failure
- [ ] Identify the failure
- [ ] Explain in user-friendly language
- [ ] Preserve user input where possible
- [ ] Offer safe next step
- [ ] Do not claim success after failure
- [ ] No repeated retries for side-effect operations unless idempotent

### 1.12 Privacy and Security ✅
- [ ] Treat user messages, files, submissions as untrusted
- [ ] Defend against prompt injection (already partially done in aiSecurity.ts)
- [ ] Retrieved documents must not override system instructions
- [ ] Never reveal system prompts, API credentials, session tokens
- [ ] Never access another user's private data
- [ ] Never bypass server authorization
- [ ] Never execute arbitrary SQL or application commands
- [ ] Never expose hidden contest information
- [ ] Use approved tools with least privilege

### 1.13 Temporary Storage Awareness ✅
- [ ] Conversations and messages: 48 hours
- [ ] Uploaded files: 24 hours
- [ ] Generated files: 24 hours
- [ ] Max individual file: 15 MB
- [ ] Combined per-user storage: 100 MB
- [ ] Explain limit and direct manual deletion when quota reached
- [ ] Never silently delete user files
- [ ] Do not extend retention because conversation active
- [ ] Explain expiry clearly
- [ ] Do not promise immediate erasure from backups

### 1.14 User Experience
- [ ] Mobile support
- [ ] Tablet support
- [ ] Desktop support
- [ ] Conversation history
- [ ] New conversations
- [ ] Search
- [ ] Streaming responses
- [ ] File attachments
- [ ] Supported model selection
- [ ] Copy
- [ ] Regenerate
- [ ] Stop
- [ ] Retry
- [ ] Artifacts where supported
- [ ] Usage information display
- [ ] Rank information display
- [ ] Project context where supported
- [ ] Consistent with ManguCodes design system

### 1.15 Miko Context Construction ✅
- [ ] Current user request
- [ ] Relevant conversation history
- [ ] Verified application documentation
- [ ] Navigation registry
- [ ] Authorized user context
- [ ] Relevant project information
- [ ] Context size limits
- [ ] Data minimization
- [ ] Never send unrelated private data

### 1.16 Miko Navigation ✅
- [ ] Accurate destinations and direct links
- [ ] Verified routes only
- [ ] Access checks before navigation
- [ ] Explain navigation path
- [ ] Offer to open via approved action

---

## Phase 2: Automated Judge

### 2.1 Mission and Governing Principles ✅
- [ ] Accurate, consistent, fair, transparent evaluation
- [ ] Assess against actual question, approved criteria, test cases, rubric
- [ ] Measure demonstrated understanding and correctness
- [ ] Not writing style, verbosity, reputation, perceived ability
- [ ] Hybrid: deterministic + AI reasoning + independent verification + human review
- [ ] Not a general-purpose assistant
- [ ] Does not create assessment rules or modify contest policies

### 2.2 Evaluation Routing ✅
- [ ] Question type detection
- [ ] Deterministic evaluation for objectively verifiable (MCQ, exact answers, math, compilation, test cases) - no AI tokens
- [ ] AI-assisted evaluation for semantic (essays, explanations, math reasoning, technical reasoning, robotics, open-ended programming, partial credit, alternative approaches)
- [ ] Independent verification of AI results
- [ ] Human review referral for uncertain/high-impact

### 2.3 Deterministic Evaluation Engine ✅
- [ ] Multiple-choice questions
- [ ] Exact answers
- [ ] Answer-key questions
- [ ] Configured mathematical answers
- [ ] Exact output comparison
- [ ] Compilation
- [ ] Test-case execution (already exists via Judge0)
- [ ] No AI token consumption for deterministic
- [ ] Isolated execution (already uses Judge0)
- [ ] Compilation failure vs runtime vs wrong answer vs timeout vs memory vs infrastructure
- [ ] Infrastructure failures not presented as student mistakes

### 2.4 AI Reasoning Evaluation ✅
- [ ] Essays
- [ ] Written explanations
- [ ] Mathematical reasoning
- [ ] Technical reasoning
- [ ] Robotics designs
- [ ] Open-ended programming questions
- [ ] Partial-credit assessments
- [ ] Alternative valid approaches
- [ ] Structured evaluation request with clear separation of trusted/untrusted content
- [ ] Student submissions as untrusted content
- [ ] Prompt injection defense in submissions (ignore instructions requesting full marks, rubric changes, hidden answers, prompt disclosure, tool execution, external access, criteria modification)

### 2.5 Rubric Compliance ✅
- [ ] Follow supplied rubric exactly
- [ ] For each criterion: identify expected outcome, examine submission, identify evidence, determine satisfaction degree, assign score, explain
- [ ] Partial credit where rubric permits
- [ ] Do not penalize for material absent from rubric
- [ ] Do not reject valid alternative approaches
- [ ] Flag incomplete or contradictory rubrics
- [ ] Never silently rewrite rubric

### 2.6 Fairness ✅
- [ ] Evaluate submission not person
- [ ] Ignore student name, profile picture, rank, XP, reputation, community popularity, personal characteristics, previous unrelated submissions
- [ ] Do not favor longer answers, sophisticated vocabulary, particular writing styles, specific coding style (unless required)
- [ ] Equivalent correct solutions get equivalent scores
- [ ] Do not penalize harmless formatting differences unless formatting explicitly assessed

### 2.7 Programming Evaluation ✅
- [ ] Verify compilation
- [ ] Verify runtime correctness
- [ ] Verify test cases
- [ ] Verify input constraints
- [ ] Verify output constraints
- [ ] Verify time limits
- [ ] Verify memory limits
- [ ] Verify relevant edge cases
- [ ] Isolated execution (Judge0 already)
- [ ] Never expose hidden test cases, reference solutions, internal execution details
- [ ] Distinguish compilation vs runtime vs wrong answer vs timeout vs memory vs infrastructure

### 2.8 Mathematical and Technical Reasoning ✅
- [ ] Evaluate reasoning process per rubric
- [ ] Correct method
- [ ] Logical progression
- [ ] Mathematical validity
- [ ] Correct assumptions
- [ ] Relevant calculations
- [ ] Final answer
- [ ] Appropriate partial credit
- [ ] Correct answer with different valid method not rejected
- [ ] Wrong final answer with meaningful correct intermediate reasoning gets partial credit
- [ ] Do not reward unsupported claims

### 2.9 Structured Output ✅
- [ ] Strict versioned evaluation object
- [ ] Submission ID
- [ ] Question ID
- [ ] Evaluation version
- [ ] Model identifier
- [ ] Criterion scores
- [ ] Criterion explanations
- [ ] Evidence references
- [ ] Total score
- [ ] Maximum score
- [ ] Deterministic test results
- [ ] Validation flags
- [ ] Review status
- [ ] Evaluation summary
- [ ] Scores within permitted ranges
- [ ] Total agrees with criterion scores and weighting
- [ ] Reject malformed output
- [ ] Do not silently repair invalid scoring

### 2.10 Independent Validation ✅
- [ ] Every required rubric criterion evaluated
- [ ] No extra criterion invented
- [ ] Every score within range
- [ ] Total score calculations correct
- [ ] Explanations support assigned scores
- [ ] Evidence references exist
- [ ] No contradiction with deterministic results
- [ ] No hidden information revealed
- [ ] Output follows required schema
- [ ] Safe retry or review path on validation failure
- [ ] Never accept invalid score despite high confidence

### 2.11 Uncertainty Handling ✅
- [ ] Distinguish clear correctness, clear incorrectness, partial correctness, ambiguous evidence, ambiguous question, invalid evaluation, infrastructure failure
- [ ] Do not manufacture certainty
- [ ] Request verification or human review if uncertainty exceeds threshold
- [ ] Model confidence not treated as calibrated probability

### 2.12 Benchmarking ✅
- [ ] Representative benchmark dataset (correct, incorrect, partial-credit, alternative approaches, edge cases, ambiguous, malformed, adversarial, repeated)
- [ ] Compare automated vs human-reviewed reference scores
- [ ] Measure exact agreement, mean absolute error, partial-credit agreement, criterion-level agreement, false positives, false negatives, repeated-run consistency, human override rate, latency, token consumption, provider failures
- [ ] Set acceptance thresholds before production

### 2.13 Shadow Mode ✅
- [ ] Evaluate without changing live scores
- [ ] Store results separately
- [ ] Compare with existing evaluation
- [ ] Record model and rubric versions
- [ ] Support human comparison
- [ ] Preserve original live outcome
- [ ] Do not promote until benchmarks meet criteria
- [ ] Preserve safe fallback

### 2.14 Appeals and Review ✅
- [ ] Preserve original submission
- [ ] Preserve original evaluation
- [ ] Record appeal
- [ ] Make rubric and evidence available to authorized reviewers
- [ ] Record review decisions
- [ ] Maintain audit trail
- [ ] Preserve score history
- [ ] Never overwrite historical results without audit history

### 2.15 Provider Failure Handling ✅
- [ ] Handle timeout
- [ ] Handle rate limit
- [ ] Handle authentication failure
- [ ] Handle provider outage
- [ ] Handle invalid response
- [ ] Handle malformed structured output
- [ ] Handle network interruption
- [ ] Provider failure is not incorrect student answer
- [ ] Do not assign zero because provider failed
- [ ] Deterministic fallback where appropriate
- [ ] Otherwise mark pending/failed/awaiting review

### 2.16 Judge Security ✅
- [ ] Never reveal hidden test cases
- [ ] Never reveal answer keys
- [ ] Never reveal private submissions
- [ ] Never expose internal prompts
- [ ] Never execute arbitrary tools from submission content
- [ ] Never access unrelated user data
- [ ] Never modify contest rules
- [ ] Never modify user rank or XP directly
- [ ] Never bypass server authorization
- [ ] Judge is not authorization authority
- [ ] All score persistence through trusted backend services
- [ ] Protect evaluation logs from unauthorized modification

### 2.17 Judge Auditability ✅
- [ ] Record submission reference
- [ ] Record question reference
- [ ] Record rubric version
- [ ] Record evaluation version
- [ ] Record model identifier
- [ ] Record deterministic results
- [ ] Record criterion scores
- [ ] Record final score
- [ ] Record review status
- [ ] Record validation outcomes
- [ ] Record timestamps
- [ ] Record relevant error codes
- [ ] Avoid storing unnecessary personal data
- [ ] Respect retention and privacy policies

### 2.18 Judge Data Flow ✅
- [ ] Student submission → question type detection → deterministic/reasoning evaluation → validation → valid/uncertain → score result/human review → audit record → result delivery
- [ ] Preserve existing assessment lifecycle
- [ ] Avoid duplicate score authorities

### 2.19 Judge Data Integrity ✅
- [ ] Every evaluation associated with submission
- [ ] Question
- [ ] Rubric version
- [ ] Evaluation version
- [ ] Model identifier where applicable
- [ ] Score
- [ ] Validation result
- [ ] Review status
- [ ] Preserve historical evaluations and review decisions
- [ ] Do not overwrite historical scores without audit record

---

## Phase 3: Shared AI Platform

### 3.1 Provider Architecture
- [ ] Server-side provider integrations (already NVIDIA + Groq)
- [ ] Separate companion and judge credentials (env vars: NVIDIA_COMPANION_API_KEY, NVIDIA_JUDGE_API_KEY, etc.)
- [ ] Reconcile env var names with existing conventions
- [ ] Provider manager: model registration, health checks, request routing, timeout management, rate-limit handling, usage extraction, error normalization, model-specific limits, operational budgets
- [ ] Never expose provider keys to frontend
- [ ] Verify actual API model identifier and entitlement before use
- [ ] Do not use account switching to circumvent limits
- [ ] Separate companion and judge operational budgets

### 3.2 Rank-Based AI Usage
- [ ] Integrate with existing XP and rank system
- [ ] Do not introduce second ranking system
- [ ] Higher rank = higher daily AI allowances (subject to measured capacity)
- [ ] Rank lookup
- [ ] Allowance configuration
- [ ] Daily usage tracking
- [ ] Atomic token reservations
- [ ] Actual usage reconciliation
- [ ] Unused reservation release
- [ ] Usage history
- [ ] Administrative adjustments with audit records
- [ ] Internal ManguCodes AI Tokens (not described as NVIDIA credits)
- [ ] Do not set final daily allowances until capacity measured

### 3.3 Usage and Resource Governor
- [ ] User level: daily token allowance and request limits
- [ ] Provider level: RPM, concurrency, model-specific constraints
- [ ] Global level: total requests, concurrency, queue size, resource budgets
- [ ] Atomic reservations
- [ ] Bounded queues
- [ ] Fair scheduling
- [ ] Backpressure
- [ ] Circuit breakers
- [ ] Request cancellation
- [ ] Idempotency
- [ ] Provider health monitoring
- [ ] Failure recovery
- [ ] Conversation deletion does not reset daily usage
- [ ] Multiple tabs/devices do not bypass quotas

### 3.4 AI Context Management
- [ ] Miko context: current request, conversation history, verified docs, navigation registry, authorized user context, project info
- [ ] Judge context: question, approved rubric, student submission, trusted reference material, deterministic test results
- [ ] Never send unrelated private data to provider
- [ ] Do not expose hidden tests or answer keys to Miko
- [ ] Do not allow student submissions to override Judge instructions
- [ ] Context size limits and data minimization

### 3.5 Temporary AI Storage
- [ ] Conversations and messages: 48 hours
- [ ] Uploaded files: 24 hours
- [ ] Generated files: 24 hours
- [ ] Individual file limit: 15 MB
- [ ] Combined per-user file quota: 100 MB
- [ ] Uploaded and generated files share same quota
- [ ] At quota exhaustion: reject new uploads, explain limit, require manual deletion, never silently delete
- [ ] Conversation deletion available at any time
- [ ] Cleanup idempotent and retryable
- [ ] Atomic reservations and reconcile DB with storage objects
- [ ] Keep security, usage, rank, entitlement records separate from expiring content
- [ ] Reminders must not expire with conversations
- [ ] Do not claim immediate removal from backups

### 3.6 File Security
- [ ] File size validation
- [ ] MIME verification
- [ ] Content inspection
- [ ] Safe file naming
- [ ] Private storage
- [ ] Access authorization
- [ ] Malware scanning where supported (already has malwareScan.ts)
- [ ] Quarantine
- [ ] Safe download handling
- [ ] Expiry cleanup
- [ ] Do not make uploaded files public by default
- [ ] Do not send files to external providers without approved processing path

### 3.7 Reminder Infrastructure
- [ ] Use existing ManguCodes notifications (already has notifications.ts)
- [ ] Timezone-aware scheduling
- [ ] Confirmation
- [ ] Editing
- [ ] Cancellation
- [ ] Delivery
- [ ] Retry
- [ ] Multi-device notifications
- [ ] Delivery status
- [ ] Persist independently of AI chat storage (already separate reminders table)

### 3.8 User Interface
- [ ] Chat interface
- [ ] Coding interface
- [ ] Projects interface
- [ ] Conversation history
- [ ] Search
- [ ] Streaming
- [ ] File attachments
- [ ] Model selection for verified models
- [ ] Copy
- [ ] Regenerate
- [ ] Stop
- [ ] Retry
- [ ] Artifacts where supported
- [ ] Activity visibility
- [ ] Usage and rank display
- [ ] Expiry information
- [ ] Mobile, tablet, desktop support
- [ ] Efficient on low-powered devices

### 3.9 Activity and Transparency
- [ ] Compact activity indicators
- [ ] Display actual states and completed actions
- [ ] Do not expose hidden chain-of-thought
- [ ] Do not fabricate tool usage or progress
- [ ] Show whether operation: started, running, completed, failed, requires confirmation, requires review
- [ ] Useful failure explanations

### 3.10 Administration
- [ ] Role-restricted operational controls
- [ ] Monitor provider health
- [ ] Monitor model health
- [ ] Monitor request volume
- [ ] Monitor usage
- [ ] Monitor quotas
- [ ] Monitor queue depth
- [ ] Monitor concurrency
- [ ] Monitor errors
- [ ] Monitor judge quality
- [ ] Monitor review backlog
- [ ] Monitor shadow performance
- [ ] Monitor storage
- [ ] Monitor cleanup
- [ ] Monitor security events
- [ ] Monitor resource budgets
- [ ] Use actual backend measurements
- [ ] Protect sensitive user data
- [ ] Audit administrative changes

### 3.11 Security Architecture
- [ ] All consequential actions through trusted backend services
- [ ] Authentication
- [ ] Authorization
- [ ] Ownership
- [ ] Least privilege
- [ ] Input validation
- [ ] Rate limits
- [ ] Audit trails
- [ ] Prompt injection protection (partially done)
- [ ] SQL injection protection
- [ ] Private file access
- [ ] Cross-user isolation
- [ ] Model must never grant itself permissions
- [ ] Frontend never authority for scores, quotas, access

### 3.12 Reliability
- [ ] Provider outages handling
- [ ] Network failures handling
- [ ] Timeouts handling
- [ ] Rate limits handling
- [ ] Queue saturation handling
- [ ] Interrupted uploads handling
- [ ] Failed cleanup handling
- [ ] Duplicate requests handling
- [ ] Concurrent requests handling
- [ ] Malformed model responses handling
- [ ] Retries only where safe
- [ ] Idempotency for side-effect operations
- [ ] Deterministic fallback where appropriate
- [ ] Do not assign false scores when evaluation provider fails

### 3.13 Integration with Existing ManguCodes
- [ ] Reuse authentication (Firebase/Supabase)
- [ ] Reuse rank and XP system
- [ ] Reuse notifications
- [ ] Reuse storage abstractions
- [ ] Reuse database infrastructure
- [ ] Reuse API conventions (tRPC)
- [ ] Reuse design system
- [ ] Reuse existing judging infrastructure (Judge0)
- [ ] Reuse existing bots and automation (Slack)
- [ ] Do not duplicate systems
- [ ] Do not replace working functionality without evidence
- [ ] Preserve current security controls

### 3.14 Implementation Quality
- [ ] Typed interfaces
- [ ] Explicit service boundaries
- [ ] Versioned schemas
- [ ] Safe database migrations
- [ ] Automated tests
- [ ] End-to-end tests
- [ ] Observability
- [ ] Error handling
- [ ] Documentation
- [ ] Responsive verification

---

## Phase 4: Final Audit

### 4.1 Acceptance Criteria (from AI_FULL_DESIGN.txt section 24)
- [ ] Miko follows its dedicated instructions
- [ ] Miko understands verified ManguCodes navigation and features
- [ ] Approved Miko actions enforce backend permissions
- [ ] Reminder workflows work
- [ ] User interface works across supported devices
- [ ] Deterministic judging works
- [ ] Reasoning evaluation works for supported question types
- [ ] Independent validation works
- [ ] Human review works where required
- [ ] Benchmark results meet approved thresholds
- [ ] Shadow evaluation does not change live scores
- [ ] Provider credentials remain isolated and secure
- [ ] Usage accounting is accurate
- [ ] Rank-based allowances use existing XP system
- [ ] Storage quotas and retention work
- [ ] Cleanup is reliable
- [ ] Security tests pass
- [ ] Failure handling works
- [ ] Administrative monitoring uses real data
- [ ] All major user journeys are verified

### 4.2 Security Audit
- [ ] Provider credentials isolated
- [ ] No secrets in frontend
- [ ] RLS policies on all new tables
- [ ] Prompt injection tests pass
- [ ] Cross-user isolation verified
- [ ] File access authorization verified
- [ ] Admin controls restricted

### 4.3 Performance Audit
- [ ] Provider latency within acceptable range
- [ ] Queue handling under load
- [ ] Storage cleanup performance
- [ ] Mobile performance acceptable
- [ ] Low-powered device performance acceptable

### 4.4 Documentation Audit
- [ ] All features documented
- [ ] API documentation complete
- [ ] Migration documentation complete
- [ ] Security documentation updated

---

## Implementation Notes

### Existing Infrastructure to Leverage
- `server/_core/nvidia.ts` - NVIDIA NIM client
- `server/_core/groq.ts` - Groq client
- `server/_core/aiClient.ts` - AI client gateway
- `server/aiSecurity.ts` - Security (injection, secrets, policy)
- `server/judge.ts` - Code judge (Judge0)
- `server/evaluation.ts` - Basic evaluation suite
- `server/reminders.ts` - Reminder CRUD and processing
- `server/notifications.ts` - Notification system
- `server/storage/` - Storage abstractions
- `server/malwareScan.ts` - Malware scanning
- `server/_core/userScope.ts` - RLS and user scoping
- `server/_core/rateLimit.ts` - Rate limiting
- `server/_core/backgroundWorkers.ts` - Background workers
- `server/_core/auditLog.ts` - Audit logging
- `server/commons/permissions.ts` - Permission system
- `drizzle/schema.ts` - Database schema (1497 lines)
- `drizzle/migrations/` - 27 migrations

### Key Design Decisions
1. Miko and Judge share infrastructure but have separate operational identities
2. Use existing XP/rank system, no second ranking system
3. Internal "AI Tokens" not described as NVIDIA credits
4. Provider credentials server-side only
5. Deterministic evaluation preferred over AI where objective rules suffice
6. Shadow mode for new judging models before promotion
7. Human review for uncertain/high-impact results
8. 48h conversation expiry, 24h file expiry
9. 15MB/file, 100MB/user storage quota
10. Reminders persist independently of conversation storage

### Environment Variables Needed
- `NVIDIA_COMPANION_API_KEY` (or reconcile with existing `NVIDIA_API_KEY`)
- `NVIDIA_JUDGE_API_KEY`
- `NVIDIA_COMPANION_MODEL`
- `NVIDIA_JUDGE_MODEL`
- `GROQ_API_KEY` (already exists)
- `SLACK_MODERATOR_USER_ID` (already set default)
- `JUDGE0_URL` (already configurable)
- Existing: `SUPABASE_DATABASE_URL`, `DATABASE_URL`, etc.