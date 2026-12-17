create table if not exists users(
  id serial primary key, email text unique not null, password_hash text,
  name text, role text default 'user', provider text default 'password',
  google_id text, avatar text, active boolean default true,
  last_login timestamptz, created_at timestamptz default now());
create index if not exists ix_users_role on users(role);
create table if not exists businesses(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  type text not null, name text not null, slug text unique not null,
  website text, city text, phone text, language text default 'Hinglish', description text,
  ai_profile jsonb default '{}'::jsonb,
  autopilot jsonb default '{"enabled":false,"hour":9}'::jsonb,
  integrations jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create index if not exists ix_biz_user on businesses(user_id);
create table if not exists leads(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  name text, phone text, email text, source text, status text default 'new',
  score int, score_reason text, followup text, notes text, created_at timestamptz default now());
create index if not exists ix_leads_biz on leads(business_id, created_at desc);
create table if not exists research(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  kind text default 'content_research', title text, body jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create index if not exists ix_research_biz on research(business_id, created_at desc);
create table if not exists content(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  kind text default 'short_video', title text, script jsonb default '{}'::jsonb,
  platform text, status text default 'draft', scheduled_for timestamptz,
  created_at timestamptz default now());
create index if not exists ix_content_biz on content(business_id, created_at desc);
create table if not exists orders(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  customer_name text, customer_phone text, items text, amount numeric(12,2) default 0,
  status text default 'pending', payment_status text default 'unpaid', payment_link text,
  created_at timestamptz default now());
create index if not exists ix_orders_biz on orders(business_id, created_at desc);
create table if not exists audience(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  platform text, followers int default 0, created_at timestamptz default now());
create index if not exists ix_aud_biz on audience(business_id, created_at desc);
create table if not exists autopilot_runs(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  status text default 'running', steps jsonb default '[]'::jsonb,
  started_at timestamptz default now(), finished_at timestamptz);
create index if not exists ix_runs_biz on autopilot_runs(business_id, started_at desc);

-- ---- admin & platform tables ----
create table if not exists site_settings(
  key text primary key, value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now());
create table if not exists activity_logs(
  id serial primary key,
  user_id int references users(id) on delete set null,
  business_id int, actor text, action text,
  details jsonb default '{}'::jsonb, ip text,
  created_at timestamptz default now());
create index if not exists ix_logs_time on activity_logs(created_at desc);
create index if not exists ix_logs_user on activity_logs(user_id, created_at desc);
create index if not exists ix_logs_action on activity_logs(action, created_at desc);
create table if not exists api_usage(
  id serial primary key, user_id int, business_id int,
  section text, provider text, model text,
  ok boolean default true, ms int default 0, error text,
  created_at timestamptz default now());
create index if not exists ix_usage_time on api_usage(created_at desc);
