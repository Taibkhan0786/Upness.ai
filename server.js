const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const c = require('crypto');
const { q, migrate } = require('./lib/db');
const { TYPES } = require('./lib/presets');
const settings = require('./lib/settings');
const { log } = require('./lib/logger');
const int = require('./lib/integrations');
const S = require('./lib/services');
const P = require('./lib/providers');
const { runAutopilot, tick, startScheduler } = require('./lib/autopilot');
const { renderHome } = require('./lib/homepage');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) console.warn('Set JWT_SECRET in production!');

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(e => {
  console.error(e.message);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
});
const hits = new Map();
const limit = (key, max, ms) => (req, res, next) => {
  const k = key + req.ip, now = Date.now(), a = (hits.get(k) || []).filter(t => now - t < ms);
  if (a.length >= max) return res.status(429).json({ error: 'Too many requests. Try later.' });
  a.push(now); hits.set(k, a); next();
};
const sign = u => jwt.sign({ id: u.id, email: u.email, role: u.role || 'user' }, SECRET, { expiresIn: '30d' });

// verify token, then re-load role + active status from the DB so admins can
// promote/demote/suspend users and old tokens follow immediately.
const auth = h(async (req, res, next) => {
  try {
    const t = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET);
    const { rows } = await q('select id,email,name,role,active,avatar from users where id=$1', [t.id]);
    if (!rows[0]) throw httpErr(401, 'Please log in');
    if (!rows[0].active) throw httpErr(403, 'Your account is suspended. Contact the site admin.');
    req.user = rows[0];
    next();
  } catch (e) { res.status(e.status || 401).json({ error: e.status ? e.message : 'Please log in' }); }
});
const admin = [auth, (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required' })];
const biz = h(async (req, res, next) => {
  const { rows } = await q('select * from businesses where id=$1 and user_id=$2', [req.params.bid, req.user.id]);
  if (!rows[0]) throw httpErr(404, 'Business not found');
  req.biz = rows[0]; next();
});
// no secrets ever leave the server via business payloads
const pub = b => { const i = { ...(b.integrations || {}) }; delete i.razorpay_key_secret; delete i.elevenlabs_key; delete i.serper_key; return { ...b, integrations: i }; };
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
const ip = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || '';
const ADMIN_EMAILS = () => (process.env.ADMIN_EMAIL || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
// bootstrap rule for NEW accounts: emails in ADMIN_EMAIL are always admin;
// otherwise the very first user of a fresh install becomes the admin.
async function nextRole(email) {
  if (ADMIN_EMAILS().includes(String(email).toLowerCase())) return 'admin';
  const { rows } = await q("select 1 from users where role='admin' limit 1");
  return rows.length ? 'user' : 'admin';
}
// for EXISTING accounts (login): only ADMIN_EMAIL can elevate, never demote.
const envRole = (cur, email) => ADMIN_EMAILS().includes(String(email).toLowerCase()) ? 'admin' : cur;

// Boot-time admin seeding: set ADMIN_EMAIL + ADMIN_PASSWORD together and a
// ready-to-use admin account is created automatically - no signup needed, so
// you always control the admin even on a public fresh install where a
// stranger might sign up first. While ADMIN_PASSWORD stays set, that password
// is enforced on every boot (forgot password? just change the env var).
async function ensureSeedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').split(',')[0].trim().toLowerCase();
  const pass = process.env.ADMIN_PASSWORD || '';
  if (!email) return;
  if (pass.length < 6) return console.warn('ADMIN_PASSWORD is set but shorter than 6 chars - admin seed skipped');
  await q(`insert into users(email,password_hash,name,role,provider)
    values($1,$2,'Site Admin','admin','password')
    on conflict(email) do update set role='admin', password_hash=$2`,
    [email, await bcrypt.hash(pass, 10)]);
  console.log('Admin account ready: ' + email + ' (log in at /admin/login)');
}
const cookie = (req, name) => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.split('=')[1];

app.get('/healthz', (req, res) => res.send('ok'));

// ---------- auth ----------
app.post('/api/auth/register', limit('reg', 10, 3600e3), h(async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 6) throw httpErr(400, 'Valid email and password (6+ characters) required');
  try {
    const role = await nextRole(email);
    const { rows } = await q('insert into users(email,password_hash,name,role,provider,last_login) values($1,$2,$3,$4,$5,now()) returning id,email,name,role',
      [email.toLowerCase(), await bcrypt.hash(password, 10), name || '', role, 'password']);
    log({ userId: rows[0].id, actor: rows[0].email, action: 'register', details: { role }, ip: ip(req) });
    res.json({ token: sign(rows[0]), user: rows[0] });
  } catch (e) { if (e.code === '23505') throw httpErr(409, 'Email already registered'); throw e; }
}));
app.post('/api/auth/login', limit('login', 20, 900e3), h(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await q('select * from users where email=$1', [(email || '').toLowerCase()]);
  if (!rows[0] || !rows[0].password_hash || !(await bcrypt.compare(password || '', rows[0].password_hash))) throw httpErr(401, 'Wrong email or password');
  if (!rows[0].active) throw httpErr(403, 'Your account is suspended. Contact the site admin.');
  const role = envRole(rows[0].role, rows[0].email);
  await q('update users set last_login=now() where id=$1', [rows[0].id]);
  const user = { id: rows[0].id, email: rows[0].email, name: rows[0].name, role, avatar: rows[0].avatar };
  log({ userId: user.id, actor: user.email, action: 'login', ip: ip(req) });
  res.json({ token: sign(user), user });
}));

