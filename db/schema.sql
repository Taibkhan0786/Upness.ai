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

-- ---------- appointments (booking automation) ----------
create table if not exists appointments(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  customer_name text not null, customer_phone text not null, service text, staff text,
  starts_at timestamptz not null, ends_at timestamptz,
  status text default 'booked', source text default 'dashboard', notes text,
  created_at timestamptz default now());
create index if not exists ix_appt_biz on appointments(business_id, starts_at desc);
create index if not exists ix_appt_status on appointments(business_id, status);

-- ---------- notes (per business, per customer) ----------
create table if not exists notes(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  customer_name text, customer_phone text, body text not null, pinned boolean default false,
  created_at timestamptz default now());
create index if not exists ix_notes_biz on notes(business_id, created_at desc);

-- ---------- prescriptions (clinic / hospital) ----------
create table if not exists prescriptions(
  id serial primary key, business_id int not null references businesses(id) on delete cascade,
  patient_name text not null, patient_phone text, age int, gender text,
  diagnosis text, medicines jsonb default '[]'::jsonb, advice text, followup date,
  doctor text, created_at timestamptz default now());
create index if not exists ix_rx_biz on prescriptions(business_id, created_at desc);

-- ---------- WhatsApp ----------
create table if not exists whatsapp_connections(
  business_id int primary key references businesses(id) on delete cascade,
  provider text default 'meta', phone_number_id text, waba_id text, display_phone text,
  app_id text, app_secret text, token text, third_party_url text, third_party_key text,
  verified_name text, status text default 'pending', last_check timestamptz, last_check_note text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists whatsapp_messages(
  id bigserial primary key, business_id int references businesses(id) on delete cascade,
  to_phone text, body text, kind text, status text, provider text, msg_id text, ref_id int,
  error text, ms int, created_at timestamptz default now());
create index if not exists ix_wa_msg_biz on whatsapp_messages(business_id, created_at desc);

-- ---------- Instagram (business owner connects a professional account) ----------
create table if not exists instagram_connections(
  business_id int primary key references businesses(id) on delete cascade,
  provider text default 'manual',              -- 'oauth' (Instagram login) | 'manual'
  ig_user_id text, username text, account_type text, full_name text,
  profile_pic text, media_count int, followers int,
  token text, token_type text, token_expires_at timestamptz,
  status text default 'connected', last_check timestamptz, last_check_note text,
  created_at timestamptz default now(), updated_at timestamptz default now());

-- ---------- Facebook page (business owner connects their page) ----------
create table if not exists facebook_connections(
  business_id int primary key references businesses(id) on delete cascade,
  provider text default 'manual',              -- 'oauth' (Facebook login) | 'manual'
  page_id text, username text, page_name text, page_url text,
  category text, profile_pic text, description text, followers int,
  token text, token_type text,                 -- long-lived page token (oauth mode)
  status text default 'connected', last_check timestamptz, last_check_note text,
  created_at timestamptz default now(), updated_at timestamptz default now());

-- ---------- media files (AI images / rendered videos stored in DB, served via /m/:token) ----------
create table if not exists media_files(
  id bigserial primary key,
  token text unique not null,
  business_id int not null references businesses(id) on delete cascade,
  content_id int references content(id) on delete cascade,
  kind text,                                   -- 'image' | 'video'
  scene int, mime text, size int, data bytea,
  created_at timestamptz default now());
create index if not exists ix_media_biz on media_files(business_id, id desc);

-- ---------- plans + billing (admin) ----------
create table if not exists plans(
  id serial primary key, name text unique not null, setup_charge numeric(12,2) default 0,
  monthly_charge numeric(12,2) default 0, note text, features jsonb default '[]'::jsonb,
  active boolean default true, created_at timestamptz default now());
create table if not exists invoices(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  plan_id int references plans(id) on delete set null,
  kind text default 'monthly', amount numeric(12,2) default 0, period text,
  due_date date, status text default 'due', paid_at timestamptz, note text,
  created_at timestamptz default now());
create index if not exists ix_inv_user on invoices(user_id, created_at desc);

alter table users add column if not exists plan_id int references plans(id) on delete set null;
alter table users add column if not exists custom_setup_charge numeric(12,2);
alter table users add column if not exists custom_monthly_charge numeric(12,2);
alter table users add column if not exists plan_note text;
alter table users add column if not exists plan_since timestamptz;
