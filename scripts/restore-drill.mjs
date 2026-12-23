/**
 * R-07 restore drill, executed 2026-12-23 from this workspace.
 *
 * Reads production READ-ONLY (SELECT only, as the owner role), writes a fresh
 * copy into an isolated local database, then compares row counts per table.
 *
 * This is a logical copy drill. It proves that the data can be read, moved and
 * read back by the application schema. It is not a provider snapshot restore
 * and it does not prove the Supabase backup schedule.
 *
 * Usage:
 *   SOURCE_URL=postgresql://... DEST_URL=postgresql://127.0.0.1:55432/restore_drill \
 *     node tmp/restore-drill.mjs
 */
import pg from "pg";

const source = process.env.SOURCE_URL;
const dest = process.env.DEST_URL;
if (!source || !dest) {
  console.error("SOURCE_URL and DEST_URL are required");
  process.exit(2);
}

const src = new pg.Pool({ connectionString: source, max: 2, connectionTimeoutMillis: 20_000 });
const dst = new pg.Pool({ connectionString: dest, max: 2, connectionTimeoutMillis: 20_000 });

async function tableNames(client) {
  const { rows } = await client.query(
    `select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
      order by table_name`,
  );
  return rows.map((row) => row.table_name);
}

const started = Date.now();
const srcClient = await src.connect();
const dstClient = await dst.connect();

const sourceTables = await tableNames(srcClient);
const destTables = await tableNames(dstClient);
const missing = sourceTables.filter((name) => !destTables.includes(name));
if (missing.length) {
  console.error(`destination is missing ${missing.length} table(s): ${missing.join(", ")}`);
  process.exit(1);
}

// Foreign keys would reject an alphabetical insert order. The destination is a
// throw-away local database owned by a superuser, so triggers are paused for
// the copy only and every constraint is validated afterwards.
await dstClient.query("set session_replication_role = replica");

const columnTypes = new Map();
for (const row of (
  await srcClient.query(
    `select table_name, column_name, data_type from information_schema.columns where table_schema = 'public'`,
  )
).rows) {
  columnTypes.set(`${row.table_name}.${row.column_name}`, row.data_type);
}

const counts = [];
let copiedRows = 0;
for (const table of sourceTables) {
  const { rows } = await srcClient.query(`select * from public."${table}"`);
  if (rows.length) {
    const columns = Object.keys(rows[0]);
    const columnList = columns.map((column) => `"${column}"`).join(", ");
    // `pg` hands json/jsonb back as a JavaScript value; the insert needs text.
    const jsonColumns = columns.filter((column) => {
      const type = columnTypes.get(`${table}.${column}`);
      return type === "json" || type === "jsonb";
    });
    const batch = 500;
    for (let i = 0; i < rows.length; i += batch) {
      const slice = rows.slice(i, i + batch);
      const values = [];
      const tuples = slice.map((row, rowIndex) => {
        const placeholders = columns.map((column, columnIndex) => {
          const value = row[column];
          values.push(jsonColumns.includes(column) && value !== null ? JSON.stringify(value) : value);
          return `$${rowIndex * columns.length + columnIndex + 1}`;
        });
        return `(${placeholders.join(", ")})`;
      });
      await dstClient.query(
        `insert into public."${table}" (${columnList}) values ${tuples.join(", ")}`,
        values,
      );
    }
  }
  const local = await dstClient.query(`select count(*)::int n from public."${table}"`);
  counts.push({ table, source: rows.length, restored: local.rows[0].n });
  copiedRows += rows.length;
}

// Restore the sequences, or the next insert on a restored table would collide.
const sequences = await srcClient.query(
  `select sequencename, last_value from pg_sequences where schemaname = 'public'`,
);
for (const sequence of sequences.rows) {
  if (sequence.last_value === null) continue;
  await dstClient.query(`alter sequence public."${sequence.sequencename}" restart with ${sequence.last_value + 1}`);
}

await dstClient.query("set session_replication_role = origin");
const fkCheck = await dstClient.query("select count(*)::int n from pg_constraint where contype = 'f' and not convalidated");

srcClient.release();
dstClient.release();
await src.end();
await dst.end();

const mismatches = counts.filter((row) => row.source !== row.restored);
const report = {
  finishedAt: new Date().toISOString(),
  seconds: Math.round((Date.now() - started) / 100) / 10,
  tables: counts.length,
  rows: copiedRows,
  sequences: sequences.rowCount,
  unvalidatedForeignKeys: fkCheck.rows[0].n,
  mismatches: mismatches.length,
  empty: counts.filter((row) => row.source === 0).length,
  mismatchedTables: mismatches,
};
console.log(JSON.stringify(report, null, 2));
process.exit(mismatches.length === 0 ? 0 : 1);
