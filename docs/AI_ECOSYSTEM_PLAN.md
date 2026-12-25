# ManguCodes AI Ecosystem Implementation Plan

## Overview

This plan breaks down the AI ecosystem implementation into concrete, ordered steps.
Each step has dependencies listed. Steps within the same phase can be parallelized
where no dependency exists.

## Phase 1: Miko (AI Companion)

### Step 1.1: Application Knowledge Layer (Foundation)
**Depends on:** nothing (foundation for Miko)
**Files to create/modify:**
- `server/miko/knowledge/navigationRegistry.ts` - Verified routes from app
- `server/miko/knowledge/featureCatalogue.ts` - Feature definitions
- `server/miko/knowledge/workflowDefinitions.ts` - Workflow definitions
- `server/miko/knowledge/capabilityRegistry.ts` - What Miko can do
- `server/miko/knowledge/permissionRequirements.ts` - Permission mappings
- `server/miko/knowledge/index.ts` - Unified knowledge access
**Tasks:**
1. Extract all routes from `work/backend/app/` directory structure
2. Create navigation registry with route, label, description, access level
3. Create feature catalogue from existing features
4. Create workflow definitions for common tasks
5. Create capability registry (tools Miko can use)
6. Create permission requirements mapping
7. Add tests for stale route detection

### Step 1.2: Miko Application Tools
**Depends on:** Step 1.1 (knowledge layer)
**Files to create/modify:**
- `server/miko/tools/featureSearch.ts`
- `server/miko/tools/navigationLookup.ts`
- `server/miko/tools/routeOpener.ts`
- `server/miko/tools/resourceSearch.ts`
- `server/miko/tools/contestSearch.ts`
- `server/miko/tools/communitySearch.ts`
- `server/miko/tools/docRetrieval.ts`
- `server/miko/tools/reminderTools.ts` (wrap existing reminders.ts)
- `server/miko/tools/workflowExecutor.ts`
- `server/miko/tools/index.ts` - Tool registry
**Tasks:**
1. Create tool interface with typed inputs, validation, auth, authorization
2. Implement each tool with server-side authorization
3. Add rate limits per tool
4. Add audit logging
5. Add failure responses
6. Register tools in capability registry

### Step 1.3: User Context Service
**Depends on:** existing auth, rank/XP system
**Files to create/modify:**
- `server/miko/context/userContext.ts`
- `server/miko/context/locationContext.ts`
**Tasks:**
1. Retrieve current application location
2. Retrieve available features per user
3. Resolve user permissions
4. Retrieve learning progress
5. Retrieve rank and XP info
6. Retrieve active contests
7. Retrieve project context
8. Retrieve user preferences
9. Implement data minimization

### Step 1.4: Miko Chat Service
**Depends on:** Step 1.1, 1.2, 1.3
**Files to create/modify:**
- `server/miko/mikoChat.ts` - Main Miko chat handler
- `server/miko/mikoContext.ts` - Context construction
- `server/miko/mikoPrompts.ts` - System prompts (from MIKO_INSTRUCTIONS_SET)
**Tasks:**
1. Create Miko system prompt from MIKO_INSTRUCTIONS_SET.txt
2. Implement context construction (user request, history, verified docs, navigation, user context, project info)
3. Implement conversation management
4. Implement streaming responses
5. Implement activity indicators
6. Implement error handling

### Step 1.5: Reminders (Extend Existing)
**Depends on:** existing reminders.ts
**Files to modify:**
- `server/reminders.ts` - Add timezone support, confirmation flow
- `server/miko/tools/reminderTools.ts` - Miko reminder tools
**Tasks:**
1. Add timezone-aware scheduling
2. Add date/time resolution from natural language
3. Add timezone resolution
4. Add confirmation flow before creation
5. Add editing support
6. Add cancellation support
7. Add delivery status tracking
8. Add retry handling
9. Ensure reminders persist independently of conversations

### Step 1.6: Proactive Assistance
**Depends on:** Step 1.1, 1.3, 1.4
**Files to create/modify:**
- `server/miko/proactive.ts`
**Tasks:**
1. Detect lesson completion → suggest practice
2. Detect contest opened → suggest preparation resources
3. Detect errors → offer troubleshooting
4. Detect project work → suggest features
5. Respect user preferences
6. Avoid repeated suggestions
7. Add user controls

