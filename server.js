const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { q, migrate } = require('./lib/db');
const { TYPES, BOOKING_TYPES } = require('./lib/presets');
const S = require('./lib/settings');
const int = require('./lib/integrations');
const SV = require('./lib/services');
const landing = require('./lib/landing');
const wa = require('./lib/whatsapp');
const booking = require('./lib/booking');
const billing = require('./lib/billing');
const { SECRET, httpErr, h, sign, auth, requireAdmin, invalidateUser } = require('./lib/auth');
const { runAutopilot, tick, startScheduler } = require('./lib/autopilot');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) console.warn('Set JWT_SECRET in production!');

const baseUrl = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const hits = new Map();
const limit = (key, max, ms) => (req, res, next) => {
  const k = key + req.ip, now = Date.now(), a = (hits.get(k) || []).filter(t => now - t < ms);
  if (a.length >= max) return res.status(429).json({ error: 'Too many requests. Try later.' });
  a.push(now); hits.set(k, a); next();
};
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

// ---------- activity log: every write, every failure ----------
app.use('/api', (req, res, next) => {
  const t = Date.now();
  res.on('finish', () => {
    if (req.method === 'GET' && res.statusCode < 400) return;
    const p = req.originalUrl.split('?')[0], st = res.statusCode;
    const type = p.startsWith('/api/auth') ? 'auth' : p.startsWith('/api/admin') ? 'admin' : p.startsWith('/api/public') ? 'public' : p.startsWith('/api/cron') ? 'cron' : 'api';
    const meta = {};
    if (type === 'auth' && req.body?.email) meta.email = String(req.body.email).toLowerCase().slice(0, 120);
    if (req.logMeta) Object.assign(meta, req.logMeta);
    q('insert into events(level,type,user_id,business_id,method,path,status,ip,ua,ms,meta) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [st >= 500 ? 'error' : st >= 400 ? 'warn' : 'info', type, req.user?.id || req.logUserId || null, req.biz?.id || null, req.method, p.slice(0, 200), st, req.ip, String(req.headers['user-agent'] || '').slice(0, 160), Date.now() - t, JSON.stringify(meta)]).catch(() => { });
  });
  next();
});

const biz = h(async (req, res, next) => {
  const { rows } = await q('select * from businesses where id=$1 and user_id=$2', [req.params.bid, req.user.id]);
  if (!rows[0]) throw httpErr(404, 'Business not found');
  req.biz = rows[0]; next();
});
const pub = b => { const { integrations, ...rest } = b; return rest; };
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
const userOut = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, avatar: u.avatar });

app.get('/healthz', (req, res) => res.send('ok'));

// ---------- public config ----------
app.get('/api/public/config', h(async (req, res) => {
  const [cfg, st, home] = await Promise.all([S.config(), int.status(), S.home()]);
  res.json({ brand: home.brand, announcement: cfg.features.announcement, signup_enabled: cfg.features.signup_enabled, google: st.google && cfg.features.google_signup, maintenance: cfg.features.maintenance });
}));

// ---------- auth ----------
app.post('/api/auth/register', limit('reg', 10, 3600e3), h(async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!(await S.config()).features.signup_enabled) throw httpErr(403, 'Sign-ups are closed right now.');
  if (!/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 6) throw httpErr(400, 'Valid email and password (6+ characters) required');
  if (email.toLowerCase() === ADMIN_EMAIL) throw httpErr(403, 'This email is reserved. Use Continue with Google.');
  try {
    const { rows } = await q('insert into users(email,password_hash,name,last_login_at) values($1,$2,$3,now()) returning id,email,name,role,avatar',
      [email.toLowerCase(), await bcrypt.hash(password, 10), String(name || '').slice(0, 80)]);
    req.logUserId = rows[0].id;
    res.json({ token: sign(rows[0]), user: userOut(rows[0]) });
  } catch (e) { if (e.code === '23505') throw httpErr(409, 'Email already registered'); throw e; }
}));
app.post('/api/auth/login', limit('login', 20, 900e3), h(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await q('select * from users where email=$1', [(email || '').toLowerCase()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) throw httpErr(401, 'Wrong email or password');
  if (u.status !== 'active') throw httpErr(403, 'Your account is suspended. Please contact support.');
  req.logUserId = u.id;
  await q('update users set last_login_at=now() where id=$1', [u.id]);
  res.json({ token: sign(u), user: userOut(u) });
}));
app.post('/api/auth/password', auth, limit('pw', 10, 3600e3), h(async (req, res) => {
  const { current, password } = req.body || {};
  if ((password || '').length < 8) throw httpErr(400, 'New password must be 8+ characters');
  const u = (await q('select * from users where id=$1', [req.user.id])).rows[0];
  if (!u.google_sub && !(await bcrypt.compare(current || '', u.password_hash))) throw httpErr(400, 'Current password is wrong');
  await q('update users set password_hash=$2 where id=$1', [u.id, await bcrypt.hash(password, 10)]);
  res.json({ ok: true });
}));
app.get('/api/me', auth, h(async (req, res) => res.json(userOut(req.user))));
app.get('/api/types', (req, res) => res.json(TYPES));

