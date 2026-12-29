import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Checks that the tab index migration and the Drizzle schema agree.
 *
 * A missing index does not break a page, it only makes it slow, so a mismatch
 * would pass every other test. These checks fail when an index exists in one
 * place and not the other, or when a column in the SQL is not a column of the
 * table in the schema.
 */

const root = new URL("../", import.meta.url);
const migration = readFileSync(new URL("drizzle/migrations/0046_tab_query_indexes.sql", root), "utf8");
const schema = readFileSync(new URL("drizzle/schema.ts", root), "utf8");

type MigrationIndex = { name: string; table: string; columns: string[] };
type SchemaIndex = { name: string; table: string; columns: string[] };

function readMigrationIndexes(sql: string): MigrationIndex[] {
  const found: MigrationIndex[] = [];
  const statement = /CREATE INDEX IF NOT EXISTS "([^"]+)"\s+ON "([^"]+)"\s*\(([^)]+)\)/g;
  for (const match of sql.matchAll(statement)) {
    const columns = match[3]
      .split(",")
      .map((part) => part.trim().replace(/^"|"$/g, ""))
      .filter(Boolean);
    found.push({ name: match[1], table: match[2], columns });
  }
  return found;
}

function readSchemaIndexes(source: string): { indexes: SchemaIndex[]; columns: Map<string, Set<string>> } {
  const indexes: SchemaIndex[] = [];
  const columns = new Map<string, Set<string>>();
  // Each pgTable call runs from its table name to the next `export const`.
  const starts = Array.from(source.matchAll(/pgTable\(\s*"([^"]+)"/g)).map((match) => ({
    name: match[1],
    at: match.index ?? 0,
  }));
  for (let i = 0; i < starts.length; i += 1) {
    const block = source.slice(starts[i].at, starts[i + 1]?.at ?? source.length);
    // Drizzle column properties map to their database names.
    const columnNames = new Map<string, string>();
    for (const column of block.matchAll(/(\w+):\s*\w+\(\s*"([^"]+)"/g)) {
      columnNames.set(column[1], column[2]);
      if (!columns.has(starts[i].name)) columns.set(starts[i].name, new Set());
      columns.get(starts[i].name)!.add(column[2]);
    }
    for (const index of block.matchAll(/(?:index|uniqueIndex)\(\s*"([^"]+)"\s*\)\s*\.on\(([^)]+)\)/g)) {
      const indexed = index[2]
        .split(",")
        .map((part) => part.trim().replace(/^table\./, ""))
        .map((prop) => columnNames.get(prop) ?? prop);
      indexes.push({ name: index[1], table: starts[i].name, columns: indexed });
    }
  }
  return { indexes, columns };
}

const migrationIndexes = readMigrationIndexes(migration);
const { indexes: schemaIndexes, columns: schemaColumns } = readSchemaIndexes(schema);
const schemaFor = new Map(schemaIndexes.map((index) => [index.name, index]));
const migrationNames = new Set(migrationIndexes.map((index) => index.name));

describe("tab query index migration (0046)", () => {
  it("lists at least the indexes it was written for", () => {
    expect(migrationIndexes.length).toBeGreaterThanOrEqual(13);
  });

  it("has a unique name for every index", () => {
    const names = migrationIndexes.map((index) => index.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("declares the same table, columns and name in drizzle/schema.ts", () => {
    for (const index of migrationIndexes) {
      const declared = schemaFor.get(index.name);
      expect(declared, `index ${index.name} is in the migration but not in schema.ts`).toBeTruthy();
      expect(declared?.table, `table for index ${index.name}`).toBe(index.table);
      expect(declared?.columns.join(","), `columns for index ${index.name}`).toBe(index.columns.join(","));
    }
  });

  it("does not declare a migrated tab index in schema.ts without a migration", () => {
    for (const index of schemaIndexes) {
      if (!index.name.endsWith("_idx") && !index.name.endsWith("_id_idx")) continue;
      const isTabIndex = /^(posts_kind_created|posts_user|notifications_user_read|comments_user|contests_status_starts|events_status_starts|lessons_path_status_sort|progress_user_path|enrollments_path|problems_status_|subs_user_status|subs_user_problem)_?idx$/.test(index.name);
      if (isTabIndex) {
        expect(migrationNames.has(index.name), `index ${index.name} is in schema.ts but not in 0046`).toBe(true);
      }
    }
  });

  it("only names columns that exist on the table in schema.ts", () => {
    for (const index of migrationIndexes) {
      const tableColumns = schemaColumns.get(index.table);
      expect(tableColumns, `table ${index.table} is not in schema.ts`).toBeTruthy();
      for (const column of index.columns) {
        expect(tableColumns?.has(column), `${index.name}: ${index.table}.${column} is not a column`).toBe(true);
      }
    }
  });

  it("creates every index without failing on a second run", () => {
    for (const line of migration.split("\n")) {
      if (!line.trim().toUpperCase().startsWith("CREATE INDEX")) continue;
      expect(line).toContain("IF NOT EXISTS");
    }
  });
});