### Step 1.7: Miko Permissions and Confirmation
**Depends on:** Step 1.2, 1.4
**Files to create/modify:**
- `server/miko/permissions.ts`
**Tasks:**
1. Implement Class A (immediate assistance)
2. Implement Class B (authenticated personal info)
3. Implement Class C (user-approved creation)
4. Implement Class D (consequential actions)
5. Implement Class E (administrative actions)
6. Permission enforcement in all tools

### Step 1.8: Miko UI Components
**Depends on:** Step 1.4
**Files to create/modify:**
- Frontend chat interface (React Native/Expo)
- Conversation history
- Search
- Streaming display
- File attachments
- Model selection
- Copy, regenerate, stop, retry
- Activity indicators
- Usage and rank display
- Expiry information

### Step 1.9: Temporary Storage for Miko
**Depends on:** existing storage system
**Files to create/modify:**
- `server/miko/storage.ts` - Miko-specific storage rules
**Tasks:**
1. 48h conversation/message expiry
2. 24h uploaded/generated file expiry
3. 15MB/file, 100MB/user quota
4. Quota enforcement with clear messaging
5. Cleanup idempotency
6. Atomic reservations

### Step 1.10: Miko Privacy and Security
**Depends on:** existing aiSecurity.ts
**Files to create/modify:**
- `server/miko/security.ts`
**Tasks:**
1. Prompt injection defense (extend existing)
2. System prompt protection
3. API credential protection
4. Session token protection
5. Cross-user data isolation
6. Authorization bypass prevention
7. Hidden contest info protection

---

## Phase 2: Automated Judge

### Step 2.1: Judge Data Models
**Depends on:** existing schema
**Files to create/modify:**
- `drizzle/schema.ts` - Add judge evaluation tables
- `drizzle/migrations/0027_judge_evaluations.sql`
**Tasks:**
1. Create evaluation records table (submission, question, rubric version, evaluation version, model ID, score, validation result, review status)
2. Create rubric versions table
3. Create benchmark dataset table
4. Create shadow evaluation results table
5. Create appeal records table
6. Create review decisions table

### Step 2.2: Question Type Detection
**Depends on:** nothing
**Files to create/modify:**
- `server/judge/questionTypeDetector.ts`
**Tasks:**
1. Detect MCQ, exact answer, math, compilation, test cases → deterministic
2. Detect essays, explanations, reasoning, robotics, open-ended → AI reasoning
3. Route accordingly

### Step 2.3: Deterministic Evaluation Engine (Extend Existing)
**Depends on:** existing judge.ts
**Files to modify:**
- `server/judge.ts` - Extend with more deterministic types
**Tasks:**
1. MCQ evaluation
2. Exact answer matching
3. Configured mathematical answers
4. Exact output comparison
5. Compilation + test cases (already exists)
6. Edge case handling
7. Failure type distinction (compilation, runtime, wrong answer, timeout, memory, infrastructure)
8. Infrastructure failure not presented as student mistake

### Step 2.4: AI Reasoning Evaluation
**Depends on:** Step 2.1, existing aiClient.ts
**Files to create/modify:**
- `server/judge/reasoningEvaluator.ts`
- `server/judge/evaluationPrompts.ts`
**Tasks:**
1. Create structured evaluation request
2. Separate trusted (question, rubric, reference) from untrusted (submission)
3. Prompt injection defense in submissions
4. Implement rubric compliance checking
5. Implement fairness checks
6. Generate structured output (versioned evaluation object)
7. Partial credit support
8. Alternative approach support

### Step 2.5: Independent Validation
**Depends on:** Step 2.4
**Files to create/modify:**
- `server/judge/validator.ts`
**Tasks:**
1. Verify all rubric criteria evaluated
2. Verify no extra criteria invented
3. Verify scores in range
4. Verify total score calculations
5. Verify explanations support scores
6. Verify evidence references exist
7. Verify no contradiction with deterministic results
8. Verify no hidden info revealed
9. Verify schema compliance
10. Safe retry or review path on failure

### Step 2.6: Uncertainty Handling
**Depends on:** Step 2.5
**Files to create/modify:**
- `server/judge/uncertainty.ts`
**Tasks:**
1. Distinguish clear correct, clear incorrect, partial, ambiguous evidence, ambiguous question, invalid evaluation, infrastructure failure
2. Threshold-based referral to verification/review
3. Do not manufacture certainty

