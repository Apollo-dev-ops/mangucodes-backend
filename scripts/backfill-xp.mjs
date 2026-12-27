import pg from "pg";
import fs from "node:fs";

const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("No database URL");
  process.exit(1);
}
const c = new pg.Client({ connectionString: url });
await c.connect();

const usersRes = await c.query('SELECT id FROM users WHERE "deletedAt" IS NULL');
let inserted = 0;
for (const u of usersRes.rows) {
  const userId = u.id;
  const r = await c.query(
    `SELECT
      (SELECT COUNT(*) FROM lesson_progress WHERE "userId"=$1)::int AS lessons,
      (SELECT COUNT(*) FROM practice_submissions WHERE "userId"=$1 AND status='reviewed')::int AS accepted,
      (SELECT COUNT(*) FROM projects WHERE "userId"=$1)::int AS projects,
      (SELECT COUNT(*) FROM posts WHERE "userId"=$1)::int AS posts,
      (SELECT COUNT(*) FROM comments WHERE "userId"=$1)::int AS answers,
      (SELECT COUNT(*) FROM posts p JOIN comments cm ON p."acceptedCommentId"=cm.id WHERE cm."userId"=$1)::int AS acceptedAnswers`,
    [userId]
  );
  const d = r.rows[0];
  const xp =
    d.lessons * 25 +
    d.accepted * 60 +
    d.projects * 100 +
    d.posts * 10 +
    d.answers * 8 +
    d.acceptedanswers * 40;
  if (xp <= 0) continue;
  const key = `backfill:${userId}`;
  const res = await c.query(
    `INSERT INTO xp_ledger ("userId","activityType","activityRef",amount,category,"idempotencyKey","ruleVersion",metadata,"createdAt")
     VALUES ($1,'backfill','historical',$2,'backfill',$3,'v1',$4,now())
     ON CONFLICT ("idempotencyKey") DO NOTHING`,
    [userId, xp, key, JSON.stringify({ source: "derived", breakdown: d })]
  );
  if (res.rowCount && res.rowCount > 0) inserted++;
}
console.log(`Backfilled ${inserted} users.`);
await c.end();