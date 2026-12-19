const express = require('express');
const bcrypt = require('bcryptjs');
const os = require('os');
const { q } = require('../lib/db');
const S = require('../lib/settings');
const llm = require('../lib/llm');
const int = require('../lib/integrations');
const { runAutopilot } = require('../lib/autopilot');
const { httpErr, h, invalidateUser } = require('../lib/auth');
const selftest = require('../lib/selftest');
const billing = require('../lib/billing');

const r = express.Router();
const intp = (v, d, max = 1e6) => Math.min(max, Math.max(0, parseInt(v) || d));
const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);

// ---------- monitoring ----------
r.get('/stats', h(async (req, res) => {
  const [t, signups, usage, tables, size, recentErr] = await Promise.all([
    q(`select (select count(*) from users)::int users,
        (select count(*) from users where created_at>now()-interval '7 days')::int users_7d,
        (select count(*) from users where last_login_at>now()-interval '24 hours')::int active_24h,
        (select count(*) from users where status<>'active')::int suspended,
        (select count(*) from businesses)::int businesses,
        (select count(*) from leads)::int leads, (select count(*) from orders)::int orders, (select count(*) from content)::int content,
        (select coalesce(sum(amount) filter (where payment_status='paid'),0) from orders)::float paid_gmv,
        (select count(*) from autopilot_runs where started_at>now()-interval '24 hours')::int runs_24h,
        (select count(*) from autopilot_runs where started_at>now()-interval '24 hours' and status<>'done')::int runs_bad_24h,
        (select count(*) from events where level='error' and created_at>now()-interval '24 hours')::int errors_24h,
        (select count(*) from events where created_at>now()-interval '24 hours')::int events_24h,
        (select count(*) from businesses where (autopilot->>'enabled')='true')::int autopilot_on`),
    q(`select to_char(d,'DD Mon') as day, count(u.id)::int n from generate_series(now()::date-13, now()::date, '1 day') d
       left join users u on u.created_at::date=d::date group by d order by d`),
    q(`select provider, section, count(*)::int calls, count(*) filter (where ok)::int ok, coalesce(sum(tokens_in),0)::int tin,
       coalesce(sum(tokens_out),0)::int tout, coalesce(round(avg(ms)),0)::int avg_ms from usage_log
       where created_at>now()-interval '7 days' group by 1,2 order by calls desc`),
    q('select relname as name, n_live_tup::int rows from pg_stat_user_tables order by n_live_tup desc'),
    q('select pg_database_size(current_database())::float size'),
    q("select created_at,method,path,status from events where level='error' order by id desc limit 5")
  ]);
  res.json({
    totals: t.rows[0], signups: signups.rows, usage: usage.rows, tables: tables.rows, db_size: size.rows[0].size, recent_errors: recentErr.rows,
    system: { uptime_s: Math.round(process.uptime()), node: process.version, rss_mb: Math.round(process.memoryUsage().rss / 1048576), load: os.loadavg()[0], env: process.env.NODE_ENV || 'dev' }
  });
}));

// ---------- live self-test ----------
r.post('/selftest', h(async (req, res) => res.json(selftest.run({ deep: !!req.body?.deep }))));
r.get('/selftest', h(async (req, res) => res.json(await selftest.last())));