### Step 2.7: Human Review Workflow
**Depends on:** Step 2.6
**Files to create/modify:**
- `server/judge/humanReview.ts`
- `server/judge/reviewQueue.ts`
**Tasks:**
1. Referral triggers (ambiguous, invalid output, contradictory, high-impact, verification failure, appeal, outside acceptance criteria)
2. Review queue management
3. Reviewer interface (admin)
4. Decision recording
5. Audit trail

### Step 2.8: Benchmarking
**Depends on:** Step 2.4, 2.5
**Files to create/modify:**
- `server/judge/benchmark.ts`
- `server/judge/benchmarkDataset.ts`
**Tasks:**
1. Create representative benchmark dataset
2. Human reference scores
3. Comparison metrics (exact agreement, MAE, partial-credit, criterion-level, FP, FN, consistency, override rate, latency, tokens, failures)
4. Acceptance thresholds

### Step 2.9: Shadow Mode
**Depends on:** Step 2.8
**Files to create/modify:**
- `server/judge/shadowMode.ts`
**Tasks:**
1. Evaluate without changing live scores
2. Store results separately
3. Compare with existing evaluation
4. Record model and rubric versions
5. Support human comparison
6. Preserve original live outcome
7. Promotion criteria

### Step 2.10: Appeals
**Depends on:** Step 2.7
**Files to create/modify:**
- `server/judge/appeals.ts`
**Tasks:**
1. Preserve original submission and evaluation
2. Record appeal
3. Make rubric and evidence available to reviewers
4. Record review decisions
5. Maintain audit trail
6. Preserve score history

### Step 2.11: Provider Failure Handling for Judge
**Depends on:** existing provider clients
**Files to create/modify:**
- `server/judge/providerFailure.ts`
**Tasks:**
1. Handle timeout, rate limit, auth failure, outage, invalid response, malformed output, network interruption
2. Provider failure ≠ incorrect student answer
3. Do not assign zero because provider failed
4. Deterministic fallback where appropriate
5. Otherwise mark pending/failed/awaiting review

### Step 2.12: Judge Security
**Depends on:** existing security
**Files to create/modify:**
- `server/judge/security.ts`
**Tasks:**
1. Never reveal hidden test cases
2. Never reveal answer keys
3. Never reveal private submissions
4. Never expose internal prompts
5. Never execute arbitrary tools from submission content
6. Never access unrelated user data
7. Never modify contest rules
8. Never modify user rank or XP directly
9. Never bypass server authorization

### Step 2.13: Judge Auditability
**Depends on:** Step 2.1
**Files to create/modify:**
- `server/judge/audit.ts`
**Tasks:**
1. Record submission reference
2. Record question reference
3. Record rubric version
4. Record evaluation version
5. Record model identifier
6. Record deterministic results
7. Record criterion scores
8. Record final score
9. Record review status
10. Record validation outcomes
11. Record timestamps
12. Record error codes
13. Minimize personal data

### Step 2.14: Judge tRPC Router
**Depends on:** Steps 2.1-2.13
**Files to create/modify:**
- `server/ecosystem.ts` - Add judge router
- `server/routers.ts` - Register judge router
**Tasks:**
1. Submit for evaluation endpoint
2. Get evaluation result endpoint
3. Appeal endpoint
4. Admin review endpoints
5. Benchmark endpoints
6. Shadow mode endpoints

---

## Phase 3: Shared AI Platform

### Step 3.1: Provider Manager
**Depends on:** existing nvidia.ts, groq.ts
**Files to create/modify:**
- `server/ai/providerManager.ts`
- `server/ai/modelRegistry.ts`
**Tasks:**
1. Model registration
2. Provider health checks
3. Request routing (companion vs judge)
4. Timeout management
5. Rate-limit handling
6. Usage extraction
7. Error normalization
8. Model-specific limits
9. Operational budgets
10. Separate companion/judge credentials

### Step 3.2: Rank-Based Usage System
**Depends on:** existing rank/XP system
**Files to create/modify:**
- `server/ai/usage/rankUsage.ts`
- `server/ai/usage/allowanceConfig.ts`
- `server/ai/usage/usageTracker.ts`
- `server/ai/usage/reservation.ts`
**Tasks:**
1. Rank lookup
2. Allowance configuration
3. Daily usage tracking
4. Atomic token reservations
5. Actual usage reconciliation
6. Unused reservation release
7. Usage history
8. Admin adjustments with audit

