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

// Safe-to-repeat migrations for installs whose database was created by an
// OLDER version of the app. These run BEFORE schema.sql, because schema.sql
// contains "create index ... on users(role)" - on a legacy users table that
// lacks the new columns that index creation crashed the whole deploy with
// 'column "role" does not exist'. Running the ALTERs first lets old tables
// gain every column they are missing, then schema.sql fills in missing
// tables/indexes. Errors are swallowed (fresh DB: tables don't exist yet;
// duplicate emails: the unique index below is skipped).
const ALTERS = [
  // users
  'alter table users alter column password_hash drop not null',
  'alter table users add column if not exists password_hash text',
  'alter table users add column if not exists name text',
  "alter table users add column if not exists role text default 'user'",
  "alter table users add column if not exists provider text default 'password'",
  'alter table users add column if not exists google_id text',
  'alter table users add column if not exists avatar text',
  'alter table users add column if not exists active boolean default true',
  'alter table users add column if not exists last_login timestamptz',
  'alter table users add column if not exists created_at timestamptz default now()',
  'create unique index if not exists ix_users_email_uniq on users(email)',
  // businesses
  'alter table businesses add column if not exists user_id int',
  'alter table businesses add column if not exists type text',
  'alter table businesses add column if not exists name text',
  'alter table businesses add column if not exists slug text',
  'alter table businesses add column if not exists website text',
  'alter table businesses add column if not exists city text',
  'alter table businesses add column if not exists phone text',
  "alter table businesses add column if not exists language text default 'Hinglish'",
  'alter table businesses add column if not exists description text',
  "alter table businesses add column if not exists ai_profile jsonb default '{}'::jsonb",
  'alter table businesses add column if not exists autopilot jsonb default \'{"enabled":false,"hour":9}\'::jsonb',
  "alter table businesses add column if not exists integrations jsonb default '{}'::jsonb",
  'alter table businesses add column if not exists created_at timestamptz default now()',
  // leads
  'alter table leads add column if not exists business_id int',
  'alter table leads add column if not exists name text',
  'alter table leads add column if not exists phone text',
  'alter table leads add column if not exists email text',
  'alter table leads add column if not exists source text',
  "alter table leads add column if not exists status text default 'new'",
  'alter table leads add column if not exists score int',
  'alter table leads add column if not exists score_reason text',
  'alter table leads add column if not exists followup text',
  'alter table leads add column if not exists notes text',
  'alter table leads add column if not exists created_at timestamptz default now()',
  // research
  'alter table research add column if not exists business_id int',
  "alter table research add column if not exists kind text default 'content_research'",
  'alter table research add column if not exists title text',
  "alter table research add column if not exists body jsonb default '{}'::jsonb",
  'alter table research add column if not exists created_at timestamptz default now()',
  // content
  'alter table content add column if not exists business_id int',
  "alter table content add column if not exists kind text default 'short_video'",
  'alter table content add column if not exists title text',
  "alter table content add column if not exists script jsonb default '{}'::jsonb",
  'alter table content add column if not exists platform text',
  "alter table content add column if not exists status text default 'draft'",
  'alter table content add column if not exists scheduled_for timestamptz',
  'alter table content add column if not exists created_at timestamptz default now()',
  // orders
  'alter table orders add column if not exists business_id int',
  'alter table orders add column if not exists customer_name text',
  'alter table orders add column if not exists customer_phone text',
  'alter table orders add column if not exists items text',
  'alter table orders add column if not exists amount numeric(12,2) default 0',
  "alter table orders add column if not exists status text default 'pending'",
  "alter table orders add column if not exists payment_status text default 'unpaid'",
  'alter table orders add column if not exists payment_link text',
  'alter table orders add column if not exists created_at timestamptz default now()',
  // audience
  'alter table audience add column if not exists business_id int',
  'alter table audience add column if not exists platform text',
  'alter table audience add column if not exists followers int default 0',
  'alter table audience add column if not exists created_at timestamptz default now()',
  // autopilot_runs
  'alter table autopilot_runs add column if not exists business_id int',
  "alter table autopilot_runs add column if not exists status text default 'running'",
  "alter table autopilot_runs add column if not exists steps jsonb default '[]'::jsonb",
  'alter table autopilot_runs add column if not exists started_at timestamptz default now()',
  'alter table autopilot_runs add column if not exists finished_at timestamptz',
  // site_settings
  "alter table site_settings add column if not exists key text",
  "alter table site_settings add column if not exists value jsonb not null default '{}'::jsonb",
  'alter table site_settings add column if not exists updated_at timestamptz default now()',
  // activity_logs
  'alter table activity_logs add column if not exists user_id int',
  'alter table activity_logs add column if not exists business_id int',
  'alter table activity_logs add column if not exists actor text',
  'alter table activity_logs add column if not exists action text',
  "alter table activity_logs add column if not exists details jsonb default '{}'::jsonb",
  'alter table activity_logs add column if not exists ip text',
  'alter table activity_logs add column if not exists created_at timestamptz default now()',
  // api_usage
  'alter table api_usage add column if not exists user_id int',
  'alter table api_usage add column if not exists business_id int',
  'alter table api_usage add column if not exists section text',
  'alter table api_usage add column if not exists provider text',
  'alter table api_usage add column if not exists model text',
  'alter table api_usage add column if not exists ok boolean default true',
  'alter table api_usage add column if not exists ms int default 0',
  'alter table api_usage add column if not exists error text',
  'alter table api_usage add column if not exists created_at timestamptz default now()'
];

async function migrate() {
  // 1) upgrade legacy tables first (add every column they might miss)
  for (const s of ALTERS) await q(s).catch(() => { });
  // 2) create missing tables + indexes (now safe on upgraded tables)
  await q(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
}
module.exports = { q, pool, migrate };