// ---------- users ----------
r.get('/users', h(async (req, res) => {
  const s = str(req.query.q, 80), off = intp(req.query.page, 0, 1e4) * 50;
  const { rows } = await q(`select u.id,u.email,u.name,u.role,u.status,u.avatar,u.created_at,u.last_login_at,(u.google_sub is not null) google,
    p.name plan_name,
    (select count(*) from businesses b where b.user_id=u.id)::int businesses
    from users u left join plans p on p.id=u.plan_id
    where ($1='' or u.email ilike '%'||$1||'%' or u.name ilike '%'||$1||'%') order by u.id desc limit 50 offset $2`, [s, off]);
  res.json(rows);
}));
r.get('/users/:id', h(async (req, res) => {
  const u = (await q('select id,email,name,role,status,avatar,created_at,last_login_at,(google_sub is not null) google from users where id=$1', [req.params.id])).rows[0];
  if (!u) throw httpErr(404, 'User not found');
  const [b, ev, us] = await Promise.all([
    q(`select b.id,b.name,b.type,b.city,b.created_at,(b.autopilot->>'enabled')='true' autopilot,
       (select count(*) from leads where business_id=b.id)::int leads,(select count(*) from orders where business_id=b.id)::int orders,
       (select count(*) from content where business_id=b.id)::int content from businesses b where user_id=$1 order by id`, [u.id]),
    q('select id,created_at,level,type,method,path,status,ip,meta from events where user_id=$1 order by id desc limit 60', [u.id]),
    q("select count(*)::int calls from usage_log where user_id=$1 and created_at>now()-interval '24 hours'", [u.id])
  ]);
  res.json({ user: u, businesses: b.rows, events: ev.rows, ai_calls_24h: us.rows[0].calls });
}));
r.patch('/users/:id', h(async (req, res) => {
  const id = +req.params.id, d = req.body || {};
  if (id === req.user.id && (d.status === 'suspended' || d.role === 'user')) throw httpErr(400, "You can't suspend or demote yourself");
  if (d.status && !['active', 'suspended'].includes(d.status)) throw httpErr(400, 'Bad status');
  if (d.role && !['user', 'admin'].includes(d.role)) throw httpErr(400, 'Bad role');
  const { rows } = await q('update users set status=coalesce($2,status), role=coalesce($3,role), name=coalesce($4,name) where id=$1 returning id,email,name,role,status',
    [id, d.status || null, d.role || null, d.name != null ? str(d.name, 80) : null]);
  if (!rows[0]) throw httpErr(404, 'User not found');
  invalidateUser(id); req.logMeta = { target: rows[0].email, change: d };
  res.json(rows[0]);
}));
r.post('/users/:id/password', h(async (req, res) => {
  if (String(req.body?.password || '').length < 8) throw httpErr(400, 'Password must be 8+ characters');
  await q('update users set password_hash=$2 where id=$1', [req.params.id, await bcrypt.hash(req.body.password, 10)]);
  req.logMeta = { target_user: +req.params.id }; res.json({ ok: true });
}));
r.delete('/users/:id', h(async (req, res) => {
  if (+req.params.id === req.user.id) throw httpErr(400, "You can't delete yourself");
  const d = await q('delete from users where id=$1 returning email', [req.params.id]);
  invalidateUser(+req.params.id); req.logMeta = { deleted: d.rows[0]?.email }; res.json({ ok: true });
}));

// ---------- businesses ----------
r.get('/businesses', h(async (req, res) => {
  const s = str(req.query.q, 80);
  const { rows } = await q(`select b.id,b.name,b.type,b.city,b.website,b.created_at,(b.autopilot->>'enabled')='true' autopilot,u.email owner,
    (select count(*) from leads where business_id=b.id)::int leads,(select count(*) from orders where business_id=b.id)::int orders,
    (select count(*) from content where business_id=b.id)::int content,
    (select started_at from autopilot_runs where business_id=b.id order by id desc limit 1) last_run
    from businesses b join users u on u.id=b.user_id where ($1='' or b.name ilike '%'||$1||'%' or u.email ilike '%'||$1||'%') order by b.id desc limit 100`, [s]);
  res.json(rows);
}));
r.post('/businesses/:id/run', h(async (req, res) => {
  const b = (await q('select * from businesses where id=$1', [req.params.id])).rows[0];
  if (!b) throw httpErr(404, 'Business not found');
  res.json(await runAutopilot(b));
}));
r.delete('/businesses/:id', h(async (req, res) => { await q('delete from businesses where id=$1', [req.params.id]); res.json({ ok: true }); }));
r.get('/runs', h(async (req, res) => res.json((await q(`select r.*,b.name business from autopilot_runs r join businesses b on b.id=r.business_id order by r.id desc limit 40`)).rows)));

// ---------- logs ----------
r.get('/logs', h(async (req, res) => {
  const { level = '', type = '', user = '', q: s = '' } = req.query, off = intp(req.query.page, 0, 1e4) * 100;
  const { rows } = await q(`select e.id,e.created_at,e.level,e.type,e.method,e.path,e.status,e.ip,e.ms,e.meta,e.user_id,u.email
    from events e left join users u on u.id=e.user_id
    where ($1='' or e.level=$1) and ($2='' or e.type=$2) and ($3='' or u.email ilike '%'||$3||'%') and ($4='' or e.path ilike '%'||$4||'%' or e.meta::text ilike '%'||$4||'%')
    order by e.id desc limit 100 offset $5`, [str(level, 10), str(type, 20), str(user, 80), str(s, 80), off]);
  res.json(rows);
}));
r.get('/usage', h(async (req, res) => res.json((await q(`select u.id,u.created_at,u.provider,u.section,u.model,u.ok,u.ms,u.tokens_in,u.tokens_out,u.error,b.name business
  from usage_log u left join businesses b on b.id=u.business_id order by u.id desc limit 100`)).rows)));