// ---------- dedicated admin login (separate route for the admin console) ----------
// POST /api/auth/admin-login: ONLY accounts with the admin role can pass.
// Non-admins get the same generic error as a wrong password, so this endpoint
// cannot be used to enumerate accounts. Stricter rate limit than user login.
app.post('/api/auth/admin-login', limit('adminlogin', 5, 900e3), h(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await q('select * from users where email=$1', [(email || '').toLowerCase()]);
  const ok = rows[0] && rows[0].password_hash && await bcrypt.compare(password || '', rows[0].password_hash);
  const role = ok ? envRole(rows[0].role, rows[0].email) : null;
  if (!ok || role !== 'admin') throw httpErr(401, 'Invalid admin credentials');
  if (!rows[0].active) throw httpErr(403, 'Your account is suspended.');
  await q('update users set last_login=now() where id=$1', [rows[0].id]);
  const user = { id: rows[0].id, email: rows[0].email, name: rows[0].name, role, avatar: rows[0].avatar };
  log({ userId: user.id, actor: user.email, action: 'admin_login', ip: ip(req) });
  res.json({ token: sign(user), user });
}));

// ---------- Google OAuth 2.0 (credentials configured by the ADMIN in the admin panel) ----------
app.get('/api/auth/google', h(async (req, res) => {
  const keys = await settings.getKeys();
  if (!keys.google_client_id || !keys.google_client_secret) throw httpErr(400, 'Google sign-in is not configured. Ask the site admin to add Google OAuth credentials in Admin → AI & APIs.');
  const state = c.randomBytes(16).toString('hex');
  const redirect_uri = `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
  res.setHeader('Set-Cookie', `g_state=${state}; HttpOnly; Max-Age=600; Path=/; SameSite=Lax`);
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', keys.google_client_id);
  u.searchParams.set('redirect_uri', redirect_uri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('state', state);
  u.searchParams.set('prompt', 'select_account');
  res.redirect(302, u.toString());
}));
app.get('/api/auth/google/callback', h(async (req, res) => {
  const { code, state } = req.query;
  if (cookie(req, 'g_state') !== state) throw httpErr(400, 'Login session expired. Please try again.');
  const keys = await settings.getKeys();
  if (!keys.google_client_id || !keys.google_client_secret) throw httpErr(400, 'Google sign-in is not configured.');
  const redirect_uri = `${req.protocol}://${req.get('host')}/api/auth/google/callback`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: keys.google_client_id, client_secret: keys.google_client_secret, redirect_uri, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(15000)
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) throw httpErr(400, 'Google login failed: ' + (tokens.error_description || tokenRes.statusText));
  const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: 'Bearer ' + tokens.access_token }, signal: AbortSignal.timeout(15000)
  });
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok || !info.email) throw httpErr(400, 'Could not read your Google profile');
  const email = info.email.toLowerCase();

  let { rows } = await q('select * from users where email=$1', [email]);
  let user = rows[0];
  if (!user) {
    const role = await nextRole(email);
    user = (await q(`insert into users(email,name,role,provider,google_id,avatar,last_login)
      values($1,$2,$3,'google',$4,$5,now()) returning *`,
      [email, info.name || email.split('@')[0], role, info.sub, info.picture || null])).rows[0];
  } else {
    if (!user.active) throw httpErr(403, 'Your account is suspended. Contact the site admin.');
    const role = envRole(user.role, user.email);
    user = (await q('update users set google_id=$2, avatar=coalesce($3,avatar), role=$4, last_login=now() where id=$1 returning *',
      [user.id, info.sub, info.picture || null, role])).rows[0];
  }
  log({ userId: user.id, actor: user.email, action: 'google_login', details: { name: user.name }, ip: ip(req) });
  res.setHeader('Set-Cookie', 'g_state=; HttpOnly; Max-Age=0; Path=/');
  res.redirect(302, `/app?gt=${sign(user)}`);
}));

