const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const { q, migrate } = require('./lib/db');
const { TYPES } = require('./lib/presets');
const int = require('./lib/integrations');
const S = require('./lib/services');
const media = require('./lib/media');
const agent = require('./lib/agent');
const Site = require('./lib/settings');
const { log } = require('./lib/log');
const { auth } = require('./lib/authz');
const { httpErr, h, limit, esc, baseUrl } = require('./lib/web');
const { renderHome, sitemap, robots } = require('./lib/home');
const { runAutopilot, tick, startScheduler } = require('./lib/autopilot');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  if (!req.path.startsWith('/capture')) res.set('X-Frame-Options', 'DENY');
  next();
});

const biz = h(async (req, res, next) => {
  const { rows } = await q('select * from businesses where id=$1 and user_id=$2', [req.params.bid, req.user.id]);
  if (!rows[0]) throw httpErr(404, 'Business not found');
  req.biz = rows[0]; next();
});
// Users never see keys. They only see which platform tools are switched on.
const pub = async b => { const { integrations, ...rest } = b; return { ...rest, integrations: { elevenlabs_voice: (integrations || {}).elevenlabs_voice || '', ...(await int.flags()) } }; };
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
const lg = (req, action, detail, businessId) => log(action, { userId: req.user?.id, businessId: businessId ?? req.biz?.id, ip: req.ip, detail });

app.get('/healthz', (req, res) => res.send('ok'));

// ---------- auth + admin ----------
app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.get('/api/types', (req, res) => res.json(TYPES));
app.get('/api/me', auth, (req, res) => res.json({ id: req.user.id, email: req.user.email, name: req.user.name, role: req.user.role, avatar: req.user.avatar }));

