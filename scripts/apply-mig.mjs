import fs from 'node:fs';
import pg from '../node_modules/pg/lib/index.js';
const { Client } = pg;
const file = process.argv[2];
const sql = fs.readFileSync(file,'utf8');
const url = process.env.SUPABASE_DATABASE_URL;
const ssl = /127\.0\.0\.1|localhost/.test(url) ? false : { rejectUnauthorized: false };
const c = new Client({ connectionString: url, ssl });
await c.connect();
try {
  await c.query('BEGIN');
  await c.query(sql);
  await c.query('COMMIT');
  console.log('APPLIED OK:', file);
} catch (e) {
  await c.query('ROLLBACK').catch(()=>{});
  console.error('FAILED:', e.message);
  console.error('CODE:', e.code);
  process.exitCode = 1;
} finally {
  await c.end();
}