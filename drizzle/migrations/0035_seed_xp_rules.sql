INSERT INTO xp_rules ("activityType", amount, category, "ruleVersion", active, "updatedAt")
VALUES
  ('lesson_complete', 25, 'learning', 'v1', true, now()),
  ('problem_accepted', 60, 'practice', 'v1', true, now()),
  ('project_created', 100, 'building', 'v1', true, now()),
  ('post_created', 10, 'community', 'v1', true, now()),
  ('answer_submitted', 8, 'community', 'v1', true, now()),
  ('accepted_answer', 40, 'community', 'v1', true, now())
ON CONFLICT ("activityType") DO NOTHING;