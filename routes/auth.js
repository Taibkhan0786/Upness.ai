// Email/password + Google OAuth 2.0 (authorization-code flow, server side)
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { q } = require('../lib/db');
const S = require('../lib/settings');
const { log } = require('../lib/log');
const { sign, auth } = require('../lib/authz');
const { httpErr, h, limit, baseUrl } = require('../lib/web');

const r = express.Router();
const isAdminEmail = e => !!process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.toLowerCase() === String(e).toLowerCase();
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const pubUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, avatar: u.avatar });

async function touch(id) { await q('update users set last_login_at=now(), login_count=coalesce(login_count,0)+1 where id=$1', [id]); }

r.get('/config', h(async (req, res) => {
  const g = await S.site('general');
  res.json({ siteName: g.siteName, signupEnabled: g.signupEnabled, maintenance: g.maintenance, google: !!(await S.cred('google_client_id')) && !!(await S.cred('google_client_secret')) });
}));

r.post('/register', limit('reg', 10, 3600e3), h(async (req, res) => {
  const g = await S.site('general');
  if (!g.signupEnabled) throw httpErr(403, 'Signups are closed right now.');
  const { email, password, name } = req.body || {};
  if (!/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 6) throw httpErr(400, 'Valid email and password (6+ characters) required');
  try {
    const { rows } = await q('insert into users(email,password_hash,name,role,last_login_at,login_count) values($1,$2,$3,$4,now(),1) returning id,email,name,role,avatar',
      [email.toLowerCase(), await bcrypt.hash(password, 10), String(name || '').slice(0, 80), isAdminEmail(email) ? 'admin' : 'user']);
    log('signup', { userId: rows[0].id, ip: req.ip, detail: { method: 'email' } });
    res.json({ token: sign(rows[0]), user: pubUser(rows[0]) });
  } catch (e) { if (e.code === '23505') throw httpErr(409, 'Email already registered'); throw e; }
}));

r.post('/login', limit('login', 20, 900e3), h(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await q('select * from users where email=$1', [(email || '').toLowerCase()]);
  const u = rows[0];
  if (u && !u.password_hash) throw httpErr(400, 'This account uses Google sign-in. Press "Continue with Google".');
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) { log('login_failed', { userId: u?.id, ip: req.ip, detail: { email: String(email || '').slice(0, 120) } }); throw httpErr(401, 'Wrong email or password'); }
  if (u.status !== 'active') throw httpErr(403, 'Your account is suspended. Contact support.');
  await touch(u.id); log('login', { userId: u.id, ip: req.ip, detail: { method: 'email' } });
  res.json({ token: sign(u), user: pubUser(u) });
}));

r.get('/me', auth, h(async (req, res) => res.json(pubUser(req.user))));

// ---- Google ----
const redirectUri = req => baseUrl(req) + '/api/auth/google/callback';
r.get('/google', limit('goog', 40, 900e3), h(async (req, res) => {
  const id = await S.cred('google_client_id');
  if (!id || !(await S.cred('google_client_secret'))) return res.redirect('/app#error=' + encodeURIComponent('Google sign-in is not set up yet.'));
  const state = crypto.randomBytes(18).toString('hex');
  res.setHeader('Set-Cookie', `g_state=${state}; HttpOnly; Path=/api/auth/google; Max-Age=600; SameSite=Lax${req.secure ? '; Secure' : ''}`);
  const p = new URLSearchParams({ client_id: id, redirect_uri: redirectUri(req), response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' });
  res.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}));

r.get('/google/callback', h(async (req, res) => {
  const fail = m => res.redirect('/app#error=' + encodeURIComponent(m));
  res.setHeader('Set-Cookie', 'g_state=; HttpOnly; Path=/api/auth/google; Max-Age=0; SameSite=Lax');
  if (req.query.error) return fail('Google sign-in was cancelled.');
  const st = cookies(req).g_state;
  if (!st || !req.query.state || st.length !== String(req.query.state).length || !crypto.timingSafeEqual(Buffer.from(st), Buffer.from(String(req.query.state)))) return fail('Sign-in expired. Please try again.');
  if (!req.query.code) return fail('Google did not return a code.');
  try {
    const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: String(req.query.code), client_id: await S.cred('google_client_id'), client_secret: await S.cred('google_client_secret'), redirect_uri: redirectUri(req), grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(15000) })).json();
    if (!tok.access_token) { console.error('google token error', tok.error, tok.error_description); return fail('Google sign-in failed. Ask the admin to check the Google credentials.'); }
    const info = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + tok.access_token }, signal: AbortSignal.timeout(15000) })).json();
    if (!info.sub || !info.email || info.email_verified === false) return fail('Your Google email is not verified.');
    const email = info.email.toLowerCase();
    let u = (await q('select * from users where google_id=$1', [info.sub])).rows[0] || (await q('select * from users where email=$1', [email])).rows[0];
    let isNew = false;
    if (!u) {
      if (!(await S.site('general')).signupEnabled) return fail('Signups are closed right now.');
      u = (await q('insert into users(email,name,google_id,avatar,role) values($1,$2,$3,$4,$5) returning *', [email, String(info.name || '').slice(0, 80), info.sub, info.picture || null, isAdminEmail(email) ? 'admin' : 'user'])).rows[0];
      isNew = true;
    } else {
      if (u.status !== 'active') return fail('Your account is suspended. Contact support.');
      u = (await q('update users set google_id=coalesce(google_id,$2), avatar=coalesce($3,avatar), name=coalesce(nullif(name,\'\'),$4), role=case when $5 then \'admin\' else role end where id=$1 returning *',
        [u.id, info.sub, info.picture || null, String(info.name || '').slice(0, 80), isAdminEmail(email)])).rows[0];
    }
    await touch(u.id); log(isNew ? 'signup' : 'login', { userId: u.id, ip: req.ip, detail: { method: 'google' } });
    res.redirect('/app#token=' + sign(u));
  } catch (e) { console.error('google callback', e.message); fail('Google sign-in failed. Try again.'); }
}));

module.exports = r;
module.exports.redirectUri = redirectUri;
