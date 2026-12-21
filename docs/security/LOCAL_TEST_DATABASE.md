# Local test database

The database-backed test suites need rows. Do **not** run them against the
production Supabase database. Use a local PostgreSQL instead.

This setup needs no root, no Docker and no cloud account. It runs a real
PostgreSQL binary inside the chat workspace.

## 1. Start PostgreSQL

The helper lives outside the repository, in the chat folder's `.localdb`
directory, because the data directory is not source code.

```bash
cd /workspace/chats/<chat>/.localdb
nohup node server.mjs > pg.log 2>&1 &
sleep 12
tail -3 pg.log   # "postgres ready on 55432"
```

The connection string is:

```
postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test
```

The port is `55432`, so it never collides with a default `5432`.

## 2. Create the schema and seed content

```bash
cd mangucodes
export SUPABASE_DATABASE_URL='postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test'
npx -y pnpm@9.12.0 exec drizzle-kit push --force
npx -y pnpm@9.12.0 exec tsx -e "import { seedDatabase } from './server/seed'; seedDatabase().then((r) => { console.log(JSON.stringify(r)); process.exit(0); });"
```

`drizzle-kit push` writes the whole `drizzle/schema.ts` schema to the empty
database. The seed step is needed because `tests/search.test.ts` asserts that
real content exists.

## 3. Run the tests

```bash
export SUPABASE_DATABASE_URL='postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test'
npx -y pnpm@9.12.0 exec vitest run --fileParallelism=false
```

The environment variable wins over `.env`, so the run never reaches the
production host. Keep `--fileParallelism=false` so the suites do not race on
shared rows.

## Notes

- The cluster keeps its data in `.localdb/pgdata`. Delete that directory to
  start from an empty database.
- A restored workspace checkpoint can stop the process. Start it again with the
  command in step 1; the data stays.
- Each suite deletes the rows it created, so repeated runs stay clean.