// Google OAuth 2.0 (authorization-code flow, server side)
app.get('/api/auth/google', h(async (req, res) => {
  const id = await S.secret('google_client_id'), sec = await S.secret('google_client_secret');
  if (!id || !sec || !(await S.config()).features.google_signup) return res.redirect('/app?error=' + encodeURIComponent('Google sign-in is not set up yet'));
  const state = jwt.sign({ n: crypto.randomBytes(8).toString('hex') }, SECRET, { expiresIn: '10m' });
  res.cookie('g_state', state, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 600e3 });
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: id, redirect_uri: baseUrl(req) + '/api/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }).toString();
  res.redirect(u.toString());
}));
app.get('/api/auth/google/callback', limit('gcb', 30, 900e3), async (req, res) => {
  const fail = m => res.redirect('/app?error=' + encodeURIComponent(m));
  try {
    const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(a => a[0]));
    if (req.query.error) return fail('Google sign-in was cancelled');
    if (!req.query.state || req.query.state !== cookie.g_state) return fail('Sign-in session expired. Try again.');
    jwt.verify(req.query.state, SECRET);
    const id = await S.secret('google_client_id'), sec = await S.secret('google_client_secret');
    const tr = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ code: String(req.query.code || ''), client_id: id, client_secret: sec, redirect_uri: baseUrl(req) + '/api/auth/google/callback', grant_type: 'authorization_code' })
    });
    const t = await tr.json();
    if (!tr.ok || !t.id_token) { console.error('Google token error', t.error_description || t.error); return fail('Google sign-in failed. Try again.'); }
    const p = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString());
    if (p.aud !== id || !/^(https:\/\/)?accounts\.google\.com$/.test(p.iss) || p.exp * 1000 < Date.now() || !p.email || !p.email_verified) return fail('Google account could not be verified');
    const email = p.email.toLowerCase();
    let u = (await q('select * from users where google_sub=$1 or email=$2 order by (google_sub=$1) desc limit 1', [p.sub, email])).rows[0];
    if (u) {
      if (u.status !== 'active') return fail('Your account is suspended. Please contact support.');
      await q("update users set google_sub=$2, avatar=coalesce($3,avatar), name=coalesce(nullif(name,''),$4), last_login_at=now(), role=case when $5 then 'admin' else role end where id=$1",
        [u.id, p.sub, p.picture || null, p.name || null, email === ADMIN_EMAIL]);
    } else {
      if (!(await S.config()).features.signup_enabled) return fail('Sign-ups are closed right now.');
      u = (await q("insert into users(email,password_hash,name,google_sub,avatar,role,last_login_at) values($1,$2,$3,$4,$5,$6,now()) returning *",
        [email, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 8), p.name || '', p.sub, p.picture || null, email === ADMIN_EMAIL ? 'admin' : 'user'])).rows[0];
    }
    invalidateUser(u.id);
    req.logUserId = u.id; req.logMeta = { provider: 'google', email };
    res.clearCookie('g_state');
    res.redirect('/app#token=' + sign(u));
  } catch (e) { console.error('google callback', e.message); fail('Google sign-in failed. Try again.'); }
});

app.get('/api/system-status', auth, h(async (req, res) => res.json(await int.status())));