// ---------- businesses ----------
app.get('/api/businesses', auth, h(async (req, res) => {
  const { rows } = await q('select * from businesses where user_id=$1 order by id', [req.user.id]);
  res.json(await Promise.all(rows.map(pub)));
}));
app.post('/api/businesses', auth, limit('newbiz', 20, 3600e3), h(async (req, res) => {
  const { type, name, website, city, phone, language, description } = req.body || {};
  if (!TYPES[type] || !(name || '').trim()) throw httpErr(400, 'Pick a business type and enter the business name');
  const { rows } = await q(`insert into businesses(user_id,type,name,slug,website,city,phone,language,description)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [req.user.id, type, name.trim().slice(0, 120), slugify(name), website || null, city || null, phone || null, language || 'Hinglish', description || null]);
  lg(req, 'business_created', { name: rows[0].name, type }, rows[0].id);
  res.json(await pub(await S.analyzeBusiness(rows[0])));
}));
app.get('/api/b/:bid', auth, biz, h(async (req, res) => res.json(await pub(req.biz))));
app.put('/api/b/:bid', auth, biz, h(async (req, res) => {
  const b = req.biz, d = req.body || {};
  const integ = { ...(b.integrations || {}) };
  if (typeof d.integrations?.elevenlabs_voice === 'string') integ.elevenlabs_voice = d.integrations.elevenlabs_voice.trim().slice(0, 60);
  const ap = d.autopilot ? { enabled: !!d.autopilot.enabled, hour: Math.min(23, Math.max(0, parseInt(d.autopilot.hour) || 9)) } : b.autopilot;
  const { rows } = await q(`update businesses set name=$2,website=$3,city=$4,phone=$5,language=$6,description=$7,autopilot=$8,integrations=$9 where id=$1 returning *`,
    [b.id, (d.name ?? b.name) || b.name, d.website ?? b.website, d.city ?? b.city, d.phone ?? b.phone, d.language ?? b.language, d.description ?? b.description, JSON.stringify(ap), JSON.stringify(integ)]);
  if (d.autopilot) lg(req, 'autopilot_settings', ap);
  res.json(await pub(rows[0]));
}));
app.post('/api/b/:bid/reanalyze', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => { lg(req, 'reanalyze'); res.json(await pub(await S.analyzeBusiness(req.biz))); }));
app.delete('/api/b/:bid', auth, biz, h(async (req, res) => { lg(req, 'business_deleted', { name: req.biz.name }); await q('delete from businesses where id=$1', [req.biz.id]); res.json({ ok: true }); }));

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
  lg(req, 'lead_added', { id: rows[0].id }); res.json(rows[0]);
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
app.post('/api/b/:bid/research', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => { lg(req, 'research_run', { topic: req.body?.topic }); res.json(await S.generateResearch(req.biz, (req.body?.topic || '').slice(0, 200))); }));
app.delete('/api/b/:bid/research/:id', auth, biz, h(async (req, res) => { await q('delete from research where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));

// ---------- marketing / content ----------
app.get('/api/b/:bid/content', auth, biz, h(async (req, res) =>
  res.json((await q('select * from content where business_id=$1 order by id desc limit 100', [req.biz.id])).rows)));
app.post('/api/b/:bid/content/generate', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => {
  lg(req, 'content_generate', { kind: req.body?.kind || 'short_video' });
  res.json(await S.generateContent(req.biz, (req.body?.idea || '').slice(0, 300), parseInt(req.body?.count) || 3, req.body?.kind));
}));
app.patch('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['draft', 'ready', 'scheduled', 'posted'].includes(d.status)) throw httpErr(400, 'Bad status');
  const { rows } = await q('update content set status=coalesce($3,status), scheduled_for=coalesce($4,scheduled_for) where id=$1 and business_id=$2 returning *',
    [req.params.id, req.biz.id, d.status || null, d.scheduled_for || null]);
  if (!rows[0]) throw httpErr(404, 'Not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => { await q('delete from content where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));
const getContent = async req => { const c = (await q('select * from content where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0]; if (!c) throw httpErr(404, 'Not found'); return c; };
app.get('/api/b/:bid/content/:id/voice', auth, biz, limit('voice', 30, 3600e3), h(async (req, res) => {
  const c = await getContent(req), s = c.script || {};
  const text = [s.hook, ...(s.scenes || []).map(x => x.voiceover), s.cta].filter(Boolean).join('. ');
  if (!text) throw httpErr(400, 'This item has no voiceover text');
  lg(req, 'voiceover'); res.set('Content-Type', 'audio/mpeg').send(await media.voice(req.biz, text));
}));
app.post('/api/b/:bid/content/:id/image', auth, biz, limit('img', 30, 3600e3), h(async (req, res) => {
  const c = await getContent(req); lg(req, 'image_generate'); res.json(await S.contentImage(req.biz, c, String(req.body?.prompt || '').slice(0, 600)));
}));
app.post('/api/b/:bid/content/:id/video', auth, biz, limit('vid', 10, 3600e3), h(async (req, res) => {
  const c = await getContent(req); lg(req, 'video_generate'); res.json(await S.contentVideoStart(req.biz, c, String(req.body?.prompt || '').slice(0, 600)));
}));
app.get('/api/b/:bid/content/:id/video/:rid', auth, biz, limit('vidpoll', 240, 3600e3), h(async (req, res) => res.json(await S.contentVideoPoll(req.biz, await getContent(req), req.params.rid))));

// ---------- orders & payments ----------
app.get('/api/b/:bid/orders', auth, biz, h(async (req, res) =>
  res.json((await q('select * from orders where business_id=$1 order by id desc limit 200', [req.biz.id])).rows)));
app.post('/api/b/:bid/orders', auth, biz, h(async (req, res) => {
  const d = req.body || {}, amt = Number(d.amount) || 0;
  if (amt < 0) throw httpErr(400, 'Amount cannot be negative');
  const { rows } = await q('insert into orders(business_id,customer_name,customer_phone,items,amount) values($1,$2,$3,$4,$5) returning *',
    [req.biz.id, d.customer_name || null, d.customer_phone || null, d.items || null, amt]);
  lg(req, 'order_added', { id: rows[0].id, amount: amt }); res.json(rows[0]);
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
  lg(req, 'paylink_created', { order: o.id }); res.json(await S.ensurePayLink(req.biz, o));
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
app.post('/api/b/:bid/autopilot/run', auth, biz, limit('ap', 10, 3600e3), h(async (req, res) => { lg(req, 'autopilot_run', { by: 'user' }); res.json(await runAutopilot(req.biz)); }));
// external scheduler hook (use on free Render plan, ping hourly): /api/cron/tick?key=CRON_SECRET
app.get('/api/cron/tick', h(async (req, res) => {
  if (!process.env.CRON_SECRET || req.query.key !== process.env.CRON_SECRET) throw httpErr(403, 'Forbidden');
  res.json({ ran: await tick() });
}));

// ---------- AI agent ----------
app.get('/api/b/:bid/agent', auth, biz, h(async (req, res) =>
  res.json((await q('select id,role,content,meta,created_at from agent_messages where business_id=$1 order by id desc limit 40', [req.biz.id])).rows.reverse())));
app.post('/api/b/:bid/agent', auth, biz, limit('agent', 60, 3600e3), h(async (req, res) => {
  const text = String(req.body?.message || '').trim().slice(0, 2000);
  if (!text) throw httpErr(400, 'Say something first');
  lg(req, 'agent_chat', { chars: text.length }); res.json(await agent.chat(req.biz, text));
}));
app.delete('/api/b/:bid/agent', auth, biz, h(async (req, res) => { await q('delete from agent_messages where business_id=$1', [req.biz.id]); res.json({ ok: true }); }));

// ---------- public lead capture ----------
app.post('/api/public/lead/:slug', cors(), limit('pl', 20, 3600e3), h(async (req, res) => {
  const b = (await q('select id from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) throw httpErr(404, 'Not found');
  const d = req.body || {};
  if (!d.name && !d.phone) throw httpErr(400, 'Name or phone required');
  await q('insert into leads(business_id,name,phone,email,source,notes) values($1,$2,$3,$4,$5,$6)',
    [b.id, String(d.name || '').slice(0, 100), String(d.phone || '').slice(0, 30), String(d.email || '').slice(0, 120), 'lead form', String(d.notes || '').slice(0, 500)]);
  log('lead_captured', { businessId: b.id, ip: req.ip, actor: 'visitor' });
  res.json({ ok: true });
}));
app.get('/capture/:slug', h(async (req, res) => {
  const b = (await q('select name,slug from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) return res.status(404).send('Not found');
  res.set('X-Robots-Tag', 'noindex').send(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(b.name)}</title>
<style>body{font:16px system-ui;background:#f3f5f7;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;padding:24px;border-radius:14px;width:min(92vw,380px);display:grid;gap:10px;box-shadow:0 1px 3px #0002}input,textarea,button{font:inherit;padding:11px;border:1px solid #cdd3da;border-radius:8px}button{background:#2f5bff;color:#fff;border:0;font-weight:600}h2{margin:0 0 4px}</style>
<form id=f><h2>${esc(b.name)}</h2><input name=name placeholder="Your name" required><input name=phone placeholder="Phone / WhatsApp" required><textarea name=notes placeholder="What do you need?" rows=3></textarea><button>Send</button><small id=m></small></form>
<script>f.onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/public/lead/${esc(b.slug)}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});m.textContent=r.ok?'Thanks! We will contact you soon.':'Something went wrong, try again.';if(r.ok)f.reset()}</script>`);
}));