// ---------- settings: credentials, model routing, features ----------
const PROVIDERS = ['openrouter', 'gemini', 'anthropic'];
const SECTIONS = ['analysis', 'research', 'content', 'leads', 'growth'];
r.get('/settings', h(async (req, res) => res.json({
  secrets: await S.secretsStatus(), config: await S.config(),
  google_redirect_uri: (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/api/auth/google/callback',
  admin_email: process.env.ADMIN_EMAIL || ''
})));
r.put('/settings', h(async (req, res) => {
  const { secrets = {}, config = {} } = req.body || {};
  for (const [k, v] of Object.entries(secrets)) {
    if (v === undefined) continue;
    await S.setSecret(k, v === null ? null : String(v));
  }
  const patch = {};
  if (config.routes) {
    patch.routes = {};
    for (const sec of SECTIONS) {
      const x = config.routes[sec]; if (!x) continue;
      if (!PROVIDERS.includes(x.provider)) throw httpErr(400, 'Bad provider for ' + sec);
      patch.routes[sec] = { provider: x.provider, model: str(x.model, 120) || llm.DEFAULT_MODEL[x.provider], grounding: !!x.grounding && x.provider === 'gemini', auto: null };
    }
  }
  if (Array.isArray(config.backups)) patch.backups = config.backups.filter(b => b && PROVIDERS.includes(b.provider) && str(b.model, 120)).slice(0, 8).map(b => ({ provider: b.provider, model: str(b.model, 120) }));
  if (config.media) {
    patch.media = {};
    for (const k of ['image_provider', 'image_model', 'image_size', 'fal_image_model', 'fal_image_size', 'video_mode', 'video_model', 'openai_video_style', 'elevenlabs_voice', 'elevenlabs_model']) if (config.media[k] !== undefined) patch.media[k] = str(config.media[k], 300);
  }
  if (config.features) {
    patch.features = {};
    for (const k of ['signup_enabled', 'google_signup', 'maintenance']) if (config.features[k] !== undefined) patch.features[k] = !!config.features[k];
    if (config.features.announcement !== undefined) patch.features.announcement = str(config.features.announcement, 240);
  }
  if (config.limits) {
    patch.limits = {};
    for (const k of ['ai_calls_per_user_per_day', 'max_businesses_per_user']) if (config.limits[k] !== undefined) patch.limits[k] = intp(config.limits[k], 0, 1e5);
  }
  if (Object.keys(patch).length) await S.saveConfig(patch);
  req.logMeta = { secrets_changed: Object.keys(secrets), config_changed: Object.keys(patch) };
  res.json({ ok: true });
}));

// Check every agent; broken ones are switched to a working model automatically.
r.post('/models/heal', h(async (req, res) => res.json(await llm.heal())));

// Connection tests
r.post('/test/:target', h(async (req, res) => {
  const t = req.params.target, T = (url, opt = {}) => fetch(url, { signal: AbortSignal.timeout(20000), ...opt });
  const need = async n => { const k = await S.secret(n); if (!k) throw httpErr(400, 'Key not set'); return k; };
  const t0 = Date.now(); let info = '';
  if (SECTIONS.includes(t)) {
    let x; try { x = await llm.test(t); } catch (e) { throw httpErr(400, e.message); }
    const sw = x.switched ? ` AUTO-SWITCHED from ${x.switched.from}${x.switched.permanent ? ' (it is no longer available, so the new model was saved for this agent)' : ' (temporary problem, will retry the original later)'}.` : '';
    return res.json({ ok: true, info: `${x.provider} / ${x.model} answered in ${x.ms} ms.${sw}` });
  }
  if (t === 'openrouter') {
    const d = await (await T('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: 'Bearer ' + await need('openrouter_api_key') } })).json();
    if (!d.data) throw httpErr(400, d.error?.message || 'Invalid OpenRouter key');
    info = `Key OK. Used ${Number(d.data.usage || 0).toFixed(2)} credits` + (d.data.limit ? ` of ${d.data.limit}` : '');
  } else if (t === 'gemini') {
    const x = await T('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': await need('gemini_api_key') } });
    if (!x.ok) throw httpErr(400, (await x.json().catch(() => ({}))).error?.message || 'Invalid Gemini key');
    info = 'Gemini key OK';
  } else if (t === 'anthropic') {
    const x = await T('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': await need('anthropic_api_key'), 'anthropic-version': '2023-06-01' } });
    if (!x.ok) throw httpErr(400, 'Invalid Anthropic key'); info = 'Anthropic key OK';
  } else if (t === 'elevenlabs') {
    const x = await T('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': await need('elevenlabs_api_key') } });
    const d = await x.json().catch(() => ({}));
    if (!x.ok) throw httpErr(400, d.detail?.message || 'Invalid ElevenLabs key');
    info = `ElevenLabs OK. ${d.character_count ?? '?'} / ${d.character_limit ?? '?'} characters used (${d.tier || 'plan'})`;
  } else if (t === 'fal') {
    await need('fal_api_key'); info = 'fal.ai key saved. It is verified on the first image or video generation.';
  } else if (t === 'openai') {
    const key = await need('openai_api_key');
    const x = await T('https://api.openai.com/v1/models?limit=1', { headers: { Authorization: 'Bearer ' + key } });
    if (!x.ok) throw httpErr(400, (await x.json().catch(() => ({}))).error?.message || 'Invalid OpenAI key');
    info = 'OpenAI key OK (GPT images' + (((await S.config()).media.video_mode || 'gpt') !== 'fal' ? ' + GPT video scene render' : '') + ')';
  } else if (t === 'instagram') {
    await need('instagram_client_id'); await need('instagram_client_secret');
    info = 'Saved. Add the redirect URI (shown on the user Instagram tab) in your Instagram app settings.';
  } else if (t === 'facebook') {
    await need('facebook_client_id'); await need('facebook_client_secret');
    info = 'Saved. Add the redirect URI (shown on the user Facebook tab) in your Facebook app settings (Facebook Login for Business).';
  } else if (t === 'serper') {
    const x = await T('https://google.serper.dev/account', { headers: { 'X-API-KEY': await need('serper_api_key') } });
    if (!x.ok) throw httpErr(400, 'Invalid Serper key'); info = 'Serper key OK';
  } else if (t === 'razorpay') {
    const id = await need('razorpay_key_id'), sec = await need('razorpay_key_secret');
    const x = await T('https://api.razorpay.com/v1/payment_links?count=1', { headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + sec).toString('base64') } });
    if (!x.ok) throw httpErr(400, 'Razorpay rejected these keys'); info = 'Razorpay keys OK' + (id.startsWith('rzp_test') ? ' (test mode)' : '');
  } else if (t === 'google') {
    await need('google_client_id'); await need('google_client_secret'); info = 'Saved. Make sure the redirect URI is added in Google Cloud Console, then try Continue with Google.';
  } else throw httpErr(404, 'Unknown target');
  res.json({ ok: true, info, ms: Date.now() - t0 });
}));

