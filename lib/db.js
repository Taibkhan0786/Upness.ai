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
async function migrate() {
  await q(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
}
module.exports = { q, pool, migrate };
