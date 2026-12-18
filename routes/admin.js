// Admin API. Everything here is behind auth + adminOnly (role is checked in the DB on every request).
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { q } = require('../lib/db');
const S = require('../lib/settings');
const llm = require('../lib/llm');
const media = require('../lib/media');
const svc = require('../lib/services');
const int = require('../lib/integrations');
const { runAutopilot } = require('../lib/autopilot');
const { log } = require('../lib/log');
const { auth, adminOnly, forget } = require('../lib/authz');
const { httpErr, h, limit } = require('../lib/web');
const { redirectUri } = require('./auth');

const r = express.Router();
r.use(auth, adminOnly);
const alog = (req, action, detail, extra = {}) => log(action, { userId: req.user.id, actor: 'admin', ip: req.ip, detail, ...extra });
const page = req => { const p = Math.max(1, parseInt(req.query.page) || 1), size = Math.min(100, parseInt(req.query.size) || 25); return { p, size, off: (p - 1) * size }; };
const like = s => '%' + String(s || '').replace(/[%_\\]/g, m => '\\' + m) + '%';

// ---------- overview ----------
r.get('/stats', h(async (req, res) => {
  const one = async (sql, p) => (await q(sql, p)).rows[0];
  const [u, b, l, o, c, runs, ai, signups, leadsSeries, aiBySection, recent, errors] = await Promise.all([
    one(`select count(*)::int total, count(*) filter (where created_at>now()-interval '7 days')::int new7, count(*) filter (where created_at>now()-interval '30 days')::int new30,
      count(*) filter (where last_login_at>now()-interval '7 days')::int active7, count(*) filter (where status<>'active')::int suspended, count(*) filter (where role='admin')::int admins,
      count(*) filter (where google_id is not null)::int google from users`),
    one(`select count(*)::int total, count(*) filter (where (autopilot->>'enabled')='true')::int autopilot from businesses`),
    one(`select count(*)::int total, count(*) filter (where created_at>now()-interval '7 days')::int new7 from leads`),
    one(`select count(*)::int total, coalesce(sum(amount) filter (where payment_status='paid'),0)::float revenue from orders`),
    one(`select count(*)::int total from content`),
    one(`select count(*)::int total, count(*) filter (where status<>'done' and status<>'running')::int bad from autopilot_runs where started_at>now()-interval '7 days'`),
    one(`select count(*)::int calls, count(*) filter (where not ok)::int failed, coalesce(sum(tokens_in),0)::int tin, coalesce(sum(tokens_out),0)::int tout from ai_usage where created_at>now()-interval '7 days'`),
    q(`select to_char(d,'DD Mon') label, count(u.id)::int v from generate_series(current_date-29,current_date,'1 day') d left join users u on u.created_at::date=d::date group by d order by d`),
    q(`select to_char(d,'DD Mon') label, count(x.id)::int v from generate_series(current_date-29,current_date,'1 day') d left join leads x on x.created_at::date=d::date group by d order by d`),
    q(`select section, count(*)::int calls, count(*) filter (where not ok)::int failed, coalesce(avg(ms),0)::int avg_ms, coalesce(sum(tokens_in+tokens_out),0)::int tokens
       from ai_usage where created_at>now()-interval '7 days' group by section order by calls desc`),
    q(`select a.id,a.action,a.actor,a.detail,a.created_at,u.email from activity_logs a left join users u on u.id=a.user_id order by a.id desc limit 12`),
    q(`select section,provider,model,error,created_at from ai_usage where not ok order by id desc limit 5`)
  ]);
  const st = await S.credStatus();
  res.json({ users: u, businesses: b, leads: l, orders: o, content: c, runs, ai, signups: signups.rows, leadsSeries: leadsSeries.rows, aiBySection: aiBySection.rows,
    recent: recent.rows, errors: errors.rows,
    system: { node: process.version, uptime: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), env: process.env.NODE_ENV || 'development',
      configured: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v.set])) } });
}));

