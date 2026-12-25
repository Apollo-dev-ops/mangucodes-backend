CREATE TABLE IF NOT EXISTS judge_rubric_versions (
  id serial PRIMARY KEY,
  "questionId" integer,
  version integer NOT NULL DEFAULT 1,
  rubric text NOT NULL,
  "createdBy" integer,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS judge_rubric_question_idx ON judge_rubric_versions ("questionId");

CREATE TABLE IF NOT EXISTS judge_evaluations (
  id serial PRIMARY KEY,
  "submissionId" integer NOT NULL,
  "questionId" integer NOT NULL,
  "rubricVersionId" integer,
  "evaluationVersion" varchar(40) NOT NULL,
  "modelIdentifier" varchar(120),
  "questionType" varchar(40) NOT NULL,
  route varchar(20) NOT NULL,
  "deterministicResults" jsonb,
  "criterionScores" jsonb,
  "totalScore" integer,
  "maxScore" integer,
  "validationFlags" jsonb,
  "reviewStatus" text NOT NULL DEFAULT 'none',
  shadow boolean NOT NULL DEFAULT false,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS judge_eval_submission_idx ON judge_evaluations ("submissionId");
CREATE INDEX IF NOT EXISTS judge_eval_question_idx ON judge_evaluations ("questionId");

CREATE TABLE IF NOT EXISTS judge_benchmark_datasets (
  id serial PRIMARY KEY,
  name varchar(160) NOT NULL,
  description text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS judge_benchmark_cases (
  id serial PRIMARY KEY,
  "datasetId" integer NOT NULL,
  "submissionId" integer,
  "questionId" integer NOT NULL,
  "referenceScore" integer NOT NULL,
  notes text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS judge_benchmark_dataset_idx ON judge_benchmark_cases ("datasetId");

CREATE TABLE IF NOT EXISTS judge_shadow_results (
  id serial PRIMARY KEY,
  "evaluationId" integer NOT NULL,
  "liveScore" integer,
  "shadowScore" integer,
  agreement boolean,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS judge_shadow_eval_idx ON judge_shadow_results ("evaluationId");

CREATE TABLE IF NOT EXISTS judge_appeals (
  id serial PRIMARY KEY,
  "evaluationId" integer NOT NULL,
  "userId" integer NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "resolvedAt" timestamp
);
CREATE INDEX IF NOT EXISTS judge_appeals_eval_idx ON judge_appeals ("evaluationId");

CREATE TABLE IF NOT EXISTS judge_review_decisions (
  id serial PRIMARY KEY,
  "evaluationId" integer NOT NULL,
  "reviewerId" integer NOT NULL,
  decision text NOT NULL,
  score integer,
  notes text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS judge_review_eval_idx ON judge_review_decisions ("evaluationId");