app.get('/api/me', auth, h(async (req, res) => res.json(req.user)));
app.get('/api/types', (req, res) => res.json(TYPES));
// public, non-sensitive config for the frontend
app.get('/api/config', h(async (req, res) => {
  const [hp, st] = await Promise.all([settings.getHomepage(), settings.getStatus()]);
  res.json({ siteName: hp.siteName, google: st.google, capabilities: st });
}));

// ---------- businesses ----------
app.get('/api/businesses', auth, h(async (req, res) => {
  const { rows } = await q('select * from businesses where user_id=$1 order by id', [req.user.id]);
  res.json(rows.map(pub));
}));
app.post('/api/businesses', auth, h(async (req, res) => {
  const { type, name, website, city, phone, language, description } = req.body || {};
  if (!TYPES[type] || !(name || '').trim()) throw httpErr(400, 'Pick a business type and enter the business name');
  const { rows } = await q(`insert into businesses(user_id,type,name,slug,website,city,phone,language,description)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [req.user.id, type, name.trim(), slugify(name), website || null, city || null, phone || null, language || 'Hinglish', description || null]);
  log({ userId: req.user.id, businessId: rows[0].id, actor: req.user.email, action: 'business_create', details: { name: rows[0].name, type }, ip: ip(req) });
  res.json(pub(await S.analyzeBusiness(rows[0])));
}));
app.get('/api/b/:bid', auth, biz, (req, res) => res.json(pub(req.biz)));
app.put('/api/b/:bid', auth, biz, h(async (req, res) => {
  const b = req.biz, d = req.body || {};
  // NOTE: integrations/API keys are deliberately NOT user-editable any more -
  // they are managed centrally by the site admin.
  const ap = d.autopilot ? { enabled: !!d.autopilot.enabled, hour: Math.min(23, Math.max(0, parseInt(d.autopilot.hour) || 9)) } : b.autopilot;
  const { rows } = await q(`update businesses set name=$2,website=$3,city=$4,phone=$5,language=$6,description=$7,autopilot=$8 where id=$1 returning *`,
    [b.id, (d.name ?? b.name) || b.name, d.website ?? b.website, d.city ?? b.city, d.phone ?? b.phone, d.language ?? b.language, d.description ?? b.description, JSON.stringify(ap)]);
  log({ userId: req.user.id, businessId: b.id, actor: req.user.email, action: 'business_update', ip: ip(req) });
  res.json(pub(rows[0]));
}));
app.post('/api/b/:bid/reanalyze', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => res.json(pub(await S.analyzeBusiness(req.biz)))));
app.delete('/api/b/:bid', auth, biz, h(async (req, res) => {
  await q('delete from businesses where id=$1', [req.biz.id]);
  log({ userId: req.user.id, actor: req.user.email, action: 'business_delete', details: { name: req.biz.name }, ip: ip(req) });
  res.json({ ok: true });
}));

app.get('/api/b/:bid/overview', auth, biz, h(async (req, res) => {
  const id = req.biz.id;
  const [l, o, c, a, r] = await Promise.all([
    q("select count(*)::int total, count(*) filter (where status='new')::int fresh, count(*) filter (where status='won')::int won from leads where business_id=$1", [id]),
    q("select count(*)::int total, coalesce(sum(amount) filter (where payment_status='paid'),0)::float revenue, count(*) filter (where status='pending')::int pending from orders where business_id=$1", [id]),
    q("select count(*)::int total, count(*) filter (where status='ready')::int ready from content where business_id=$1", [id]),
    q('select distinct on (platform) platform, followers from audience where business_id=$1 order by platform, id desc', [id]),
    q('select * from autopilot_runs where business_id=$1 order by id desc limit 1', [id])
  ]);
  res.json({ leads: l.rows[0], orders: o.rows[0], content: c.rows[0], followers: a.rows, lastRun: r.rows[0] || null });
}));

// ---------- leads ----------
app.get('/api/b/:bid/leads', auth, biz, h(async (req, res) =>
  res.json((await q('select * from leads where business_id=$1 order by id desc limit 300', [req.biz.id])).rows)));
app.post('/api/b/:bid/leads', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (!d.name && !d.phone && !d.email) throw httpErr(400, 'Enter a name, phone or email');
  const { rows } = await q('insert into leads(business_id,name,phone,email,source,notes) values($1,$2,$3,$4,$5,$6) returning *',
    [req.biz.id, d.name || null, d.phone || null, d.email || null, d.source || 'manual', d.notes || null]);
  log({ userId: req.user.id, businessId: req.biz.id, actor: req.user.email, action: 'lead_add', details: { source: d.source || 'manual' }, ip: ip(req) });
  res.json(rows[0]);
}));
app.patch('/api/b/:bid/leads/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['new', 'contacted', 'qualified', 'won', 'lost'].includes(d.status)) throw httpErr(400, 'Bad status');
  const { rows } = await q('update leads set status=coalesce($3,status), notes=coalesce($4,notes) where id=$1 and business_id=$2 returning *',
    [req.params.id, req.biz.id, d.status || null, d.notes ?? null]);
  if (!rows[0]) throw httpErr(404, 'Lead not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/leads/:id', auth, biz, h(async (req, res) => { await q('delete from leads where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));
app.post('/api/b/:bid/leads/:id/ai', auth, biz, limit('ai', 60, 3600e3), h(async (req, res) => {
  const l = (await q('select * from leads where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
  if (!l) throw httpErr(404, 'Lead not found'); res.json(await S.scoreLead(req.biz, l));
}));

// ---------- research ----------
app.get('/api/b/:bid/research', auth, biz, h(async (req, res) =>
  res.json((await q('select * from research where business_id=$1 order by id desc limit 40', [req.biz.id])).rows)));
app.post('/api/b/:bid/research', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => {
  const r = await S.generateResearch(req.biz, (req.body?.topic || '').slice(0, 200));
  log({ userId: req.user.id, businessId: req.biz.id, actor: req.user.email, action: 'research_run', details: { title: r.title }, ip: ip(req) });
  res.json(r);
}));
app.delete('/api/b/:bid/research/:id', auth, biz, h(async (req, res) => { await q('delete from research where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));

// ---------- marketing / content ----------
app.get('/api/b/:bid/content', auth, biz, h(async (req, res) =>
  res.json((await q('select * from content where business_id=$1 order by id desc limit 100', [req.biz.id])).rows)));
app.post('/api/b/:bid/content/generate', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => {
  const out = await S.generateContent(req.biz, (req.body?.idea || '').slice(0, 300), parseInt(req.body?.count) || 3);
  log({ userId: req.user.id, businessId: req.biz.id, actor: req.user.email, action: 'content_generate', details: { count: out.length }, ip: ip(req) });
  res.json(out);
}));
app.patch('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['draft', 'ready', 'scheduled', 'posted'].includes(d.status)) throw httpErr(400, 'Bad status');
  const { rows } = await q('update content set status=coalesce($3,status), scheduled_for=coalesce($4,scheduled_for) where id=$1 and business_id=$2 returning *',
    [req.params.id, req.biz.id, d.status || null, d.scheduled_for || null]);
  if (!rows[0]) throw httpErr(404, 'Not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => { await q('delete from content where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));
app.get('/api/b/:bid/content/:id/voice', auth, biz, limit('voice', 30, 3600e3), h(async (req, res) => {
  const cRow = (await q('select * from content where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
  if (!cRow) throw httpErr(404, 'Not found');
  const s = cRow.script || {};
  const text = [s.hook, ...(s.scenes || []).map(x => x.voiceover), s.cta].filter(Boolean).join('. ');
  res.set('Content-Type', 'audio/mpeg').send(await int.voice(req.biz, text));
}));
// AI cover image for a script (fal.ai, admin-configured)
app.post('/api/b/:bid/content/:id/visual', auth, biz, limit('img', 30, 3600e3), h(async (req, res) => {
  const cRow = (await q('select * from content where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
  if (!cRow) throw httpErr(404, 'Not found');
  const row = await S.generateCover(req.biz, cRow);
  log({ userId: req.user.id, businessId: req.biz.id, actor: req.user.email, action: 'cover_generate', details: { contentId: row.id }, ip: ip(req) });
  res.json(row);
}));

// ---------- orders & payments ----------
app.get('/api/b/:bid/orders', auth, biz, h(async (req, res) =>
  res.json((await q('select * from orders where business_id=$1 order by id desc limit 200', [req.biz.id])).rows)));
app.post('/api/b/:bid/orders', auth, biz, h(async (req, res) => {
  const d = req.body || {}, amt = Number(d.amount) || 0;
  if (amt < 0) throw httpErr(400, 'Amount cannot be negative');
  const { rows } = await q('insert into orders(business_id,customer_name,customer_phone,items,amount) values($1,$2,$3,$4,$5) returning *',
    [req.biz.id, d.customer_name || null, d.customer_phone || null, d.items || null, amt]);
  log({ userId: req.user.id, businessId: req.biz.id, actor: req.user.email, action: 'order_add', details: { amount: amt }, ip: ip(req) });
  res.json(rows[0]);
}));
app.patch('/api/b/:bid/orders/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['pending', 'confirmed', 'completed', 'cancelled'].includes(d.status)) throw httpErr(400, 'Bad status');
  if (d.payment_status && !['unpaid', 'paid', 'refunded'].includes(d.payment_status)) throw httpErr(400, 'Bad payment status');
  const { rows } = await q('update orders set status=coalesce($3,status), payment_status=coalesce($4,payment_status) where id=$1 and business_id=$2 returning *',
    [req.params.id, req.biz.id, d.status || null, d.payment_status || null]);
  if (!rows[0]) throw httpErr(404, 'Order not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/orders/:id', auth, biz, h(async (req, res) => { await q('delete from orders where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));
app.post('/api/b/:bid/orders/:id/paylink', auth, biz, h(async (req, res) => {
  const o = (await q('select * from orders where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
  if (!o) throw httpErr(404, 'Order not found');
  if (!(Number(o.amount) > 0)) throw httpErr(400, 'Set an amount first');
  res.json(await S.ensurePayLink(req.biz, o));
}));

// ---------- audience ----------
app.get('/api/b/:bid/audience', auth, biz, h(async (req, res) => {
  const snaps = (await q('select * from audience where business_id=$1 order by id desc limit 60', [req.biz.id])).rows;
  const plan = (await q("select * from research where business_id=$1 and kind='growth_plan' order by id desc limit 1", [req.biz.id])).rows[0] || null;
  res.json({ snaps, plan });
}));
app.post('/api/b/:bid/audience', auth, biz, h(async (req, res) => {
  const d = req.body || {}, n = parseInt(d.followers);
  if (!d.platform || !(n >= 0)) throw httpErr(400, 'Platform and follower count required');
  res.json((await q('insert into audience(business_id,platform,followers) values($1,$2,$3) returning *', [req.biz.id, d.platform.slice(0, 40), n])).rows[0]);
}));
app.post('/api/b/:bid/audience/plan', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => res.json(await S.growthPlan(req.biz))));

// ---------- autopilot ----------
app.get('/api/b/:bid/autopilot', auth, biz, h(async (req, res) =>
  res.json({ settings: req.biz.autopilot, runs: (await q('select * from autopilot_runs where business_id=$1 order by id desc limit 15', [req.biz.id])).rows })));
app.post('/api/b/:bid/autopilot/run', auth, biz, limit('ap', 10, 3600e3), h(async (req, res) => res.json(await runAutopilot(req.biz))));
// external scheduler hook (use on free Render plan, ping hourly): /api/cron/tick?key=CRON_SECRET
app.get('/api/cron/tick', h(async (req, res) => {
  if (!process.env.CRON_SECRET || req.query.key !== process.env.CRON_SECRET) throw httpErr(403, 'Forbidden');
  res.json({ ran: await tick() });
}));

// ---------- public lead capture ----------
app.post('/api/public/lead/:slug', cors(), limit('pl', 20, 3600e3), h(async (req, res) => {
  const b = (await q('select id from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) throw httpErr(404, 'Not found');
  const d = req.body || {};
  if (!d.name && !d.phone) throw httpErr(400, 'Name or phone required');
  await q('insert into leads(business_id,name,phone,email,source,notes) values($1,$2,$3,$4,$5,$6)',
    [b.id, String(d.name || '').slice(0, 100), String(d.phone || '').slice(0, 30), String(d.email || '').slice(0, 120), 'lead form', String(d.notes || '').slice(0, 500)]);
  res.json({ ok: true });
}));
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
app.get('/capture/:slug', h(async (req, res) => {
  const b = (await q('select name,slug from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) return res.status(404).send('Not found');
  res.send(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(b.name)}</title>
<style>body{font:16px system-ui;background:#f3f5f7;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;padding:24px;border-radius:14px;width:min(92vw,380px);display:grid;gap:10px;box-shadow:0 1px 3px #0002}input,textarea,button{font:inherit;padding:11px;border:1px solid #cdd3da;border-radius:8px}button{background:#2f5bff;color:#fff;border:0;font-weight:600}h2{margin:0 0 4px}</style>
<form id=f><h2>${esc(b.name)}</h2><input name=name placeholder="Your name" required><input name=phone placeholder="Phone / WhatsApp" required><textarea name=notes placeholder="What do you need?" rows=3></textarea><button>Send</button><small id=m></small></form>
<script>f.onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/public/lead/${esc(b.slug)}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});m.textContent=r.ok?'Thanks! We will contact you soon.':'Something went wrong, try again.';if(r.ok)f.reset()}</script>`);
}));

