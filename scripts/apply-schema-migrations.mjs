import pg from "pg";
const { Pool } = pg;

const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error("no db url"); process.exit(1); }

const pool = new Pool({ connectionString: url, max: 2 });
const client = await pool.connect();

const stmts = [
  // conversationMembers (mute/archive/requests)
  `ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "muted" boolean NOT NULL DEFAULT false`,
  `ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false`,
  `ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "requestStatus" text NOT NULL DEFAULT 'accepted'`,
  // savedItems (archive)
  `ALTER TABLE "commons_saved_items" ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false`,
  // projects/community link
  `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "communityId" integer`,
  // club_events/community link
  `ALTER TABLE "club_events" ADD COLUMN IF NOT EXISTS "communityId" integer`,
  // community members status/requests
  `ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "requestedAt" timestamp`,
  `ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "approvedAt" timestamp`,
  `ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "approvedBy" integer`,
];

for (const s of stmts) {
  try {
    await client.query(s);
    console.log("OK:", s);
  } catch (e) {
    console.error("FAIL:", s, e.message);
  }
}

// Re-enable RLS on tables that drizzle push disabled (restore prior posture)
const rlsTables = ["attachments","course_enrollments","course_paths","courses","discord_bridges","discord_connections","discord_oauth_states","discord_relay_queue","flashcard_decks","flashcard_reviews","flashcards","github_issues","github_pull_requests","github_webhook_deliveries","kahoot_quizzes","kahoot_registrations","kahoot_sessions","kanban_cards"];
for (const t of rlsTables) {
  try {
    await client.query(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY`);
    console.log("RLS enabled:", t);
  } catch (e) {
    console.error("RLS fail:", t, e.message);
  }
}

// Realtime publication: add commons tables if publication exists
try {
  await client.query(`ALTER PUBLICATION supabase_realtime ADD TABLE "commons_messages"`);
  console.log("realtime added commons_messages");
} catch (e) { console.log("realtime commons_messages:", e.message); }
try {
  await client.query(`ALTER PUBLICATION supabase_realtime ADD TABLE "commons_conversations"`);
  console.log("realtime added commons_conversations");
} catch (e) { console.log("realtime commons_conversations:", e.message); }
try {
  await client.query(`ALTER PUBLICATION supabase_realtime ADD TABLE "commons_conversation_members"`);
  console.log("realtime added commons_conversation_members");
} catch (e) { console.log("realtime members:", e.message); }

client.release();
await pool.end();
console.log("done");
