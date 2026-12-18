create table if not exists users(
  id serial primary key, email text unique not null, password_hash text not null,
  name text, created_at timestamptz default now());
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

-- ===== v2: roles, Google login, admin panel, logs, agent =====
alter table users alter column password_hash drop not null;
alter table users add column if not exists role text default 'user';
alter table users add column if not exists status text default 'active';
alter table users add column if not exists google_id text;
alter table users add column if not exists avatar text;
alter table users add column if not exists last_login_at timestamptz;
alter table users add column if not exists login_count int default 0;
create unique index if not exists ux_users_google on users(google_id) where google_id is not null;

alter table content add column if not exists assets jsonb default '[]'::jsonb;

-- platform API keys / credentials (values AES-256-GCM encrypted), managed from /admin only
create table if not exists credentials(
  key text primary key, value text not null, updated_by int, updated_at timestamptz default now());
-- non-secret platform config: site, homepage, seo, models
create table if not exists site_settings(
  key text primary key, value jsonb not null default '{}'::jsonb, updated_at timestamptz default now());

create table if not exists activity_logs(
  id bigserial primary key, user_id int, business_id int, actor text default 'user',
  action text not null, detail jsonb default '{}'::jsonb, ip text, created_at timestamptz default now());
create index if not exists ix_log_created on activity_logs(created_at desc);
create index if not exists ix_log_user on activity_logs(user_id, created_at desc);
create index if not exists ix_log_biz on activity_logs(business_id, created_at desc);
create index if not exists ix_log_action on activity_logs(action, created_at desc);

create table if not exists ai_usage(
  id bigserial primary key, section text, provider text, model text, ok boolean default true,
  ms int, tokens_in int, tokens_out int, error text, business_id int, created_at timestamptz default now());
create index if not exists ix_ai_created on ai_usage(created_at desc);

create table if not exists agent_messages(
  id bigserial primary key, business_id int not null references businesses(id) on delete cascade,
  role text not null, content text, meta jsonb default '{}'::jsonb, created_at timestamptz default now());
create index if not exists ix_agent_biz on agent_messages(business_id, id desc);