// ---------- ADMIN PANEL ----------
// site-wide monitoring, users/clients, activity logs, homepage customizer and
// all API credentials + per-section AI model routing live here.
app.get('/api/admin/stats', admin, h(async (req, res) => {
  const t0 = Date.now();
  const [u, b, l, o, c, r, au, ru, series, recent, status] = await Promise.all([
    q("select count(*)::int total, count(*) filter (where role='admin')::int admins, count(*) filter (where created_at > now()-interval '24 hours')::int new24 from users"),
    q("select count(*)::int total, count(*) filter (where (autopilot->>'enabled')='true')::int auto from businesses"),
    q("select count(*)::int total, count(*) filter (where created_at > now()-interval '24 hours')::int d24 from leads"),
    q("select count(*)::int total, coalesce(sum(amount) filter (where payment_status='paid'),0)::float revenue from orders"),
    q('select count(*)::int total from content'),
    q('select count(*)::int total from research'),
    q("select count(*)::int total, count(*) filter (where created_at > now()-interval '24 hours')::int d24, count(*) filter (where ok and created_at > now()-interval '24 hours')::int ok24 from api_usage"),
    q("select count(*) filter (where started_at > now()-interval '24 hours')::int d24, max(started_at) last from autopilot_runs"),
    q(`select d::date as day,
        (select count(*)::int from users u where u.created_at::date=d) users,
        (select count(*)::int from leads l where l.created_at::date=d) leads
      from generate_series(current_date - interval '13 days', current_date, interval '1 day') d`),
    q(`select a.*, u.email from activity_logs a left join users u on u.id=a.user_id order by a.id desc limit 12`),
    settings.getStatus()
  ]);
  res.json({
    users: u.rows[0], businesses: b.rows[0], leads: l.rows[0], orders: o.rows[0],
    content: c.rows[0].total, research: r.rows[0].total, ai: au.rows[0], runs: ru.rows[0],
    series: series.rows, recent: recent.rows, providers: status,
    system: { uptime: Math.round(process.uptime()), rss: Math.round(process.memoryUsage().rss / 1e6), node: process.version, dbMs: Date.now() - t0 }
  });
}));

