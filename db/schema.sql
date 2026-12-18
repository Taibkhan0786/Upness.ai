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

alter table users add column if not exists role text default 'user';
alter table users add column if not exists status text default 'active';
alter table users add column if not exists google_sub text;
alter table users add column if not exists avatar text;
alter table users add column if not exists last_login_at timestamptz;
create unique index if not exists ux_users_google on users(google_sub) where google_sub is not null;
alter table content add column if not exists media jsonb default '{}'::jsonb;
create table if not exists settings(
  key text primary key, value jsonb not null, updated_at timestamptz default now());
create table if not exists events(
  id bigserial primary key, level text default 'info', type text, user_id int, business_id int,
  method text, path text, status int, ip text, ua text, ms int, meta jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create index if not exists ix_events_time on events(created_at desc);
create index if not exists ix_events_user on events(user_id, created_at desc);
create index if not exists ix_events_type on events(type, created_at desc);
create table if not exists usage_log(
  id bigserial primary key, provider text, section text, model text, ok boolean default true,
  ms int, tokens_in int, tokens_out int, user_id int, business_id int, error text,
  created_at timestamptz default now());
create index if not exists ix_usage_time on usage_log(created_at desc);
create index if not exists ix_usage_user on usage_log(user_id, created_at desc);

-- WhatsApp workflow automation
alter table businesses add column if not exists workflow jsonb default '{}'::jsonb;
alter table orders add column if not exists scheduled_at timestamptz;
alter table orders add column if not exists source text default 'manual';
alter table orders add column if not exists notes text;
alter table orders add column if not exists prescription text;
alter table orders add column if not exists prescription_url text;
alter table orders add column if not exists reminders jsonb default '{}'::jsonb;
alter table orders add column if not exists paid_amount numeric(12,2) default 0;
alter table orders add column if not exists completed_at timestamptz;
create index if not exists ix_orders_sched on orders(scheduled_at) where scheduled_at is not null;
create table if not exists wa_sessions(
  phone text primary key, business_id int references businesses(id) on delete set null,
  state jsonb default '{}'::jsonb, paused_until timestamptz, name text, updated_at timestamptz default now());
create table if not exists wa_messages(
  id bigserial primary key, business_id int not null references businesses(id) on delete cascade,
  phone text not null, direction text not null, kind text default 'text', body text, wa_id text,
  status text, meta jsonb default '{}'::jsonb, created_at timestamptz default now());
create unique index if not exists ux_wa_msg on wa_messages(wa_id) where wa_id is not null;
create index if not exists ix_wa_biz on wa_messages(business_id, phone, id desc);
