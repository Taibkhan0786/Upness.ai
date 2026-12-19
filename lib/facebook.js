// Facebook page connect. Two ways (mirrors Instagram):
//  1. OAuth ("Login with Facebook" / Facebook Login for Business) - page list, followers and
//     a long-lived page token are fetched live.
//  2. Manual - owner just enters their page URL or username; public og: meta is fetched
//     best-effort and the page is stored for captions / booking-link / growth workflows.
const S = require('./settings');
const { q } = require('./db');

const cleanPage = u => String(u || '').trim()
  .replace(/^(https?:\/\/)?(www\.|m\.|web\.|mbasic\.)?(facebook|fb)\.(com|me)\//i, '')
  .split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
const validPage = u => /^[a-z0-9._\-]{3,60}$/.test(u);

// ---------- connection state (per business) ----------
async function connection(bid) {
  const { rows } = await q('select * from facebook_connections where business_id=$1', [bid]);
  const c = rows[0] || null;
  if (c) delete c.token; // never expose
  return c;
}

// Best-effort public page info from og: meta tags (no credentials needed, often blocked - fine).
async function publicPageMeta(username) {
  try {
    const r = await fetch(`https://www.facebook.com/${encodeURIComponent(username)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' },
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return {};
    const html = (await r.text()).slice(0, 250000);
    const meta = p => {
      const m = html.match(new RegExp(`<meta[^>]+property="${p}"[^>]+content="([^"]*)"`, 'i')) ||
        html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+property="${p}"`, 'i'));
      return m ? m[1] : null;
    };
    return { page_name: meta('og:title'), profile_pic: meta('og:image'), description: meta('og:description') };
  } catch { return {}; }
}

async function saveManual(bid, input) {
  const username = cleanPage(input);
  if (!validPage(username) || username === 'profile.php')
    throw Object.assign(new Error('Facebook page ka URL ya username daaliye (jaise facebook.com/yourpage)'), { status: 400 });
  const meta = await publicPageMeta(username).catch(() => ({}));
  await q(`insert into facebook_connections(business_id,provider,username,page_name,page_url,profile_pic,description,status,last_check,last_check_note,updated_at)
    values($1,'manual',$2,$3,$4,$5,$6,'connected',now(),'Saved by owner',now())
    on conflict (business_id) do update set provider='manual', username=$2, page_name=coalesce($3,facebook_connections.page_name),
      page_url=$4, profile_pic=coalesce($5,facebook_connections.profile_pic), description=coalesce($6,facebook_connections.description),
      status='connected', last_check=now(), last_check_note='Saved by owner', updated_at=now()`,
    [bid, username, meta.page_name || null, `https://facebook.com/${username}`, meta.profile_pic || null, meta.description || null]);
  return connection(bid);
}

// ---------- OAuth (Facebook app: client id + secret from admin credentials) ----------
function redirectUri(req) {
  const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  return base + '/api/b/facebook/callback';
}

async function oauthStart(req, res, bid) {
  const id = await S.secret('facebook_client_id'), sec = await S.secret('facebook_client_secret');
  if (!id || !sec) return res.redirect('/app?error=' + encodeURIComponent('Facebook login is not set up yet. Ask the Upness team, or connect your page manually with its URL.'));
  const state = require('jsonwebtoken').sign({ bid, n: require('crypto').randomBytes(6).toString('hex') }, require('./auth').SECRET, { expiresIn: '10m' });
  res.cookie('fb_state', state, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 600e3 });
  const u = new URL('https://www.facebook.com/v21.0/dialog/oauth');
  u.search = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri(req), state,
    scope: 'pages_show_list,pages_read_engagement', response_type: 'code'
  }).toString();
  res.redirect(u.toString());
}