app.get('/api/admin/users', admin, h(async (req, res) => {
  const { rows } = await q(`select u.id,u.email,u.name,u.role,u.provider,u.active,u.avatar,u.created_at,u.last_login,
    (select count(*)::int from businesses b where b.user_id=u.id) businesses
    from users u order by u.id desc limit 500`);
  res.json(rows);
}));
app.patch('/api/admin/users/:id', admin, h(async (req, res) => {
  const d = req.body || {}, id = parseInt(req.params.id);
  if (id === req.user.id && d.role === 'user') throw httpErr(400, 'You cannot remove your own admin role');
  if (d.role === 'user') {
    const { rows } = await q("select count(*)::int n from users where role='admin' and id<>$1", [id]);
    if (rows[0].n < 1) throw httpErr(400, 'Cannot demote the last admin');
  }
  const sets = [];
  if (['user', 'admin'].includes(d.role)) sets.push(['role', d.role]);
  if (typeof d.active === 'boolean') sets.push(['active', d.active]);
  if (!sets.length) throw httpErr(400, 'Nothing to update');
  const { rows } = await q(`update users set ${sets.map(([c], i) => `${c}=$${i + 2}`).join(',')} where id=$1 returning id,email,name,role,active`, [id, ...sets.map(([, v]) => v)]);
  if (!rows[0]) throw httpErr(404, 'User not found');
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_user_update', details: { target: id, ...d }, ip: ip(req) });
  res.json(rows[0]);
}));
app.delete('/api/admin/users/:id', admin, h(async (req, res) => {
  const id = parseInt(req.params.id);
  if (id === req.user.id) throw httpErr(400, 'You cannot delete your own account');
  await q('delete from users where id=$1', [id]);
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_user_delete', details: { target: id }, ip: ip(req) });
  res.json({ ok: true });
}));

