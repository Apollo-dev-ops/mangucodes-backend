-- RBAC: unified role definitions, assignments, audit log, and community
-- assignment expiry. Migration 0029.

CREATE TABLE IF NOT EXISTS role_definitions (
  id serial PRIMARY KEY,
  key varchar(120) NOT NULL UNIQUE,
  "scopeType" text NOT NULL,
  name varchar(120) NOT NULL,
  description text,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  "isBuiltin" boolean NOT NULL DEFAULT false,
  "createdBy" integer,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "deactivatedAt" timestamp
);
CREATE INDEX IF NOT EXISTS role_definitions_scope_idx ON role_definitions ("scopeType");

CREATE TABLE IF NOT EXISTS role_assignments (
  id serial PRIMARY KEY,
  "principalId" integer NOT NULL,
  "roleId" integer NOT NULL,
  "scopeType" text NOT NULL,
  "scopeId" integer,
  status text NOT NULL DEFAULT 'active',
  "assignedBy" integer NOT NULL,
  "assignedAt" timestamp NOT NULL DEFAULT now(),
  "effectiveAt" timestamp NOT NULL DEFAULT now(),
  "expiresAt" timestamp,
  "revokedAt" timestamp,
  "revokedBy" integer,
  "revocationReason" text,
  "approvalStatus" text NOT NULL DEFAULT 'not_required',
  "approvedBy" integer,
  "approvedAt" timestamp,
  reason text,
  "correlationId" varchar(64)
);
CREATE INDEX IF NOT EXISTS role_assignments_principal_idx ON role_assignments ("principalId");
CREATE INDEX IF NOT EXISTS role_assignments_scope_idx ON role_assignments ("scopeType", "scopeId");
CREATE INDEX IF NOT EXISTS role_assignments_status_idx ON role_assignments (status);
CREATE INDEX IF NOT EXISTS role_assignments_expires_idx ON role_assignments ("expiresAt");

CREATE TABLE IF NOT EXISTS role_audit_log (
  id serial PRIMARY KEY,
  "actorId" integer NOT NULL,
  action varchar(60) NOT NULL,
  "targetPrincipalId" integer,
  "roleId" integer,
  "scopeType" text,
  "scopeId" integer,
  "previousRoleId" integer,
  "newRoleId" integer,
  reason text,
  outcome text NOT NULL DEFAULT 'success',
  "correlationId" varchar(64),
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS role_audit_log_created_idx ON role_audit_log ("createdAt");
CREATE INDEX IF NOT EXISTS role_audit_log_actor_idx ON role_audit_log ("actorId");

-- Extend community membership with assignment metadata.
ALTER TABLE commons_community_members
  ADD COLUMN IF NOT EXISTS "expiresAt" timestamp,
  ADD COLUMN IF NOT EXISTS "assignedBy" integer,
  ADD COLUMN IF NOT EXISTS "revokedAt" timestamp,
  ADD COLUMN IF NOT EXISTS "revocationReason" text;