// ---------- pages: SEO homepage, user app, admin panel ----------
app.get('/', h(async (req, res) => res.set('Cache-Control', 'public, max-age=60').send(await renderHome(req))));
app.get('/sitemap.xml', h(async (req, res) => res.type('application/xml').send(await sitemap(req))));
app.get('/robots.txt', h(async (req, res) => res.type('text/plain').send(await robots(req))));
const page = f => (req, res) => res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-cache' }).sendFile(path.join(__dirname, 'public', f));
app.get(['/app', '/app/*'], page('app.html'));
app.get(['/admin', '/admin/*'], page('admin.html'));
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: '5m' }));
app.use((req, res) => req.path.startsWith('/api') ? res.status(404).json({ error: 'Not found' }) : res.status(404).set('Content-Type', 'text/html').send('<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Not found</title><body style="font:16px system-ui;display:grid;place-items:center;min-height:90vh"><div style="text-align:center"><h1>Page not found</h1><a href="/">Back to home</a></div>'));

// First admin: ADMIN_EMAIL (+ ADMIN_PASSWORD) from the environment. Google sign-in with ADMIN_EMAIL also becomes admin.
async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase(), pw = process.env.ADMIN_PASSWORD;
  if (!email) return console.warn('ADMIN_EMAIL is not set - nobody can open /admin until you set it.');
  const u = (await q('select id,password_hash from users where email=$1', [email])).rows[0];
  if (u) { await q("update users set role='admin' where id=$1", [u.id]); if (pw && !u.password_hash) await q('update users set password_hash=$2 where id=$1', [u.id, await bcrypt.hash(pw, 10)]); }
  else if (pw) { await q("insert into users(email,password_hash,name,role) values($1,$2,'Admin','admin')", [email, await bcrypt.hash(pw, 10)]); console.log('Admin user created:', email); }
}

const port = process.env.PORT || 3000;
migrate().then(seedAdmin).then(() => {
  startScheduler();
  app.listen(port, () => console.log('Upness.ai running on :' + port));
}).catch(e => { console.error('Startup failed:', e.message); process.exit(1); });
