const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const url = process.env.DATABASE_URL;
if (!url) console.warn('WARNING: DATABASE_URL is not set');
const local = /localhost|127\.0\.0\.1/.test(url || '');
const pool = new Pool({
  connectionString: url,
  ssl: url && !local ? { rejectUnauthorized: false } : false,
  max: Number(process.env.PG_POOL_MAX) || 10
});
const q = (text, params) => pool.query(text, params);

// Safe-to-repeat migrations for installs created by an older version of the app.
const ALTERS = [
  'alter table users alter column password_hash drop not null',
  "alter table users add column if not exists role text default 'user'",
  "alter table users add column if not exists provider text default 'password'",
  'alter table users add column if not exists google_id text',
  'alter table users add column if not exists avatar text',
  'alter table users add column if not exists active boolean default true',
  'alter table users add column if not exists last_login timestamptz'
];

async function migrate() {
  await q(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  for (const s of ALTERS) await q(s).catch(() => { });
}
module.exports = { q, pool, migrate };
