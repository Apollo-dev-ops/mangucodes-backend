-- P3 audit logging: durable security audit log.
CREATE TABLE IF NOT EXISTS security_audit_log (
  id serial PRIMARY KEY,
  "eventType" varchar(80) NOT NULL,
  "actorId" integer,
  "targetId" varchar(120),
  outcome varchar(20) NOT NULL,
  "requestId" varchar(128),
  metadata jsonb,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_audit_log_event_idx ON security_audit_log ("eventType");
CREATE INDEX IF NOT EXISTS security_audit_log_created_idx ON security_audit_log ("createdAt");