// ---------- users ----------
r.get('/users', h(async (req, res) => {
  const { p, size, off } = page(req), s = req.query.q ? like(req.query.q) : null;
  const where = `where ($1::text is null or u.email ilike $1 or u.name ilike $1) and ($2::text is null or u.role=$2) and ($3::text is null or u.status=$3)`;
  const args = [s, req.query.role || null, req.query.status || null];
  const total = (await q(`select count(*)::int n from users u ${where}`, args)).rows[0].n;
  const { rows } = await q(`select u.id,u.email,u.name,u.role,u.status,u.avatar,u.google_id is not null as google,u.created_at,u.last_login_at,u.login_count,
    (select count(*)::int from businesses b where b.user_id=u.id) businesses from users u ${where} order by u.id desc limit ${size} offset ${off}`, args);
  res.json({ rows, total, page: p, size });
}));
r.get('/users/:id', h(async (req, res) => {
  const u = (await q('select id,email,name,role,status,avatar,google_id is not null as google,created_at,last_login_at,login_count from users where id=$1', [req.params.id])).rows[0];
  if (!u) throw httpErr(404, 'User not found');
  const [bs, logs] = await Promise.all([
    q(`select b.id,b.name,b.type,b.city,b.slug,b.created_at,(b.autopilot->>'enabled')='true' autopilot,
      (select count(*)::int from leads where business_id=b.id) leads,(select count(*)::int from orders where business_id=b.id) orders from businesses b where user_id=$1 order by id`, [u.id]),
    q('select id,action,actor,detail,ip,business_id,created_at from activity_logs where user_id=$1 order by id desc limit 60', [u.id])]);
  res.json({ user: u, businesses: bs.rows, logs: logs.rows });
}));
r.patch('/users/:id', h(async (req, res) => {
  const id = +req.params.id, d = req.body || {};
  const u = (await q('select * from users where id=$1', [id])).rows[0];
  if (!u) throw httpErr(404, 'User not found');
  if (d.role && !['user', 'admin'].includes(d.role)) throw httpErr(400, 'Bad role');
  if (d.status && !['active', 'suspended'].includes(d.status)) throw httpErr(400, 'Bad status');
  if (id === req.user.id && ((d.role && d.role !== 'admin') || (d.status && d.status !== 'active'))) throw httpErr(400, 'You cannot demote or suspend yourself.');
  const { rows } = await q('update users set role=coalesce($2,role), status=coalesce($3,status), name=coalesce($4,name) where id=$1 returning id,email,name,role,status',
    [id, d.role || null, d.status || null, d.name != null ? String(d.name).slice(0, 80) : null]);
  forget(id); alog(req, 'admin_user_update', { target: u.email, changes: d }, { });
  res.json(rows[0]);
}));
r.post('/users/:id/reset-password', limit('pw', 20, 3600e3), h(async (req, res) => {
  const u = (await q('select id,email from users where id=$1', [req.params.id])).rows[0];
  if (!u) throw httpErr(404, 'User not found');
  const pw = crypto.randomBytes(9).toString('base64url');
  await q('update users set password_hash=$2 where id=$1', [u.id, await bcrypt.hash(pw, 10)]);
  alog(req, 'admin_password_reset', { target: u.email }); res.json({ password: pw });
}));
r.delete('/users/:id', h(async (req, res) => {
  const id = +req.params.id; if (id === req.user.id) throw httpErr(400, 'You cannot delete yourself.');
  const u = (await q('delete from users where id=$1 returning email', [id])).rows[0];
  if (!u) throw httpErr(404, 'User not found');
  forget(id); alog(req, 'admin_user_delete', { target: u.email }); res.json({ ok: true });
}));

