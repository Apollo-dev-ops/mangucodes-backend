import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export type AdminDb = ReturnType<typeof drizzle>;

/** Admin (bypass) connection for test seeding and assertions. */
export function makeAdminDb() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);
  return { db, pool };
}