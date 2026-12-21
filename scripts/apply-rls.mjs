import pg from "pg";
const { Pool } = pg;
const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url });
const c = await pool.connect();

// 1. Enable RLS on all public tables
const tabs = await c.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='r' AND n.nspname='public'`);
for (const row of tabs.rows) {
  try {
    await c.query(`ALTER TABLE "${row.relname}" ENABLE ROW LEVEL SECURITY`);
  } catch (e) { console.error("enable fail", row.relname, e.message); }
}
console.log("RLS enabled on", tabs.rows.length, "tables");

// 2. Helper to (re)create a policy
async function policy(table, name, sql) {
  try {
    await c.query(`DROP POLICY IF EXISTS "${name}" ON "${table}"`);
    await c.query(`CREATE POLICY "${name}" ON "${table}" ${sql}`);
    console.log("policy ok:", table, name);
  } catch (e) { console.error("policy fail:", table, name, e.message); }
}

// Public read for content tables only. Commons tables that carry visibility,
// membership or private messages are default-deny for direct clients.
for (const t of ["commons_discussions","posts","problems","resources","learning_paths","lessons","courses","flashcard_decks","kahoot_quizzes"]) {
  await policy(t, "public read", `FOR SELECT USING (true)`);
}

// Remove direct client read access from private Commons tables. The API server
// uses a BYPASSRLS role, so this blocks PostgREST/Realtime clients only.
for (const t of ["commons_communities","commons_channels","commons_profiles","commons_channel_members","commons_messages","commons_conversations","commons_conversation_members"]) {
  try {
    await c.query(`DROP POLICY IF EXISTS "public read" ON "${t}"`);
    console.log("public read dropped:", t);
  } catch (e) { console.error("drop fail:", t, e.message); }
}

// Private messages must not travel over Realtime, which cannot check app
// session membership (there are no Supabase Auth users, so auth.uid() is null).
for (const t of ["commons_messages","commons_conversations","commons_conversation_members"]) {
  try {
    const listed = await c.query(`SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=$1`, [t]);
    if (listed.rowCount) {
      await c.query(`ALTER PUBLICATION supabase_realtime DROP TABLE "${t}"`);
      console.log("realtime removed:", t);
    }
  } catch (e) { console.error("realtime drop fail:", t, e.message); }
}

// Private tables are default-deny for anon clients (no policy). The app server
// uses the service role and bypasses RLS. (auth.uid()-based owner policies were
// removed: app user ids are integers, not Supabase auth uuids.)
// Drop any leftover owner-read policies so this script stays idempotent on
// databases that still carry the old policies.
for (const t of ["commons_saved_items","commons_saved_collections","commons_notification_prefs","commons_user_blocks","social_follows","library_shelf","offline_entitlements","notifications","profiles"]) {
  try {
    await c.query(`DROP POLICY IF EXISTS "owner read" ON "${t}"`);
  } catch (e) { console.error("drop fail:", t, e.message); }
}
// Also drop any owner-read policy that may have existed on conversation members.
try { await c.query(`DROP POLICY IF EXISTS "owner read" ON "commons_conversation_members"`); } catch (e) { console.error("drop fail:", "commons_conversation_members", e.message); }

await c.release();
await pool.end();
console.log("done");