### Step 3.3: Resource Governor
**Depends on:** Step 3.2
**Files to create/modify:**
- `server/ai/governor/userGovernor.ts`
- `server/ai/governor/providerGovernor.ts`
- `server/ai/governor/globalGovernor.ts`
- `server/ai/governor/queue.ts`
**Tasks:**
1. User-level daily token allowance and request limits
2. Provider-level RPM, concurrency, model constraints
3. Global-level total requests, concurrency, queue size, budgets
4. Atomic reservations
5. Bounded queues
6. Fair scheduling
7. Backpressure
8. Circuit breakers
9. Request cancellation
10. Idempotency
11. Provider health monitoring
12. Failure recovery
13. Conversation deletion does not reset usage
14. Multi-tab/device quota enforcement

### Step 3.4: Context Management
**Depends on:** Step 1.1 (knowledge), Step 1.3 (user context)
**Files to create/modify:**
- `server/ai/context/mikoContext.ts`
- `server/ai/context/judgeContext.ts`
**Tasks:**
1. Miko context construction
2. Judge context construction
3. Context size limits
4. Data minimization
5. Trusted/untrusted separation
6. Never send unrelated private data

### Step 3.5: Temporary Storage System
**Depends on:** existing storage system
**Files to create/modify:**
- `server/ai/storage/tempStorage.ts`
- `server/ai/storage/cleanup.ts`
- `server/ai/storage/quota.ts`
**Tasks:**
1. 48h conversation/message expiry
2. 24h uploaded/generated file expiry
3. 15MB/file, 100MB/user quota
4. Shared quota for uploaded+generated
5. Quota exhaustion handling
6. Idempotent cleanup
7. Atomic reservations
8. Reconcile DB with storage objects
9. Separate security/usage/rank/entitlement from expiring content
10. Reminders persist independently

### Step 3.6: File Security
**Depends on:** existing malwareScan.ts, storage
**Files to create/modify:**
- `server/ai/storage/fileSecurity.ts`
**Tasks:**
1. File size validation
2. MIME verification
3. Content inspection
4. Safe file naming
5. Private storage (already)
6. Access authorization
7. Malware scanning (already exists)
8. Quarantine
9. Safe download handling
10. Expiry cleanup
11. No public by default
12. No external provider send without approved path

### Step 3.7: Administration Dashboard
**Depends on:** Steps 3.1-3.6
**Files to create/modify:**
- `server/ai/admin/monitoring.ts`
- `server/ai/admin/controls.ts`
**Tasks:**
1. Role-restricted operational controls
2. Provider health monitoring
3. Model health monitoring
4. Request volume tracking
5. Usage tracking
6. Quota monitoring
7. Queue depth monitoring
8. Concurrency monitoring
9. Error tracking
10. Judge quality monitoring
11. Review backlog monitoring
12. Shadow performance monitoring
13. Storage monitoring
14. Cleanup monitoring
15. Security event monitoring
16. Resource budget monitoring
17. Audit administrative changes

### Step 3.8: Reliability Layer
**Depends on:** existing retry/error handling
**Files to create/modify:**
- `server/ai/reliability/circuitBreaker.ts`
- `server/ai/reliability/retry.ts`
- `server/ai/reliability/fallback.ts`
**Tasks:**
1. Provider outage handling
2. Network failure handling
3. Timeout handling
4. Rate limit handling
5. Queue saturation handling
6. Interrupted upload handling
7. Failed cleanup handling
8. Duplicate request handling
9. Concurrent request handling
10. Malformed response handling
11. Safe retries only
12. Idempotency for side effects
13. Deterministic fallback
14. No false scores on provider failure

### Step 3.9: UI Layer
**Depends on:** Steps 1.4, 2.14, 3.1-3.8
**Files to create/modify:**
- Frontend AI chat interface
- Frontend judge interface
- Frontend admin interface
**Tasks:**
1. Chat interface
2. Coding interface
3. Projects interface
4. Conversation history
5. Search
6. Streaming
7. File attachments
8. Model selection
9. Copy, regenerate, stop, retry
10. Artifacts
11. Activity visibility
12. Usage and rank display
13. Expiry information
14. Mobile, tablet, desktop
15. Low-powered device efficiency