app.get('/api/admin/businesses', admin, h(async (req, res) => {
  const { rows } = await q(`select b.id,b.name,b.type,b.city,b.slug,b.autopilot,b.created_at,u.email owner,
    (select count(*)::int from leads l where l.business_id=b.id) leads,
    (select count(*)::int from orders o where o.business_id=b.id) orders,
    (select coalesce(sum(amount),0)::float from orders o where o.business_id=b.id and o.payment_status='paid') revenue
    from businesses b join users u on u.id=b.user_id order by b.id desc limit 500`);
  res.json(rows);
}));
app.delete('/api/admin/businesses/:id', admin, h(async (req, res) => {
  await q('delete from businesses where id=$1', [req.params.id]);
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_business_delete', details: { target: req.params.id }, ip: ip(req) });
  res.json({ ok: true });
}));
app.post('/api/admin/businesses/:id/autopilot', admin, h(async (req, res) => {
  const b = (await q('select * from businesses where id=$1', [req.params.id])).rows[0];
  if (!b) throw httpErr(404, 'Business not found');
  const out = await runAutopilot(b);
  log({ userId: req.user.id, businessId: b.id, actor: req.user.email, action: 'admin_autopilot_run', details: { business: b.name }, ip: ip(req) });
  res.json(out);
}));