let modelCache = {};
const cached = async (k, fn) => { const c = modelCache[k]; if (c && Date.now() - c.t < 3600e3) return c.v; const v = await fn(); modelCache[k] = { v, t: Date.now() }; return v; };
r.get('/models/openrouter', h(async (req, res) => res.json(await cached('or', async () => {
  const d = await (await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) })).json();
  return (d.data || []).map(m => ({ id: m.id, name: m.name })).sort((a, b) => a.id.localeCompare(b.id));
}).catch(() => []))));
r.get('/models/gemini', h(async (req, res) => {
  const key = await S.secret('gemini_api_key'); if (!key) return res.json([]);
  res.json(await cached('gem', async () => {
    const d = await (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) })).json();
    return (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => ({ id: m.name.replace('models/', ''), name: m.displayName }));
  }).catch(() => []));
}));

// ---------- plans & billing ----------
r.get('/plans', h(async (req, res) => res.json(await billing.ensureDefaults())));
r.post('/plans', h(async (req, res) => {
  const d = req.body || {};
  if (!str(d.name, 60)) throw httpErr(400, 'Plan name required');
  res.json(await billing.createPlan(d));
}));
r.patch('/plans/:id', h(async (req, res) => {
  const d = req.body || {};
  const plan = await billing.updatePlan(+req.params.id, {
    name: d.name !== undefined ? str(d.name, 60) : undefined,
    setup_charge: d.setup_charge, monthly_charge: d.monthly_charge,
    note: d.note !== undefined ? str(d.note, 200) : undefined,
    features: Array.isArray(d.features) ? d.features : undefined,
    active: d.active
  });
  invalidateUsersOnPlan(+req.params.id);
  res.json(plan);
}));
r.delete('/plans/:id', h(async (req, res) => { await billing.deletePlan(+req.params.id); res.json({ ok: true }); }));
async function invalidateUsersOnPlan() { /* plan pricing is read fresh each time; no user cache to clear */ }