async function oauthCallback(req, res) {
  const fail = m => res.redirect('/app?error=' + encodeURIComponent(m));
  try {
    const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(a => a[0]));
    if (req.query.error) return fail('Facebook connect was cancelled');
    if (!req.query.state || req.query.state !== cookie.fb_state) return fail('Facebook session expired. Try again.');
    const st = require('jsonwebtoken').verify(req.query.state, require('./auth').SECRET);
    const id = await S.secret('facebook_client_id'), sec = await S.secret('facebook_client_secret');
    // 1. code -> short-lived user token
    const tu = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
    tu.search = new URLSearchParams({ client_id: id, client_secret: sec, redirect_uri: redirectUri(req), code: String(req.query.code || '') }).toString();
    const tr = await fetch(tu, { signal: AbortSignal.timeout(15000) });
    const t = await tr.json();
    if (!tr.ok || !t.access_token) return fail('Facebook login failed. ' + (t.error?.message || ''));
    // 2. short-lived -> long-lived user token (page tokens from it are long-lived too)
    let userToken = t.access_token;
    const lu = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
    lu.search = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: id, client_secret: sec, fb_exchange_token: userToken }).toString();
    const lr = await fetch(lu, { signal: AbortSignal.timeout(15000) });
    const lt = await lr.json().catch(() => ({}));
    if (lt.access_token) userToken = lt.access_token;
    // 3. user's pages (name, category, followers, page token)
    const pr = await fetch(`https://graph.facebook.com/v21.0/me/accounts?fields=name,username,category,fan_count,picture{url}&limit=25&access_token=${encodeURIComponent(userToken)}`,
      { signal: AbortSignal.timeout(15000) });
    const p = await pr.json();
    if (!pr.ok || !p.data?.length) return fail('No Facebook page found on this account. ' + (p.error?.message || 'Make sure the page is added to your Facebook account.'));
    const prev = await connection(st.bid);
    const page = (prev?.username && p.data.find(x => x.username === prev.username)) || p.data[0];
    await q(`insert into facebook_connections(business_id,provider,page_id,username,page_name,page_url,category,profile_pic,followers,token,token_type,status,last_check,last_check_note,updated_at)
      values($1,'oauth',$2,$3,$4,$5,$6,$7,$8,$9,'long_lived','connected',now(),'Verified via Facebook login',now())
      on conflict (business_id) do update set provider='oauth', page_id=$2, username=coalesce($3,facebook_connections.username), page_name=$4, page_url=$5,
        category=$6, profile_pic=coalesce($7,facebook_connections.profile_pic), followers=coalesce($8,facebook_connections.followers),
        token=$9, token_type='long_lived', status='connected', last_check=now(), last_check_note='Verified via Facebook login', updated_at=now()`,
      [st.bid, String(page.id || ''), page.username || null, page.name || '', page.username ? `https://facebook.com/${page.username}` : null,
        page.category || null, page.picture?.data?.url || null, page.fan_count ?? null, page.access_token || '']);
    res.clearCookie('fb_state');
    res.redirect('/app#facebook=connected');
  } catch (e) {
    console.error('facebook callback', e.message);
    fail('Facebook connect failed. Try again.');
  }
}

// Refresh followers/name. OAuth: live from Graph API; manual: best-effort og: meta.
async function refresh(bid) {
  const c = (await q('select * from facebook_connections where business_id=$1', [bid])).rows[0];
  if (!c) return connection(bid);
  if (c.provider === 'oauth' && c.token && c.page_id) {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.page_id)}?fields=name,category,fan_count,picture{url}&access_token=${encodeURIComponent(c.token)}`,
      { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    if (!r.ok) throw Object.assign(new Error('Facebook refresh failed: ' + (d.error?.message || r.status)), { status: 502 });
    await q(`update facebook_connections set page_name=coalesce($2,page_name), category=coalesce($3,category), followers=coalesce($4,followers),
      profile_pic=coalesce($5,profile_pic), last_check=now(), last_check_note='Refreshed' where business_id=$1`,
      [bid, d.name || null, d.category || null, d.fan_count ?? null, d.picture?.data?.url || null]);
  } else {
    const meta = await publicPageMeta(c.username || '').catch(() => ({}));
    await q(`update facebook_connections set page_name=coalesce($2,page_name), profile_pic=coalesce($3,profile_pic),
      last_check=now(), last_check_note='Refreshed (public info)' where business_id=$1`, [bid, meta.page_name || null, meta.profile_pic || null]);
  }
  return connection(bid);
}

async function disconnect(bid) {
  await q('delete from facebook_connections where business_id=$1', [bid]);
  return { ok: true };
}

module.exports = { connection, saveManual, disconnect, oauthStart, oauthCallback, refresh, publicPageMeta, cleanPage, validPage };