app.get('/api/admin/logs', admin, h(async (req, res) => {
  const { action = '', email = '', limit = 100 } = req.query;
  const lim = Math.min(parseInt(limit) || 100, 500);
  const cond = [], params = [];
  if (action) { params.push(action + '%'); cond.push(`a.action like $${params.length}`); }
  if (email) { params.push(email.toLowerCase()); cond.push(`a.user_id in (select id from users where email=$${params.length})`); }
  const where = cond.length ? 'where ' + cond.join(' and ') : '';
  params.push(lim);
  const { rows } = await q(`select a.*, u.email from activity_logs a left join users u on u.id=a.user_id
    ${where} order by a.id desc limit $${params.length}`, params);
  res.json(rows);
}));
app.get('/api/admin/usage', admin, h(async (req, res) => {
  const [agg, recent] = await Promise.all([
    q(`select section, provider, count(*)::int calls, count(*) filter (where ok)::int ok, round(avg(ms))::int avg_ms
      from api_usage group by section, provider order by calls desc`),
    q('select a.*, b.email from (select * from api_usage order by id desc limit 40) a left join users b on b.id=a.user_id')
  ]);
  res.json({ bySection: agg.rows, recent: recent.rows });
}));

// API credentials - ONLY editable here, never from the user side.
app.get('/api/admin/keys', admin, h(async (req, res) => res.json(await settings.getKeysMasked())));
app.put('/api/admin/keys', admin, h(async (req, res) => {
  await settings.setKeys(req.body || {});
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_keys_update', details: { fields: Object.keys(req.body || {}) }, ip: ip(req) });
  res.json(await settings.getKeysMasked());
}));
// per-section AI model routing (OpenRouter / Gemini / Anthropic)
app.get('/api/admin/routing', admin, h(async (req, res) => res.json(await settings.getRouting())));
app.put('/api/admin/routing', admin, h(async (req, res) => {
  await settings.setRouting(req.body || {});
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_routing_update', ip: ip(req) });
  res.json(await settings.getRouting());
}));
app.post('/api/admin/test/:provider', admin, limit('test', 20, 3600e3), h(async (req, res) => {
  const keys = await settings.getKeys();
  try { res.json({ ok: true, detail: await P.testProvider(req.params.provider, keys) }); }
  catch (e) { res.json({ ok: false, detail: e.message.slice(0, 200) }); }
}));