r.get('/billing/clients', h(async (req, res) => {
  const { rows } = await q(`select u.id,u.email,u.name,u.status,u.created_at,u.last_login_at,
    p.name plan_name, u.plan_id, u.custom_setup_charge, u.custom_monthly_charge, u.plan_since, u.plan_note,
    (select count(*) from businesses b where b.user_id=u.id)::int businesses,
    (select coalesce(sum(amount) filter (where status='due' or status='overdue'),0) from invoices i where i.user_id=u.id)::float due_amount,
    (select coalesce(sum(amount) filter (where status='paid'),0) from invoices i where i.user_id=u.id)::float paid_amount
    from users u left join plans p on p.id=u.plan_id order by (u.plan_id is null), u.id desc limit 200`);
  res.json(rows);
}));
r.post('/billing/assign', h(async (req, res) => {
  const d = req.body || {};
  const out = await billing.assignPlan(+d.user_id, d.plan_id ? +d.plan_id : null,
    d.setup_charge === '' || d.setup_charge === undefined ? undefined : +d.setup_charge,
    d.monthly_charge === '' || d.monthly_charge === undefined ? undefined : +d.monthly_charge,
    d.note);
  invalidateUser(+d.user_id);
  req.logMeta = { target_user: +d.user_id, plan: d.plan_id || null };
  res.json(out);
}));
r.get('/billing/invoices', h(async (req, res) => {
  if (req.query.user_id) return res.json(await billing.listInvoices(+req.query.user_id));
  res.json(await billing.listInvoices());
}));
r.post('/billing/invoices/generate', h(async (req, res) => {
  const n = await billing.generateMonthly();
  req.logMeta = { created: n };
  res.json({ ok: true, created: n });
}));
r.patch('/billing/invoices/:id', h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['due', 'paid', 'overdue', 'cancelled'].includes(d.status)) throw httpErr(400, 'Bad status');
  const { rows } = await q('update invoices set status=coalesce($2,status), paid_at=case when $2=$3 then now() else paid_at end where id=$1 returning *', [+req.params.id, d.status || null, 'paid']);
  if (!rows[0]) throw httpErr(404, 'Invoice not found');
  res.json(rows[0]);
}));

// ---------- homepage CMS ----------
const arr = (v, n) => Array.isArray(v) ? v.slice(0, n) : [];
r.get('/home', h(async (req, res) => res.json(await S.home())));
r.put('/home', h(async (req, res) => {
  const d = req.body || {}, cur = await S.home(), o = { ...cur };
  for (const [k, n] of [['brand', 40], ['tagline', 120], ['hero_title', 120], ['hero_sub', 400], ['cta_text', 40], ['cta2_text', 40], ['seo_title', 120], ['seo_description', 200], ['steps_title', 80], ['types_title', 80], ['pricing_title', 80], ['faq_title', 80], ['footer', 200], ['contact_email', 120]])
    if (d[k] !== undefined) o[k] = str(d[k], n);
  if (d.accent !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(d.accent)) throw httpErr(400, 'Accent must be a hex colour like #2d5bff'); o.accent = d.accent; }
  if (d.pricing_show !== undefined) o.pricing_show = !!d.pricing_show;
  if (d.features) o.features = arr(d.features, 12).map(f => ({ icon: str(f.icon, 8), title: str(f.title, 60), text: str(f.text, 200) })).filter(f => f.title);
  if (d.steps) o.steps = arr(d.steps, 8).map(f => ({ title: str(f.title, 80), text: str(f.text, 200) })).filter(f => f.title);
  if (d.types) o.types = arr(d.types, 20).map(t => str(t, 40)).filter(Boolean);
  if (d.faq) o.faq = arr(d.faq, 12).map(f => ({ q: str(f.q, 160), a: str(f.a, 400) })).filter(f => f.q);
  if (d.pricing) o.pricing = arr(d.pricing, 4).map(p => ({ name: str(p.name, 40), price: str(p.price, 40), note: str(p.note, 60), highlight: !!p.highlight, features: arr(p.features, 8).map(x => str(x, 80)).filter(Boolean) })).filter(p => p.name);
  await S.put('home', o);
  res.json(o);
}));
r.post('/home/reset', h(async (req, res) => { await S.del('home'); res.json(await S.home()); }));

module.exports = r;