// ---------- clients (businesses) ----------
r.get('/businesses', h(async (req, res) => {
  const { p, size, off } = page(req), s = req.query.q ? like(req.query.q) : null;
  const where = `where ($1::text is null or b.name ilike $1 or b.city ilike $1 or b.slug ilike $1 or u.email ilike $1) and ($2::text is null or b.type=$2)`;
  const args = [s, req.query.type || null];
  const total = (await q(`select count(*)::int n from businesses b join users u on u.id=b.user_id ${where}`, args)).rows[0].n;
  const { rows } = await q(`select b.id,b.name,b.type,b.city,b.slug,b.website,b.created_at,(b.autopilot->>'enabled')='true' autopilot,u.id user_id,u.email owner,
    (select count(*)::int from leads where business_id=b.id) leads,(select count(*)::int from orders where business_id=b.id) orders,
    (select coalesce(sum(amount) filter (where payment_status='paid'),0)::float from orders where business_id=b.id) revenue,
    (select count(*)::int from content where business_id=b.id) content,
    (select max(started_at) from autopilot_runs where business_id=b.id) last_run
    from businesses b join users u on u.id=b.user_id ${where} order by b.id desc limit ${size} offset ${off}`, args);
  res.json({ rows, total, page: p, size });
}));
r.get('/businesses/:id', h(async (req, res) => {
  const id = +req.params.id;
  const b = (await q('select b.id,b.type,b.name,b.slug,b.website,b.city,b.phone,b.language,b.description,b.ai_profile,b.autopilot,b.created_at,u.id user_id,u.email owner from businesses b join users u on u.id=b.user_id where b.id=$1', [id])).rows[0];
  if (!b) throw httpErr(404, 'Client not found');
  const [leads, orders, content, runs, research, logs, audience] = await Promise.all([
    q('select id,name,phone,email,source,status,score,notes,created_at from leads where business_id=$1 order by id desc limit 25', [id]),
    q('select id,customer_name,customer_phone,items,amount,status,payment_status,created_at from orders where business_id=$1 order by id desc limit 25', [id]),
    q('select id,kind,title,platform,status,created_at from content where business_id=$1 order by id desc limit 20', [id]),
    q('select id,status,steps,started_at,finished_at from autopilot_runs where business_id=$1 order by id desc limit 10', [id]),
    q("select id,kind,title,created_at from research where business_id=$1 order by id desc limit 8", [id]),
    q('select id,action,actor,detail,created_at from activity_logs where business_id=$1 order by id desc limit 50', [id]),
    q('select distinct on (platform) platform,followers,created_at from audience where business_id=$1 order by platform,id desc', [id])]);
  res.json({ business: b, leads: leads.rows, orders: orders.rows, content: content.rows, runs: runs.rows, research: research.rows, logs: logs.rows, audience: audience.rows });
}));
r.patch('/businesses/:id', h(async (req, res) => {
  const b = (await q('select * from businesses where id=$1', [req.params.id])).rows[0];
  if (!b) throw httpErr(404, 'Client not found');
  const a = req.body?.autopilot ? { ...b.autopilot, enabled: !!req.body.autopilot.enabled } : b.autopilot;
  await q('update businesses set autopilot=$2 where id=$1', [b.id, JSON.stringify(a)]);
  alog(req, 'admin_business_update', { business: b.name, autopilot: a.enabled }, { businessId: b.id }); res.json({ ok: true });
}));
r.post('/businesses/:id/autopilot-run', limit('apadm', 30, 3600e3), h(async (req, res) => {
  const b = (await q('select * from businesses where id=$1', [req.params.id])).rows[0];
  if (!b) throw httpErr(404, 'Client not found');
  alog(req, 'admin_autopilot_run', { business: b.name }, { businessId: b.id }); res.json(await runAutopilot(b));
}));
r.delete('/businesses/:id', h(async (req, res) => {
  const b = (await q('delete from businesses where id=$1 returning name', [req.params.id])).rows[0];
  if (!b) throw httpErr(404, 'Client not found');
  alog(req, 'admin_business_delete', { business: b.name }); res.json({ ok: true });
}));

