import { readFileSync } from "node:fs";
import pg from "pg";

const admin = new pg.Client({ connectionString: "postgresql://mangu:mangu@127.0.0.1:55432/postgres" });
await admin.connect();
await admin.query("DROP DATABASE IF EXISTS migration_test");
await admin.query("CREATE DATABASE migration_test");
await admin.end();

const db = new pg.Client({ connectionString: "postgresql://mangu:mangu@127.0.0.1:55432/migration_test" });
await db.connect();
await db.query(`CREATE TABLE commons_conversations (
  id serial primary key,
  kind text not null,
  "channelId" integer,
  title varchar(160),
  "createdAt" timestamp default now() not null
)`);
await db.query(`CREATE TABLE commons_conversation_members (
  id serial primary key,
  "conversationId" integer not null,
  "userId" integer not null
)`);
await db.query(`INSERT INTO commons_conversations (kind, title) VALUES
  ('direct', null), ('direct', null), ('direct', null), ('group', 'g'), ('direct', null)`);
await db.query(`INSERT INTO commons_conversation_members ("conversationId", "userId") VALUES
  (1, 10), (1, 20),
  (2, 20), (2, 10),
  (3, 30), (3, 10),
  (4, 10), (4, 20),
  (5, 10)`);

const sql = readFileSync("drizzle/migrations/0007_direct_conversation_key.sql", "utf8");
await db.query(sql);
const keys = await db.query(`SELECT id, kind, "dmKey" FROM commons_conversations ORDER BY id`);
console.table(keys.rows);

let violation = null;
try {
  await db.query(`INSERT INTO commons_conversations (kind, "dmKey") VALUES ('direct', '10:20')`);
} catch (error) {
  violation = error.code;
}
console.log("second insert with the same key -> code", violation);

await db.end();
const admin2 = new pg.Client({ connectionString: "postgresql://mangu:mangu@127.0.0.1:55432/postgres" });
await admin2.connect();
await admin2.query("DROP DATABASE migration_test");
await admin2.end();