// homepage + SEO customizer
app.get('/api/admin/homepage', admin, h(async (req, res) => res.json(await settings.getHomepage())));
app.put('/api/admin/homepage', admin, h(async (req, res) => {
  await settings.setHomepage(req.body || {});
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_homepage_update', ip: ip(req) });
  res.json(await settings.getHomepage());
}));
app.post('/api/admin/homepage/reset', admin, h(async (req, res) => {
  await settings.resetHomepage();
  log({ userId: req.user.id, actor: req.user.email, action: 'admin_homepage_reset', ip: ip(req) });
  res.json(await settings.getHomepage());
}));

// ---------- public site: SEO homepage, sitemap, robots, favicon ----------
const origin = req => `${req.protocol}://${req.get('host')}`;
app.get('/', h(async (req, res) => {
  const hp = await settings.getHomepage();
  res.set('Content-Type', 'text/html; charset=utf-8').send(renderHome(hp, origin(req)));
}));
app.get('/app', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));
// dedicated admin routes: /admin/login (standalone login) and /admin (console)
app.get('/admin/login', (req, res) => res.sendFile(path.join(__dirname, 'public/admin-login.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public/admin.html')));
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\n\nSitemap: ${origin(req)}/sitemap.xml\n`));
app.get('/sitemap.xml', h(async (req, res) => {
  const o = origin(req);
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${esc(o)}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
<url><loc>${esc(o)}/app</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
</urlset>`);
}));
app.get('/favicon.svg', (req, res) => res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2d5bff"/><path d="M18 44 32 18l14 26h-8l-6-11-6 11z" fill="#fff"/></svg>`));

// ---------- static ----------
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => req.path.startsWith('/api') ? res.status(404).json({ error: 'Not found' }) : res.sendFile(path.join(__dirname, 'public/index.html')));

const port = process.env.PORT || 3000;
migrate()
  // admin seeding is best-effort: a seeding problem must never kill a deploy
  .then(() => ensureSeedAdmin().catch(e => console.error('Admin seed skipped:', e.message)))
  .then(() => settings.importLegacyEnvKeys())
  .then(() => {
    startScheduler();
    app.listen(port, () => console.log('Upness.ai running on :' + port));
  }).catch(e => { console.error('DB migration failed:', e.message); process.exit(1); });