// ---------- logs ----------
const logQuery = req => {
  const f = []; const a = [];
  const add = (sql, v) => { a.push(v); f.push(sql.replaceAll('?', '$' + a.length)); };
  if (req.query.action) add('a.action=?', req.query.action);
  if (req.query.actor) add('a.actor=?', req.query.actor);
  if (req.query.user) add('a.user_id=?', parseInt(req.query.user) || 0);
  if (req.query.business) add('a.business_id=?', parseInt(req.query.business) || 0);
  if (req.query.q) add('(a.action ilike ? or a.detail::text ilike ? or u.email ilike ?)', like(req.query.q));
  if (req.query.from) add('a.created_at>=?', req.query.from);
  if (req.query.to) add("a.created_at<?::date+1", req.query.to);
  return { where: f.length ? 'where ' + f.join(' and ') : '', a };
};
r.get('/logs', h(async (req, res) => {
  const { p, size, off } = page(req), { where, a } = logQuery(req);
  const w = where;
  const total = (await q(`select count(*)::int n from activity_logs a left join users u on u.id=a.user_id ${w}`, a)).rows[0].n;
  const { rows } = await q(`select a.id,a.action,a.actor,a.detail,a.ip,a.user_id,a.business_id,a.created_at,u.email,b.name business
    from activity_logs a left join users u on u.id=a.user_id left join businesses b on b.id=a.business_id ${w} order by a.id desc limit ${size} offset ${off}`, a);
  const actions = (await q('select action, count(*)::int n from activity_logs group by action order by n desc')).rows;
  res.json({ rows, total, page: p, size, actions });
}));
r.get('/logs.csv', h(async (req, res) => {
  const { where, a } = logQuery(req);
  const { rows } = await q(`select a.id,a.created_at,a.action,a.actor,u.email,a.business_id,a.ip,a.detail from activity_logs a left join users u on u.id=a.user_id ${where} order by a.id desc limit 5000`, a);
  const csv = v => { let s = v == null ? '' : typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="activity-logs.csv"' });
  res.send(['id,time,action,actor,user,business_id,ip,detail', ...rows.map(x => [x.id, x.created_at?.toISOString(), x.action, x.actor, x.email, x.business_id, x.ip, x.detail].map(csv).join(','))].join('\n'));
}));
r.get('/ai-usage', h(async (req, res) => {
  const { p, size, off } = page(req);
  const total = (await q('select count(*)::int n from ai_usage')).rows[0].n;
  const { rows } = await q(`select x.*, b.name business from ai_usage x left join businesses b on b.id=x.business_id order by x.id desc limit ${size} offset ${off}`);
  res.json({ rows, total, page: p, size });
}));

// ---------- credentials (API keys) ----------
r.get('/credentials', h(async (req, res) => res.json({ creds: await S.credStatus(), googleRedirectUri: redirectUri(req) })));
r.put('/credentials', h(async (req, res) => {
  await S.setCreds(req.body || {}, req.user.id);
  alog(req, 'admin_credentials_update', { keys: Object.keys(req.body || {}).filter(k => S.CRED_DEFS[k]) });
  res.json({ creds: await S.credStatus() });
}));
r.post('/credentials/test/:what', limit('credtest', 40, 3600e3), h(async (req, res) => {
  const w = req.params.what, m = await S.site('models'), t = Date.now();
  const need = async k => { const v = await S.cred(k); if (!v) throw httpErr(400, 'Key not set'); return v; };
  let note = 'Working';
  if (w === 'openrouter') note = 'Model replied: ' + await llm.testRoute({ provider: 'openrouter', model: m.content.provider === 'openrouter' ? m.content.model : m.fallback.model });
  else if (w === 'gemini') note = 'Model replied: ' + await llm.testRoute({ provider: 'gemini', model: m.research.provider === 'gemini' ? m.research.model : 'gemini-2.5-flash' });
  else if (w === 'anthropic') note = 'Model replied: ' + await llm.testRoute({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
  else if (w === 'elevenlabs') { const k = await need('elevenlabs_key'); const x = await fetch('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': k }, signal: AbortSignal.timeout(15000) }); if (!x.ok) throw httpErr(400, 'ElevenLabs rejected the key (' + x.status + ')'); }
  else if (w === 'serper') { await need('serper_key'); const rs = await int.search('test'); if (!rs.length) throw httpErr(400, 'Serper returned no results - check the key'); note = rs.length + ' results'; }
  else if (w === 'razorpay') { const id = await need('razorpay_key_id'), sec = await need('razorpay_key_secret'); const x = await fetch('https://api.razorpay.com/v1/payment_links?count=1', { headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + sec).toString('base64') }, signal: AbortSignal.timeout(15000) }); if (!x.ok) throw httpErr(400, 'Razorpay rejected the keys (' + x.status + ')'); }
  else if (w === 'fal') { await need('fal_key'); const img = await media.image('a red apple on a white table', 'square'); note = 'Generated a test image'; return res.json({ ok: true, note, url: img.url, ms: Date.now() - t }); }
  else if (w === 'google') { const id = await need('google_client_id'); await need('google_client_secret'); if (!/\.apps\.googleusercontent\.com$/.test(id)) throw httpErr(400, 'Client ID should end with .apps.googleusercontent.com'); note = 'Format looks right. Test it by signing in on /app.'; }
  else throw httpErr(404, 'Unknown service');
  res.json({ ok: true, note, ms: Date.now() - t });
}));

// ---------- models ----------
r.get('/models', h(async (req, res) => res.json(await S.site('models'))));
const PROVIDERS = { analyze: ['openrouter', 'gemini', 'anthropic'], research: ['gemini', 'openrouter', 'anthropic'], content: ['openrouter', 'gemini', 'anthropic'], leads: ['openrouter', 'gemini', 'anthropic'],
  growth: ['openrouter', 'gemini', 'anthropic'], agent: ['openrouter'], fallback: ['openrouter', 'gemini', 'anthropic'], image: ['fal'], video: ['fal'], voice: ['elevenlabs'] };
