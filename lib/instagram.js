// Instagram business account connect. Two ways:
//  1. OAuth (Instagram "Login with Instagram" / Instagram Graph API app) - profile is fetched live.
//  2. Manual - owner just enters their @username; we fetch the public profile pic via oEmbed-ish
//     lookup (no token needed) and store the handle for content publishing workflows.
const S = require('./settings');
const { q } = require('./db');

const cleanHandle = u => String(u || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '').replace(/^@/, '').toLowerCase();
const validHandle = u => /^[a-z0-9._]{1,30}$/.test(u);

// ---------- connection state (per business) ----------
async function connection(bid) {
  const { rows } = await q('select * from instagram_connections where business_id=$1', [bid]);
  const c = rows[0] || null;
  if (c) delete c.token; // never expose
  return c;
}

async function saveManual(bid, username) {
  const handle = cleanHandle(username);
  if (!validHandle(handle)) throw Object.assign(new Error('Enter a valid Instagram @username (letters, numbers, dot, underscore)'), { status: 400 });
  const profile = await publicProfile(handle).catch(() => ({}));
  await q(`insert into instagram_connections(business_id,provider,username,full_name,profile_pic,media_count,followers,status,last_check,last_check_note,updated_at)
    values($1,'manual',$2,$3,$4,$5,$6,'connected',now(),'Saved by owner',now())
    on conflict (business_id) do update set provider='manual', username=$2, full_name=coalesce($3,instagram_connections.full_name),
      profile_pic=coalesce($4,instagram_connections.profile_pic), media_count=coalesce($5,instagram_connections.media_count),
      followers=coalesce($6,instagram_connections.followers), status='connected', last_check=now(), last_check_note='Saved by owner', updated_at=now()`,
    [bid, handle, profile.full_name || null, profile.profile_pic || null, profile.media_count || null, profile.followers || null]);
  return connection(bid);
}

// Public profile lookup (best-effort, no credentials needed).
async function publicProfile(handle) {
  try {
    const r = await fetch(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(handle)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', 'x-ig-app-id': '936619743392459' },
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) return {};
    const d = await r.json();
    const u = d?.data?.user;
    if (!u) return {};
    return {
      ig_user_id: String(u.id || ''), username: u.username || handle, full_name: (u.full_name || '').slice(0, 120),
      profile_pic: u.profile_pic_url || null, media_count: u.edge_owner_to_timeline_media?.count || null,
      followers: u.edge_followed_by?.count || null, account_type: u.is_business ? 'business' : u.is_professional_account ? 'professional' : 'personal'
    };
  } catch { return {}; }
}

// ---------- OAuth (Instagram app: client id + secret from admin credentials) ----------
function redirectUri(req) {
  const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  return base + '/api/b/instagram/callback';
}

async function oauthStart(req, res, bid) {
  const id = await S.secret('instagram_client_id'), sec = await S.secret('instagram_client_secret');
  if (!id || !sec) return res.redirect('/app?error=' + encodeURIComponent('Instagram login is not set up yet. Ask the Upness team, or connect manually with your @username.'));
  const state = require('jsonwebtoken').sign({ bid, n: require('crypto').randomBytes(6).toString('hex') }, require('./auth').SECRET, { expiresIn: '10m' });
  res.cookie('ig_state', state, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 600e3 });
  const u = new URL('https://api.instagram.com/oauth/authorize');
  u.search = new URLSearchParams({ client_id: id, redirect_uri: redirectUri(req), response_type: 'code', scope: 'instagram_business_basic', state }).toString();
  res.redirect(u.toString());
}

async function oauthCallback(req, res) {
  const fail = m => res.redirect('/app?error=' + encodeURIComponent(m));
  try {
    const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(a => a[0]));
    if (req.query.error) return fail('Instagram connect was cancelled');
    if (!req.query.state || req.query.state !== cookie.ig_state) return fail('Instagram session expired. Try again.');
    const st = require('jsonwebtoken').verify(req.query.state, require('./auth').SECRET);
    const id = await S.secret('instagram_client_id'), sec = await S.secret('instagram_client_secret');
    const tr = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ client_id: id, client_secret: sec, grant_type: 'authorization_code', code: String(req.query.code || ''), redirect_uri: redirectUri(req) })
    });
    const t = await tr.json();
    if (!tr.ok || !t.access_token) return fail('Instagram login failed. ' + (t.error_message || t.error_type || ''));
    // short-lived -> long-lived token (60 days)
    let token = t.access_token, expires = null;
    const lr = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(sec)}`, {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000)
    });
    const lt = await lr.json().catch(() => ({}));
    if (lt.access_token) { token = lt.access_token; expires = new Date(Date.now() + ((lt.expires_in || 5184000) * 1000)); }
    // profile
    const pr = await fetch(`https://graph.instagram.com/v21.0/me?fields=id,username,account_type,media_count&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15000) });
    const p = await pr.json();
    if (!pr.ok) return fail('Instagram profile could not be read. ' + (p.error?.message || ''));
    const prof = await publicProfile(p.username).catch(() => ({}));
    await q(`insert into instagram_connections(business_id,provider,ig_user_id,username,account_type,full_name,profile_pic,media_count,followers,token,token_type,token_expires_at,status,last_check,last_check_note,updated_at)
      values($1,'oauth',$2,$3,$4,$5,$6,$7,$8,$9,'long_lived',$10,'connected',now(),'Verified via Instagram login',now())
      on conflict (business_id) do update set provider='oauth', ig_user_id=$2, username=$3, account_type=$4, full_name=coalesce($5,instagram_connections.full_name),
        profile_pic=coalesce($6,instagram_connections.profile_pic), media_count=coalesce($7,instagram_connections.media_count),
        followers=coalesce($8,instagram_connections.followers), token=$9, token_type='long_lived', token_expires_at=$10,
        status='connected', last_check=now(), last_check_note='Verified via Instagram login', updated_at=now()`,
      [st.bid, String(p.id), p.username, p.account_type || 'BUSINESS', prof.full_name || null, prof.profile_pic || null, p.media_count || null, prof.followers || null, token, expires]);
    res.clearCookie('ig_state');
    res.redirect('/app#instagram=connected');
  } catch (e) {
    console.error('instagram callback', e.message);
    fail('Instagram connect failed. Try again.');
  }
}

async function disconnect(bid) {
  await q('delete from instagram_connections where business_id=$1', [bid]);
  return { ok: true };
}

module.exports = { connection, saveManual, disconnect, oauthStart, oauthCallback, publicProfile, cleanHandle, validHandle };