// ---------- businesses ----------
app.get('/api/businesses', auth, h(async (req, res) => {
  const { rows } = await q('select * from businesses where user_id=$1 order by id', [req.user.id]);
  res.json(rows.map(pub));
}));
app.post('/api/businesses', auth, limit('newbiz', 20, 3600e3), h(async (req, res) => {
  const { type, name, website, city, phone, language, description } = req.body || {};
  if (!TYPES[type] || !(name || '').trim()) throw httpErr(400, 'Pick a business type and enter the business name');
  const max = (await S.config()).limits.max_businesses_per_user;
  if (max && req.user.role !== 'admin') {
    const n = (await q('select count(*)::int n from businesses where user_id=$1', [req.user.id])).rows[0].n;
    if (n >= max) throw httpErr(403, `You can add up to ${max} businesses.`);
  }
  const { rows } = await q(`insert into businesses(user_id,type,name,slug,website,city,phone,language,description)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [req.user.id, type, name.trim().slice(0, 120), slugify(name), website || null, city || null, phone || null, language || 'Hinglish', description || null]);
  res.json(pub(await SV.analyzeBusiness(rows[0])));
}));
app.get('/api/b/:bid', auth, biz, (req, res) => res.json(pub(req.biz)));
app.put('/api/b/:bid', auth, biz, h(async (req, res) => {
  const b = req.biz, d = req.body || {};
  const ap = d.autopilot ? { enabled: !!d.autopilot.enabled, hour: Math.min(23, Math.max(0, parseInt(d.autopilot.hour) || 9)) } : b.autopilot;
  const { rows } = await q('update businesses set name=$2,website=$3,city=$4,phone=$5,language=$6,description=$7,autopilot=$8 where id=$1 returning *',
    [b.id, (d.name ?? b.name) || b.name, d.website ?? b.website, d.city ?? b.city, d.phone ?? b.phone, d.language ?? b.language, d.description ?? b.description, JSON.stringify(ap)]);
  res.json(pub(rows[0]));
}));
app.post('/api/b/:bid/reanalyze', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => res.json(pub(await SV.analyzeBusiness(req.biz)))));
app.delete('/api/b/:bid', auth, biz, h(async (req, res) => { await q('delete from businesses where id=$1', [req.biz.id]); res.json({ ok: true }); }));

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
  if (!l) throw httpErr(404, 'Lead not found'); res.json(await SV.scoreLead(req.biz, l));
}));

// ---------- research ----------
app.get('/api/b/:bid/research', auth, biz, h(async (req, res) =>
  res.json((await q('select * from research where business_id=$1 order by id desc limit 40', [req.biz.id])).rows)));
app.post('/api/b/:bid/research', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => res.json(await SV.generateResearch(req.biz, (req.body?.topic || '').slice(0, 200)))));
app.delete('/api/b/:bid/research/:id', auth, biz, h(async (req, res) => { await q('delete from research where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));

// ---------- marketing / content / media ----------
app.get('/api/b/:bid/content', auth, biz, h(async (req, res) =>
  res.json((await q('select * from content where business_id=$1 order by id desc limit 100', [req.biz.id])).rows)));
app.post('/api/b/:bid/content/generate', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) =>
  res.json(await SV.generateContent(req.biz, (req.body?.idea || '').slice(0, 300), parseInt(req.body?.count) || 3))));
app.patch('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status && !['draft', 'ready', 'scheduled', 'posted'].includes(d.status)) throw httpErr(400, 'Bad status');
  const { rows } = await q('update content set status=coalesce($3,status), scheduled_for=coalesce($4,scheduled_for) where id=$1 and business_id=$2 returning *',
    [req.params.id, req.biz.id, d.status || null, d.scheduled_for || null]);
  if (!rows[0]) throw httpErr(404, 'Not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/content/:id', auth, biz, h(async (req, res) => { await q('delete from content where id=$1 and business_id=$2', [req.params.id, req.biz.id]); res.json({ ok: true }); }));
const getContent = async (req) => {
  const c = (await q('select * from content where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
  if (!c) throw httpErr(404, 'Not found'); return c;
};
app.get('/api/b/:bid/content/:id/voice', auth, biz, limit('voice', 30, 3600e3), h(async (req, res) => {
  const s = (await getContent(req)).script || {};
  const text = [s.hook, ...(s.scenes || []).map(x => x.voiceover), s.cta].filter(Boolean).join('. ');
  res.set('Content-Type', 'audio/mpeg').send(await int.voice(text));
}));
app.post('/api/b/:bid/content/:id/image', auth, biz, limit('img', 40, 3600e3), h(async (req, res) => {
  const c = await getContent(req), s = c.script || {}, sc = Number.isInteger(+req.body?.scene) ? (s.scenes || [])[+req.body.scene] : null;
  const prompt = `Vertical social media photo for ${req.biz.name} (${TYPES[req.biz.type]?.label || req.biz.type}${req.biz.city ? ', ' + req.biz.city : ''}). ${sc ? sc.visual : (s.hook || c.title)}. Bright, natural, professional, realistic, no text or logos.`;
  const img = await int.image(prompt);
  const url = await int.saveMedia(req.biz.id, c.id, 'image', sc ? +req.body.scene : null, img.mime, img.buf);
  const media = c.media || {}; media.images = [...(media.images || []), { url, scene: sc ? +req.body.scene : null }].slice(-8);
  res.json((await q('update content set media=$2 where id=$1 returning *', [c.id, JSON.stringify(media)])).rows[0]);
}));
app.post('/api/b/:bid/content/:id/video', auth, biz, limit('vid', 10, 3600e3), h(async (req, res) => {
  const c = await getContent(req), s = c.script || {};
  const prompt = `${c.title}. ${(s.scenes || []).map(x => x.visual).join('. ')}. Vertical short video for ${req.biz.name}, cinematic, smooth camera, no text.`;
  const voiceText = [s.hook, ...(s.scenes || []).map(x => x.voiceover), s.cta].filter(Boolean).join('. ');
  const job = await int.videoSubmit(prompt, s.scenes || [], voiceText, { duration: s.duration_sec || 24 });
  const media = c.media || {}; media.video = { state: 'processing', ...job, at: Date.now() };
  res.json((await q('update content set media=$2 where id=$1 returning *', [c.id, JSON.stringify(media)])).rows[0]);
}));
app.get('/api/b/:bid/content/:id/video/status', auth, biz, h(async (req, res) => {
  const c = await getContent(req), v = c.media?.video;
  if (!v || v.state !== 'processing') return res.json(c);
  // GPT compose mode: render in-process on first poll (keeps the request fast, poll interval drives progress).
  if (v.mode === 'gpt' && !v.rendered) {
    // claim the job: only one poll renders, later polls while it is running just return "processing"
    const claim = await q(`update content set media = jsonb_set(media::jsonb, '{video,rendered}', 'true'::jsonb)
      where id=$1 and business_id=$2 and (media->'video'->>'rendered')::text is distinct from 'true' returning id`,
      [c.id, req.biz.id]);
    if (!claim.rows.length) return res.json(c); // someone else is already rendering
    // progress is persisted after every step so parallel polls (and the marketing view) can show it live
    let media = { ...c.media, video: { ...v, rendered: true, step: 'images', done: 0, total: (v.scenes || []).length } };
    const upd = () => q('update content set media=$2 where id=$1', [c.id, JSON.stringify(media)]);
    try {
      const imgs = [];
      for (const [i, sc] of (v.scenes || []).entries()) {
        const p = `Vertical cinematic still for scene ${i + 1} of a social media reel for ${req.biz.name} (${TYPES[req.biz.type]?.label || req.biz.type}${req.biz.city ? ', ' + req.biz.city : ''}). ${sc.visual || sc}. ${v.style || ''} No text, no logos, no watermark.`;
        const img = await int.image(p);
        imgs.push(img);
        const iurl = await int.saveMedia(req.biz.id, c.id, 'image', i, img.mime, img.buf);
        media = { ...media, images: [...(media.images || []), { url: iurl, scene: i }].slice(-8), video: { ...media.video, done: i + 1 } };
        await upd();
      }
      let voiceBuf = null;
      if (v.voiceText) {
        media = { ...media, video: { ...media.video, step: 'voice' } }; await upd();
        try { voiceBuf = await int.voice(v.voiceText); } catch (e) { console.error('render voice:', e.message); }
      }
      media = { ...media, video: { ...media.video, step: 'compose' } }; await upd();
      const out = await int.composeVideo({ images: imgs, per: v.per || 4, voiceBuf });
      const url = await int.saveMedia(req.biz.id, c.id, 'video', null, out.mime, out.buf);
      media = { ...media, video: { state: 'ready', url, mode: 'gpt', at: Date.now(), rendered: true, size: out.buf.length } };
    } catch (e) {
      console.error('gpt video render:', e.message);
      media = { ...media, video: { state: 'failed', error: String(e.message).slice(0, 200), at: Date.now(), rendered: true } };
    }
    return res.json((await upd()).rows[0]);
  }
  const r = await int.videoPoll(v);
  if (r.state === 'processing') return res.json(c);
  const media = { ...c.media, video: r.state === 'ready' ? { state: 'ready', url: r.url, mode: v.mode } : { state: 'failed', error: r.error } };
  res.json((await q('update content set media=$2 where id=$1 returning *', [c.id, JSON.stringify(media)])).rows[0]);
}));
// stored media (AI images, rendered videos)
app.get('/m/:token', h(async (req, res) => {
  const f = await int.getMedia(String(req.params.token || '').slice(0, 64));
  if (!f) throw httpErr(404, 'Not found');
  res.set('Content-Type', f.mime).set('Content-Length', String(f.size)).set('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(f.data);
}));

// ---------- orders & payments ----------
app.get('/api/b/:bid/orders', auth, biz, h(async (req, res) =>
  res.json((await q('select * from orders where business_id=$1 order by id desc limit 200', [req.biz.id])).rows)));
app.post('/api/b/:bid/orders', auth, biz, h(async (req, res) => {
  const d = req.body || {}, amt = Number(d.amount) || 0;
  if (amt < 0) throw httpErr(400, 'Amount cannot be negative');
  const { rows } = await q('insert into orders(business_id,customer_name,customer_phone,items,amount) values($1,$2,$3,$4,$5) returning *',
    [req.biz.id, d.customer_name || null, d.customer_phone || null, d.items || null, amt]);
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
  res.json(await SV.ensurePayLink(req.biz, o));
}));

// ---------- appointments / booking automation ----------
app.get('/api/b/:bid/appointments', auth, biz, h(async (req, res) => {
  const [rows, stats, waConn] = await Promise.all([
    q(`select * from appointments where business_id=$1 order by starts_at desc limit 200`, [req.biz.id]),
    booking.stats(req.biz.id),
    wa.connection(req.biz.id)
  ]);
  res.json({ appointments: rows.rows, stats, whatsapp: waConn });
}));
app.get('/api/b/:bid/appointments/slots', auth, biz, h(async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  res.json({ date, slots: await booking.freeSlots(req.biz.id, date, req.biz.type) });
}));
app.post('/api/b/:bid/appointments', auth, biz, limit('appt', 60, 3600e3), h(async (req, res) =>
  res.json(await booking.book(req.biz, { ...req.body, source: 'dashboard' }))));
app.patch('/api/b/:bid/appointments/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.status === 'cancelled') return res.json(await booking.cancel(req.biz, +req.params.id, false));
  res.json(await booking.mark(req.biz, +req.params.id, d.status));
}));
app.delete('/api/b/:bid/appointments/:id', auth, biz, h(async (req, res) => { await booking.cancel(req.biz, +req.params.id, false); res.json({ ok: true }); }));
app.post('/api/b/:bid/appointments/:id/notify', auth, biz, limit('wan', 40, 3600e3), h(async (req, res) => {
  const a = (await q('select * from appointments where id=$1 and business_id=$2', [+req.params.id, req.biz.id])).rows[0];
  if (!a) throw httpErr(404, 'Appointment not found');
  const kind = ['confirm', 'reminder', 'today', 'noshow', 'cancelled'].includes(req.body?.kind) ? req.body.kind : 'confirm';
  await booking.notifyAppointment(req.biz, a, kind);
  res.json({ ok: true, kind });
}));

// public booking page + API (no login needed - customers use this)
app.get('/book/:slug', h(async (req, res) => {
  const b = (await q('select name,slug,type,city,phone from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) return res.status(404).send('Not found');
  const t = TYPES[b.type] || TYPES.other, e = landing.esc;
  res.set('Cache-Control', 'no-cache').send(`<!doctype html><html lang="en"><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Book - ${e(b.name)}</title><style>
:root{--a:${b.type === 'clinic' || b.type === 'hospital' ? '#0b8a96' : b.type === 'salon' ? '#c2477a' : b.type === 'gym' ? '#16a34a' : b.type === 'cafe' ? '#b45309' : b.type === 'restaurant' ? '#d3361b' : '#2d5bff'}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui;background:#f5f7f9;color:#111}
.wrap{max-width:520px;margin:0 auto;padding:24px 16px 60px}
.card{background:#fff;border:1px solid #e3e8ee;border-radius:14px;padding:20px;margin-bottom:14px}
h1{font-size:22px;margin:0 0 2px}h2{font-size:17px;margin:0 0 10px}.mu{color:#64748b;font-size:14px}
input,select,textarea{width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;margin:4px 0 10px}
button{background:var(--a);color:#fff;border:0;padding:12px 16px;border-radius:9px;font-weight:700;font-size:16px;cursor:pointer;width:100%}
button:disabled{opacity:.5}.slots{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0 12px}
.slot{padding:9px 2px;border:1.5px solid #cbd5e1;border-radius:8px;background:#fff;text-align:center;cursor:pointer;font-weight:600}
.slot.on{border-color:var(--a);background:var(--a);color:#fff}.slot.off{opacity:.35;cursor:not-allowed;text-decoration:line-through}
.days{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0 12px}
.day{padding:9px 2px;border:1.5px solid #cbd5e1;border-radius:8px;background:#fff;text-align:center;cursor:pointer}
.day.on{border-color:var(--a);background:var(--a);color:#fff}.ok{color:#059669;font-weight:700}.err{color:#dc2626;font-weight:700}
label{font-size:13px;color:#475569;font-weight:600}
</style></head><body><div class=wrap>
<div class=card><h1>${t.icon} ${e(b.name)}</h1><p class=mu>${e(t.label)}${b.city ? ' · ' + e(b.city) : ''} · Book your slot online, confirmation WhatsApp par aa jayega.</p></div>
<div class=card id=main><h2>Pick a day</h2><div class=days id=days></div><h2>Pick a time</h2><div class=slots id=slots></div>
<form id=f style="display:none"><label>Your name</label><input name=name required>
<label>WhatsApp number</label><input name=phone required placeholder="10-digit mobile" inputmode=tel>
<label>${b.type === 'clinic' || b.type === 'hospital' ? 'Doctor / department' : 'Service'}</label><input name=service placeholder="${b.type === 'clinic' || b.type === 'hospital' ? 'e.g. Dr. Sharma, general' : 'e.g. ' + e(t.orders.split(' ')[0])}">
<label>Anything we should know?</label><textarea name=notes rows=2></textarea>
<button id=go>Confirm booking</button><p id=m></p></form></div>
<script>
const days=[...Array(10)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()+i);return d});
let day=0,slot=null;
const fmt=d=>d.toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short'});
const iso=d=>d.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
function drawDays(){document.getElementById('days').innerHTML=days.map((d,i)=>'<div class="day'+(i===day?' on':'')+'" data-i="'+i+'">'+fmt(d)+'</div>').join('')}
async function loadSlots(){const r=await fetch('/api/public/book/${e(b.slug)}/slots?date='+iso(days[day]));const s=await r.json();
document.getElementById('slots').innerHTML=(s.slots||[]).map(x=>'<div class="slot'+(x.taken?' off':'')+'" data-s="'+x.slot+'" data-t="'+x.taken+'">'+x.slot+'</div>').join('')||'<p class=mu>No slots left that day.</p>';
document.querySelectorAll('.slot:not(.off)').forEach(el=>el.onclick=()=>{document.querySelectorAll('.slot').forEach(x=>x.classList.remove('on'));el.classList.add('on');slot=el.dataset.s;document.getElementById('f').style.display='block';document.getElementById('f').scrollIntoView({behavior:'smooth'})});}
document.getElementById('days').onclick=e=>{const d=e.target.closest('.day');if(!d)return;day=+d.dataset.i;slot=null;drawDays();loadSlots()};
drawDays();loadSlots();
document.getElementById('f').onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target));fd.date=iso(days[day]);fd.slot=slot;
if(!slot){document.getElementById('m').className='err';document.getElementById('m').textContent='Pehle time slot chuniye.';return}
const b=document.getElementById('go');b.disabled=true;b.textContent='Booking...';
const r=await fetch('/api/public/book/${e(b.slug)}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fd)});
const d=await r.json();b.disabled=false;b.textContent='Confirm booking';
document.getElementById('m').className=d.ok?'ok':'err';
document.getElementById('m').textContent=d.ok?'✅ Booked! Confirmation WhatsApp par bhej diya gaya hai.':'⚠️ '+d.error};
</script></div></body></html>`);
}));
app.get('/api/public/book/:slug/slots', h(async (req, res) => {
  const b = (await q('select id,type from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) throw httpErr(404, 'Not found');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  res.json({ date, slots: await booking.freeSlots(b.id, date, b.type) });
}));
app.post('/api/public/book/:slug', limit('book', 20, 3600e3), h(async (req, res) => {
  const b = (await q('select * from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) throw httpErr(404, 'Not found');
  const a = await booking.book(b, { ...req.body, source: 'booking page' });
  res.json({ ok: true, id: a.id, when: booking.ist(a.starts_at) });
}));

// ---------- notes ----------
app.get('/api/b/:bid/notes', auth, biz, h(async (req, res) =>
  res.json((await q('select * from notes where business_id=$1 order by pinned desc, created_at desc limit 200', [req.biz.id])).rows)));
app.post('/api/b/:bid/notes', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (!(d.body || '').trim()) throw httpErr(400, 'Note text required');
  res.json((await q('insert into notes(business_id,customer_name,customer_phone,body,pinned) values($1,$2,$3,$4,$5) returning *',
    [req.biz.id, (d.customer_name || '').slice(0, 120) || null, (d.customer_phone || '').slice(0, 30) || null, String(d.body).slice(0, 2000), !!d.pinned])).rows[0]);
}));
app.patch('/api/b/:bid/notes/:id', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  const { rows } = await q('update notes set pinned=coalesce($3,pinned) where id=$1 and business_id=$2 returning *', [+req.params.id, req.biz.id, d.pinned === undefined ? null : !!d.pinned]);
  if (!rows[0]) throw httpErr(404, 'Note not found'); res.json(rows[0]);
}));
app.delete('/api/b/:bid/notes/:id', auth, biz, h(async (req, res) => { await q('delete from notes where id=$1 and business_id=$2', [+req.params.id, req.biz.id]); res.json({ ok: true }); }));

// ---------- prescriptions (clinic / hospital) ----------
app.get('/api/b/:bid/prescriptions', auth, biz, h(async (req, res) =>
  res.json((await q('select * from prescriptions where business_id=$1 order by id desc limit 200', [req.biz.id])).rows)));
app.post('/api/b/:bid/prescriptions', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (!(d.patient_name || '').trim()) throw httpErr(400, 'Patient name required');
  const meds = Array.isArray(d.medicines) ? d.medicines.slice(0, 15).map(m => ({ name: String(m.name || '').slice(0, 120), dose: String(m.dose || '').slice(0, 80), when: String(m.when || '').slice(0, 80) })) : [];
  res.json((await q(`insert into prescriptions(business_id,patient_name,patient_phone,age,gender,diagnosis,medicines,advice,followup,doctor)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [req.biz.id, String(d.patient_name).slice(0, 120), (d.patient_phone || '').slice(0, 30) || null,
      Number.isInteger(+d.age) && +d.age > 0 ? Math.min(120, +d.age) : null, ['male', 'female', 'other'].includes(d.gender) ? d.gender : null,
      (d.diagnosis || '').slice(0, 500) || null, JSON.stringify(meds), (d.advice || '').slice(0, 1000) || null,
      /^\d{4}-\d{2}-\d{2}$/.test(d.followup || '') ? d.followup : null, (d.doctor || '').slice(0, 120) || null])).rows[0]);
}));
app.delete('/api/b/:bid/prescriptions/:id', auth, biz, h(async (req, res) => { await q('delete from prescriptions where id=$1 and business_id=$2', [+req.params.id, req.biz.id]); res.json({ ok: true }); }));
app.post('/api/b/:bid/prescriptions/:id/whatsapp', auth, biz, limit('wan', 40, 3600e3), h(async (req, res) => {
  const rx = (await q('select * from prescriptions where id=$1 and business_id=$2', [+req.params.id, req.biz.id])).rows[0];
  if (!rx) throw httpErr(404, 'Prescription not found');
  if (!rx.patient_phone) throw httpErr(400, 'Patient phone missing on this prescription');
  const meds = (rx.medicines || []).map((m, i) => `${i + 1}. ${m.name}${m.dose ? ' - ' + m.dose : ''}${m.when ? ' (' + m.when + ')' : ''}`).join('\n');
  const text = `🩺 ${req.biz.name} - Prescription\n\nPatient: ${rx.patient_name}\n${rx.diagnosis ? 'Diagnosis: ' + rx.diagnosis + '\n' : ''}\nMedicines:\n${meds || '-'}\n${rx.advice ? '\nAdvice: ' + rx.advice + '\n' : ''}${rx.followup ? 'Follow-up: ' + rx.followup + '\n' : ''}${rx.doctor ? '\n— ' + rx.doctor : ''}`;
  await wa.sendBusiness(req.biz.id, rx.patient_phone, text, 'prescription', rx.id);
  res.json({ ok: true });
}));

// ---------- WhatsApp connection (per business) ----------
app.get('/api/b/:bid/whatsapp', auth, biz, h(async (req, res) => {
  const c = await wa.connection(req.biz.id);
  const msgs = (await q('select id,to_phone,body,kind,status,provider,error,created_at from whatsapp_messages where business_id=$1 order by id desc limit 50', [req.biz.id])).rows;
  res.json({ connection: c, messages: msgs });
}));
app.put('/api/b/:bid/whatsapp', auth, biz, h(async (req, res) => {
  const d = req.body || {};
  if (d.provider && !['meta', 'third_party'].includes(d.provider)) throw httpErr(400, 'Provider must be meta or third_party');
  res.json(await wa.saveConnection(req.biz.id, d));
}));
app.post('/api/b/:bid/whatsapp/verify', auth, biz, limit('wav', 10, 3600e3), h(async (req, res) => res.json(await wa.verify(req.biz.id))));
app.post('/api/b/:bid/whatsapp/send', auth, biz, limit('wan', 40, 3600e3), h(async (req, res) => {
  const d = req.body || {};
  if (!d.to || !d.text) throw httpErr(400, 'to and text required');
  await wa.sendBusiness(req.biz.id, d.to, d.text, 'manual');
  res.json({ ok: true });
}));
// Meta webhook: verification (GET) + inbound events (POST)
app.get('/api/whatsapp/webhook', (req, res) => {
  if (process.env.WHATSAPP_VERIFY_TOKEN && req.query['hub.verify_token'] === process.env.WHATSAPP_VERIFY_TOKEN)
    return res.status(200).send(req.query['hub.challenge']);
  res.sendStatus(403);
});
app.post('/api/whatsapp/webhook', async (req, res) => {
  try {
    const bid = await wa.webhookUser(req.query.verify, req.body);
    if (bid) {
      const b = (await q('select * from businesses where id=$1', [bid])).rows[0];
      const val = ((req.body.entry || [])[0]?.changes || [])[0]?.value || {};
      for (const m of (val.messages || [])) {
        if (!m.from) continue;
        const txt = (m.text?.body || '').toLowerCase();
        if (/^(cancel|cancel karna|cancel karo)\b/.test(txt)) {
          const a = (await q(`select * from appointments where business_id=$1 and customer_phone=$2 and status in ('booked','confirmed') and starts_at > now() - interval '1 day' order by starts_at limit 1`, [bid, wa.cleanPhone(m.from)])).rows[0];
          if (a) await booking.cancel(b, a.id, true).catch(() => { });
        }
      }
    }
  } catch (e) { console.error('wa webhook', e.message); }
  res.sendStatus(200);
});

// ---------- Instagram (business owner connects their account) ----------
const ig = require('./lib/instagram');
app.get('/api/b/instagram/callback', (req, res) => ig.oauthCallback(req, res)); // must be above /api/b/:bid routes
app.get('/api/b/:bid/instagram', auth, biz, h(async (req, res) => res.json({ connection: await ig.connection(req.biz.id) })));
app.post('/api/b/:bid/instagram', auth, biz, limit('igs', 30, 3600e3), h(async (req, res) =>
  res.json({ connection: await ig.saveManual(req.biz.id, req.body?.username) })));
app.post('/api/b/:bid/instagram/refresh', auth, biz, limit('igs', 30, 3600e3), h(async (req, res) => {
  const c = await ig.connection(req.biz.id);
  if (!c?.username) throw httpErr(400, 'No Instagram account connected yet');
  const prof = await ig.publicProfile(c.username);
  if (prof.username) await q('update instagram_connections set full_name=coalesce($2,full_name), profile_pic=coalesce($3,profile_pic), media_count=coalesce($4,media_count), followers=coalesce($5,followers), last_check=now(), last_check_note=\'Refreshed\' where business_id=$1',
    [req.biz.id, prof.full_name || null, prof.profile_pic || null, prof.media_count || null, prof.followers || null]);
  return res.json({ connection: await ig.connection(req.biz.id) });
}));
app.get('/api/b/:bid/instagram/connect', (req, res, next) => {
  // plain link navigation: accept the dashboard token from the query string too
  if (!req.headers.authorization && req.query.token) req.headers.authorization = 'Bearer ' + String(req.query.token).slice(0, 200);
  next();
}, auth, biz, (req, res) => ig.oauthStart(req, res, req.biz.id));
app.delete('/api/b/:bid/instagram', auth, biz, h(async (req, res) => res.json(await ig.disconnect(req.biz.id))));

// ---------- Facebook (business owner connects their page) ----------
const fb = require('./lib/facebook');
app.get('/api/b/facebook/callback', (req, res) => fb.oauthCallback(req, res)); // must be above /api/b/:bid routes
app.get('/api/b/:bid/facebook', auth, biz, h(async (req, res) => res.json({ connection: await fb.connection(req.biz.id) })));
app.post('/api/b/:bid/facebook', auth, biz, limit('fbs', 30, 3600e3), h(async (req, res) =>
  res.json({ connection: await fb.saveManual(req.biz.id, req.body?.page || req.body?.username) })));
app.post('/api/b/:bid/facebook/refresh', auth, biz, limit('fbs', 30, 3600e3), h(async (req, res) => {
  const c = await fb.connection(req.biz.id);
  if (!c) throw httpErr(400, 'No Facebook page connected yet');
  res.json({ connection: await fb.refresh(req.biz.id) });
}));
app.get('/api/b/:bid/facebook/connect', (req, res, next) => {
  if (!req.headers.authorization && req.query.token) req.headers.authorization = 'Bearer ' + String(req.query.token).slice(0, 200);
  next();
}, auth, biz, (req, res) => fb.oauthStart(req, res, req.biz.id));
app.delete('/api/b/:bid/facebook', auth, biz, h(async (req, res) => res.json(await fb.disconnect(req.biz.id))));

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
app.post('/api/b/:bid/audience/plan', auth, biz, limit('ai', 30, 3600e3), h(async (req, res) => res.json(await SV.growthPlan(req.biz))));

// ---------- autopilot ----------
app.get('/api/b/:bid/autopilot', auth, biz, h(async (req, res) =>
  res.json({ settings: req.biz.autopilot, runs: (await q('select * from autopilot_runs where business_id=$1 order by id desc limit 15', [req.biz.id])).rows })));
app.post('/api/b/:bid/autopilot/run', auth, biz, limit('ap', 10, 3600e3), h(async (req, res) => res.json(await runAutopilot(req.biz))));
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
app.get('/capture/:slug', h(async (req, res) => {
  const b = (await q('select name,slug from businesses where slug=$1', [req.params.slug])).rows[0];
  if (!b) return res.status(404).send('Not found');
  const e = landing.esc;
  res.send(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${e(b.name)}</title>
<style>body{font:16px system-ui;background:#f3f5f7;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;padding:24px;border-radius:14px;width:min(92vw,380px);display:grid;gap:10px;box-shadow:0 1px 3px #0002}input,textarea,button{font:inherit;padding:11px;border:1px solid #cdd3da;border-radius:8px}button{background:#2f5bff;color:#fff;border:0;font-weight:600}h2{margin:0 0 4px}</style>
<form id=f><h2>${e(b.name)}</h2><input name=name placeholder="Your name" required><input name=phone placeholder="Phone / WhatsApp" required><textarea name=notes placeholder="What do you need?" rows=3></textarea><button>Send</button><small id=m></small></form>
<script>f.onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/public/lead/${e(b.slug)}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});m.textContent=r.ok?'Thanks! We will contact you soon.':'Something went wrong, try again.';if(r.ok)f.reset()}</script>`);
}));

// ---------- admin ----------
app.use('/api/admin', auth, requireAdmin, require('./routes/admin'));

// ---------- pages ----------
const pubDir = path.join(__dirname, 'public');
app.get('/', h(async (req, res) => {
  const [home, cfg] = await Promise.all([S.home(), S.config()]);
  res.set('Cache-Control', 'no-cache').send(landing.render(home, { announcement: cfg.features.announcement }));
}));
app.get('/app', (req, res) => res.sendFile(path.join(pubDir, 'index.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(pubDir, 'admin.html')));
app.use(express.static(pubDir, { index: false }));
app.use((req, res) => req.path.startsWith('/api') ? res.status(404).json({ error: 'Not found' }) : res.redirect('/'));

// Admin account from env (ADMIN_EMAIL + ADMIN_PASSWORD). Existing account is only promoted, password is not overwritten
// unless ADMIN_PASSWORD_RESET=1.
async function bootstrapAdmin() {
  if (!ADMIN_EMAIL) return;
  const ex = (await q('select id from users where email=$1', [ADMIN_EMAIL])).rows[0];
  if (ex) {
    await q("update users set role='admin', status='active' where id=$1", [ex.id]);
    if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD_RESET === '1')
      await q('update users set password_hash=$2 where id=$1', [ex.id, await bcrypt.hash(process.env.ADMIN_PASSWORD, 10)]);
  } else if (process.env.ADMIN_PASSWORD) {
    await q("insert into users(email,password_hash,name,role) values($1,$2,'Admin','admin')", [ADMIN_EMAIL, await bcrypt.hash(process.env.ADMIN_PASSWORD, 10)]);
    console.log('Admin account created for', ADMIN_EMAIL);
  }
}

const port = process.env.PORT || 3000;
migrate().then(bootstrapAdmin).then(() => {
  startScheduler();
  app.listen(port, () => {
    console.log('Upness.ai running on :' + port);
    // Self-keepalive: Render free plan spins the service down after 15 min without traffic,
    // and the first request after wake-up gets a 502. Ping ourselves every 10 min to stay up.
    // Uses PUBLIC_URL when set, else the host of the last real request (works even if PUBLIC_URL is unset).
    // Set KEEPALIVE=0 to disable (e.g. on paid plans where it is unnecessary).
    if (process.env.KEEPALIVE !== '0') {
      let lastHost = process.env.PUBLIC_URL || '';
      app.use((req, res, next) => { if (!lastHost) lastHost = `${req.protocol}://${req.get('host')}`; next(); });
      const ping = () => {
        if (!lastHost) return; // no host known yet - nothing to ping
        fetch(lastHost.replace(/\/$/, '') + '/healthz', { signal: AbortSignal.timeout(30000) })
          .then(r => { if (!r.ok) console.warn('keepalive ping returned', r.status); })
          .catch(e => console.warn('keepalive ping failed:', e.message));
      };
      setInterval(ping, 10 * 60 * 1000).unref();
      console.log('keepalive: every 10 min' + (lastHost ? ' -> ' + lastHost + '/healthz' : ' (host learned from first request)'));
    }
    if (process.env.AUTO_HEAL_MODELS !== '0') setTimeout(() => require('./lib/llm').heal().then(r => console.log('AI model heal', JSON.stringify(r.map(x => x.section + ':' + (x.ok ? (x.switched ? 'switched->' + x.provider + '/' + x.model : 'ok') : 'FAILED'))))).catch(e => console.error('heal', e.message)), 20000);
    if (process.env.SELFTEST_ON_BOOT === '1') setTimeout(() => require('./lib/selftest').run({ deep: process.env.SELFTEST_DEEP === '1' }), 8000);
  });
}).catch(e => { console.error('Startup failed:', e.message); process.exit(1); });