r.put('/models', h(async (req, res) => {
  const cur = await S.site('models'), d = req.body || {}, next = { ...cur };
  for (const [k, v] of Object.entries(d)) {
    if (!PROVIDERS[k] || typeof v !== 'object') continue;
    if (!PROVIDERS[k].includes(v.provider)) throw httpErr(400, `${k}: provider must be ${PROVIDERS[k].join(' / ')}`);
    if (!/^[\w./:@+-]{1,120}$/.test(v.model || '')) throw httpErr(400, `${k}: bad model id`);
    next[k] = { provider: v.provider, model: v.model, ...(k === 'research' && v.provider === 'gemini' ? { grounding: v.grounding !== false } : {}) };
  }
  alog(req, 'admin_models_update', { sections: Object.keys(d) });
  res.json(await S.setSite('models', next));
}));
let orCache = { at: 0, rows: [] };
r.get('/openrouter-models', h(async (req, res) => {
  if (Date.now() - orCache.at > 600e3) {
    const d = await (await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) })).json();
    orCache = { at: Date.now(), rows: (d.data || []).map(m => ({ id: m.id, name: m.name, ctx: m.context_length, in: +m.pricing?.prompt * 1e6 || 0, out: +m.pricing?.completion * 1e6 || 0 })).sort((a, b) => a.id.localeCompare(b.id)) };
  }
  res.json(orCache.rows);
}));
r.post('/models/test/:section', limit('mtest', 40, 3600e3), h(async (req, res) => {
  const m = (await S.site('models'))[req.params.section];
  if (!m || !['openrouter', 'gemini', 'anthropic'].includes(m.provider)) throw httpErr(400, 'Only text models can be tested here');
  const t = Date.now(); const out = await llm.testRoute(m);
  res.json({ ok: true, note: 'Model replied: ' + out, ms: Date.now() - t });
}));

// ---------- site / homepage / seo ----------
const hex = /^#[0-9a-fA-F]{6}$/;
function cleanSite(group, v) {
  if (typeof v !== 'object' || v === null || JSON.stringify(v).length > 60000) throw httpErr(400, 'Invalid or too large');
  const d = S.DEFAULTS[group];
  const o = {}; for (const k of Object.keys(d)) o[k] = v[k] !== undefined ? v[k] : d[k];
  if (group === 'general') {
    if (o.gaId && !/^G-[A-Z0-9]{4,14}$/.test(o.gaId)) throw httpErr(400, 'Google Analytics ID looks like G-XXXXXXXXXX');
    if (o.gtmId && !/^GTM-[A-Z0-9]{4,10}$/.test(o.gtmId)) throw httpErr(400, 'GTM ID looks like GTM-XXXXXXX');
    if (o.metaPixelId && !/^\d{8,20}$/.test(o.metaPixelId)) throw httpErr(400, 'Meta Pixel ID is a number');
    if (!hex.test(o.accent)) throw httpErr(400, 'Accent must be a hex colour like #2d5bff');
    o.signupEnabled = !!o.signupEnabled; o.maintenance = !!o.maintenance;
  }
  if (group === 'seo' && o.ogImage && !/^https?:\/\//.test(o.ogImage)) throw httpErr(400, 'OG image must be a full https:// URL');
  if (group === 'seo' && o.canonical && !/^https?:\/\//.test(o.canonical)) throw httpErr(400, 'Canonical must be a full https:// URL');
  if (group === 'home') {
    for (const k of ['stats', 'features', 'steps', 'faqs']) if (!Array.isArray(o[k])) throw httpErr(400, k + ' must be a list');
    o.customCss = String(o.customCss || '').replace(/<\/?style/gi, '').slice(0, 8000);
  }
  return o;
}
r.get('/site', h(async (req, res) => res.json({ general: await S.site('general'), seo: await S.site('seo'), home: await S.site('home'), defaults: { home: S.DEFAULTS.home } })));
r.put('/site/:group', h(async (req, res) => {
  const g = req.params.group; if (!['general', 'seo', 'home'].includes(g)) throw httpErr(404, 'Unknown group');
  const v = await S.setSite(g, cleanSite(g, req.body));
  alog(req, 'admin_site_update', { group: g }); res.json(v);
}));

module.exports = r;
