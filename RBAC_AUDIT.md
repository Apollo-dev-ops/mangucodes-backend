# ManguCodes RBAC Audit Report

Date: 2026-12-25

## A. Existing implementation

### Platform roles
- users.role: user | admin (drizzle/schema.ts).
- profiles.staffRole: none | mentor | moderator.
- Platform admin bypass in server/commons/permissions.ts.

### Community roles
- commonsCommunityMembers.role: owner | admin | moderator | mentor | contributor | member | guest.
- COMMUNITY_MANAGE_ROLES = [owner, admin]; COMMUNITY_MODERATE_ROLES = [owner, admin, moderator].
- Backend enforces ownership, last-owner safeguard, row locking.

### Group conversation roles
- conversationMembers has requestStatus only; creator implicit owner. No admin role.

### Workspace roles
- None.

### Department / operational roles
- None (staffRole covers mentor/moderator only).

### Service identities
- Not represented as roles.

### Custom roles / permission builder
- Not implemented.

### Role assignment / revocation / audit
- updateMemberRole and removeMember with safeguards.
- No audit history table, no temporary assignments, no expiration.

### Frontend
- app/community-admin.tsx: now uses communities.managed. No search, preview, history, temp assignment.

## B. Frontend screen inventory

| Screen | Route | Intended users | Working | Missing |
|---|---|---|---|---|
| Community admin | /community-admin | owners/admins/platform admins | member list, role change, approve/reject, remove | search, permission preview, history, temp assignments |

## C. Role and permission coverage

| Category | Status |
|---|---|
| Platform Owner/Admin | Partial (single admin flag) |
| Security/Operations/etc. | Not implemented |
| Community roles | Implemented |
| Group roles | Partial |
| Workspace roles | Not implemented |
| Service identities | Not implemented |
| Custom roles | Not implemented |

## D. Security findings

- Critical: None in community mutation path.
- High: No audit history for role changes.
- Medium: Frontend previously listed all public communities; fixed via communities.managed.
- Medium: Platform admin bypasses all community checks; no separation of duties.
- Low: No temporary/expiration assignments.
- Low: Group conversations have no admin role.

## E. User POV results

Verified via code inspection and existing tests (commons-permissions.test.ts). Negative cases enforced server-side.

## F. Changes made

- server/routers.ts: added commons.communities.managed query.
- app/community-admin.tsx: switched to communities.managed.

## G. Verification

- tsc --noEmit passes.
- Existing tests remain.

## H. Remaining work

- Completed: community role safeguards, managed query, frontend gating.
- Partially completed: platform staff (staffRole exists, no UI).
- Not implemented: custom roles, builder, workspaces, departments, temp assignments, audit history, group admin, service identities.
- Blocked: audit log table, workspace/department schema.
- Requires product decision: custom roles vs fixed bundles.