### Step 3.10: Security Architecture
**Depends on:** existing security infrastructure
**Files to create/modify:**
- `server/ai/security/aiSecurityLayer.ts`
**Tasks:**
1. All consequential actions through trusted backend
2. Authentication enforcement
3. Authorization enforcement
4. Ownership verification
5. Least privilege
6. Input validation
7. Rate limits
8. Audit trails
9. Prompt injection protection
10. SQL injection protection
11. Private file access
12. Cross-user isolation
13. Model cannot grant itself permissions
14. Frontend not authority for scores/quotas/access

---

## Phase 4: Final Audit

### Step 4.1: Acceptance Criteria Verification
**Depends on:** All previous steps
**Tasks:**
1. Verify Miko follows instructions
2. Verify Miko understands navigation and features
3. Verify approved actions enforce backend permissions
4. Verify reminder workflows
5. Verify UI across supported devices
6. Verify deterministic judging
7. Verify reasoning evaluation
8. Verify independent validation
9. Verify human review
10. Verify benchmark results
11. Verify shadow evaluation doesn't change live scores
12. Verify provider credential isolation
13. Verify usage accounting accuracy
14. Verify rank-based allowances use XP
15. Verify storage quotas and retention
16. Verify cleanup reliability
17. Verify security tests pass
18. Verify failure handling
19. Verify admin monitoring uses real data
20. Verify all major user journeys

### Step 4.2: Security Audit
- Provider credentials isolated
- No secrets in frontend
- RLS policies on all new tables
- Prompt injection tests pass
- Cross-user isolation verified
- File access authorization verified
- Admin controls restricted

### Step 4.3: Performance Audit
- Provider latency within acceptable range
- Queue handling under load
- Storage cleanup performance
- Mobile performance acceptable
- Low-powered device performance acceptable

### Step 4.4: Documentation Audit
- All features documented
- API documentation complete
- Migration documentation complete
- Security documentation updated

---

## Dependency Graph

```
Phase 1 (Miko):
  1.1 (Knowledge) → 1.2 (Tools) → 1.4 (Chat) → 1.6 (Proactive), 1.7 (Permissions), 1.8 (UI)
  1.3 (User Context) → 1.4 (Chat)
  1.5 (Reminders) → independent, extends existing
  1.9 (Storage) → independent
  1.10 (Security) → independent

Phase 2 (Judge):
  2.1 (Data Models) → 2.4 (Reasoning), 2.13 (Audit)
  2.2 (Type Detection) → 2.3 (Deterministic), 2.4 (Reasoning)
  2.3 (Deterministic) → 2.5 (Validation)
  2.4 (Reasoning) → 2.5 (Validation) → 2.6 (Uncertainty) → 2.7 (Human Review)
  2.8 (Benchmark) → 2.9 (Shadow)
  2.10 (Appeals) → depends on 2.7
  2.11 (Provider Failure) → independent
  2.12 (Security) → independent
  2.14 (Router) → depends on all above

Phase 3 (Platform):
  3.1 (Provider Manager) → 3.2 (Rank Usage) → 3.3 (Governor)
  3.4 (Context) → depends on Phase 1
  3.5 (Storage) → independent
  3.6 (File Security) → depends on 3.5
  3.7 (Admin) → depends on 3.1-3.6
  3.8 (Reliability) → independent
  3.9 (UI) → depends on Phase 1, Phase 2, 3.1-3.8
  3.10 (Security) → independent

Phase 4 (Audit):
  4.1-4.4 → depends on all above
```

## Estimated Complexity

| Phase | Steps | New Files (est.) | DB Migrations (est.) | Tests (est.) |
|-------|-------|-----------------|---------------------|--------------|
| Phase 1: Miko | 10 | 25-35 | 2-3 | 30-50 |
| Phase 2: Judge | 14 | 20-30 | 4-6 | 40-60 |
| Phase 3: Platform | 10 | 20-30 | 3-5 | 30-50 |
| Phase 4: Audit | 4 | 5-10 | 0-1 | 20-30 |
| **Total** | **38** | **70-105** | **9-15** | **120-190** |

## Notes

- Start with Phase 1 (Miko) as requested
- Each step should be implemented and tested before moving to the next
- Database migrations should be additive and non-breaking
- All new tables need RLS policies
- All new endpoints need authorization checks
- All AI calls go through the provider manager (Phase 3) once implemented
- Until Phase 3 is complete, use existing provider clients directly
- Shadow mode for judge models before any live scoring changes
- Human review for all uncertain/high-impact evaluations