// Live self-test: runs INSIDE the deployed server (real DB, real admin-saved keys, real routes).
// Results: returned to the admin panel, saved in settings, and printed to the logs as "SELFTEST {...}".
const jwt = require('jsonwebtoken');
const { q } = require('./db');
const S = require('./settings');
const { SECRET } = require('./auth');

const BASE = () => `http://127.0.0.1:${process.env.PORT || 3000}`;
const REQUIRED_TABLES = ['users', 'businesses', 'leads', 'research', 'content', 'orders', 'audience', 'autopilot_runs', 'settings', 'events', 'usage_log'];
let state = { running: false, started: null, finished: null, checks: [], opts: {} };

class Skip extends Error { }
const skip = m => { throw new Skip(m); };

async function http(path, { method = 'GET', token, body } = {}) {
  const r = await fetch(BASE() + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(120000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
  return { s: r.status, d, h: r.headers, len: t.length };
}
const expect = (r, code, what) => { if (r.s !== code) throw new Error(`${what || 'request'}: expected ${code}, got ${r.s} ${typeof r.d === 'object' ? JSON.stringify(r.d).slice(0, 160) : ''}`); return r; };

async function execute(opts) {
  const add = async (group, name, fn) => {
    const t = Date.now(); let c;
    try { const detail = await fn(); c = { group, name, ok: true, ms: Date.now() - t, detail: String(detail ?? '').slice(0, 300) }; }
    catch (e) { c = e instanceof Skip ? { group, name, ok: true, skip: true, ms: Date.now() - t, detail: e.message } : { group, name, ok: false, ms: Date.now() - t, detail: String(e.message).slice(0, 300) }; }
    state.checks.push(c); console.log('SELFTEST', JSON.stringify(c));
  };
  const tempUsers = [];
  const mkUser = async tag => {
    const email = `selftest-${tag}-${Date.now()}@upness.invalid`;
    const u = (await q("insert into users(email,password_hash,name,role,status) values($1,'x','Self Test','user','active') returning id", [email])).rows[0];
    tempUsers.push(u.id); return { id: u.id, token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '15m' }) };
  };
  try {
    // ---------- A. infrastructure ----------
    await add('Infrastructure', 'Database connection', async () => {
      const r = (await q('select current_database() db, current_user usr')).rows[0];
      let host = '?'; try { host = new URL(process.env.DATABASE_URL).hostname; } catch { }
      return `db=${r.db} user=${r.usr} host=${host}`;
    });
    await add('Infrastructure', 'Required tables exist', async () => {
      const have = (await q("select table_name from information_schema.tables where table_schema='public'")).rows.map(x => x.table_name);
      const missing = REQUIRED_TABLES.filter(t => !have.includes(t));
      if (missing.length) throw new Error('missing: ' + missing.join(', '));
      return `all ${REQUIRED_TABLES.length} present; other tables: ${have.filter(t => !REQUIRED_TABLES.includes(t)).join(', ') || 'none'}`;
    });
    await add('Infrastructure', 'Upgraded columns exist', async () => {
      const have = (await q("select table_name||'.'||column_name c from information_schema.columns where table_schema='public'")).rows.map(x => x.c);
      const need = ['users.role', 'users.status', 'users.google_sub', 'users.last_login_at', 'content.media'];
      const missing = need.filter(c => !have.includes(c)); if (missing.length) throw new Error('missing: ' + missing.join(', '));
      return 'ok';
    });
    await add('Infrastructure', 'Admin account', async () => {
      const email = (process.env.ADMIN_EMAIL || '').toLowerCase(); if (!email) throw new Error('ADMIN_EMAIL not set');
      const u = (await q('select id,role,status from users where email=$1', [email])).rows[0];
      if (!u) throw new Error('no user with ADMIN_EMAIL yet (set ADMIN_PASSWORD or sign in with Google using that email)');
      if (u.role !== 'admin') throw new Error('user exists but role=' + u.role);
      return `admin ok (${email.replace(/^(.).*(@.*)$/, '$1***$2')}), status=${u.status}`;
    });
    await add('Infrastructure', 'Environment', async () => {
      const w = [];
      if (!process.env.JWT_SECRET) w.push('JWT_SECRET missing'); if (!process.env.CRON_SECRET) w.push('CRON_SECRET missing');
      if (!process.env.PUBLIC_URL) w.push('PUBLIC_URL missing (Google redirect uses request host)');
      if (process.env.ADMIN_PASSWORD_RESET === '1') w.push('ADMIN_PASSWORD_RESET=1 (resets password every boot)');
      if (w.length) throw new Error(w.join('; '));
      return `PUBLIC_URL=${process.env.PUBLIC_URL} NODE_ENV=${process.env.NODE_ENV}`;
    });

    // ---------- B. pages and public routes ----------
    const page = (path, must) => add('Routes', 'GET ' + path, async () => { const r = expect(await http(path), 200); if (must && !String(r.d).includes(must)) throw new Error('missing expected content: ' + must); return r.len + ' bytes'; });
    await page('/healthz', 'ok'); await page('/', '<h1'); await page('/app', 'root'); await page('/admin', 'root');
    for (const f of ['/ui.css', '/themes.js', '/app.js', '/admin.js']) await page(f);
    await add('Routes', 'GET /api/public/config', async () => { const r = expect(await http('/api/public/config'), 200); return JSON.stringify(r.d); });
    await add('Routes', 'GET /api/types (9 business types)', async () => { const r = expect(await http('/api/types'), 200); const n = Object.keys(r.d).length; if (n !== 9) throw new Error('got ' + n); return n + ' types'; });
    await add('Routes', 'Protected API rejects anonymous', async () => { expect(await http('/api/businesses'), 401); expect(await http('/api/admin/stats'), 401); return '401 as expected'; });
    await add('Routes', 'Unknown API route 404', async () => { expect(await http('/api/nope'), 404); return 'ok'; });
    await add('Auth', 'Google OAuth start', async () => {
      const id = await S.secret('google_client_id'), sec = await S.secret('google_client_secret');
      if (!id || !sec) skip('Google client id/secret not saved in admin yet');
      const r = expect(await http('/api/auth/google'), 302); const loc = r.h.get('location') || '';
      if (!loc.startsWith('https://accounts.google.com/')) throw new Error('redirects to ' + loc.slice(0, 80));
      if (!loc.includes(encodeURIComponent(id))) throw new Error('client_id missing in redirect');
      const ru = new URL(loc).searchParams.get('redirect_uri'); return 'redirect ok. Add this URI in Google Cloud: ' + ru;
    });

    // ---------- C. credentials and AI providers (admin-saved keys) ----------
    const admin = (await q("select id from users where role='admin' and status='active' order by id limit 1")).rows[0];
    const adminTok = admin ? jwt.sign({ id: admin.id }, SECRET, { expiresIn: '15m' }) : null;
    const sec = await S.secretsStatus();
    await add('Credentials', 'Saved credentials', async () => Object.entries(sec).map(([k, v]) => `${k}:${v.set ? v.source : 'no'}`).join('  '));
    if (!adminTok) await add('Credentials', 'Provider tests', async () => { throw new Error('no admin user to run provider tests'); });
    else {
      const targets = [['openrouter', 'openrouter_api_key'], ['gemini', 'gemini_api_key'], ['anthropic', 'anthropic_api_key'], ['elevenlabs', 'elevenlabs_api_key'], ['fal', 'fal_api_key'], ['serper', 'serper_api_key'], ['razorpay', 'razorpay_key_secret']];
      for (const [t, k] of targets) await add('Credentials', 'Key check: ' + t, async () => {
        if (!sec[k].set) skip('not set'); const r = await http('/api/admin/test/' + t, { method: 'POST', token: adminTok });
        if (r.s !== 200) throw new Error(r.d?.error || 'HTTP ' + r.s); return r.d.info;
      });
      await Promise.all(['analysis', 'research', 'content', 'leads', 'growth'].map(sc => add('AI agents', 'Agent: ' + sc, async () => {
        const cfg = (await S.config()).routes[sc]; const k = { openrouter: 'openrouter_api_key', gemini: 'gemini_api_key', anthropic: 'anthropic_api_key' }[cfg.provider];
        if (!sec[k].set) skip(`${cfg.provider} key not set (agent would use fallback provider)`);
        const r = await http('/api/admin/test/' + sc, { method: 'POST', token: adminTok });
        if (r.s !== 200) throw new Error(`${cfg.provider}/${cfg.model}: ` + (r.d?.error || 'HTTP ' + r.s)); return r.d.info;
      })));
    }

    // ---------- D. user journey (temporary tenant, deleted afterwards) ----------
    const u1 = await mkUser('a'), u2 = await mkUser('b'); let bid, cid, lid;
    await add('User journey', 'Create business (AI analysis)', async () => {
      const r = expect(await http('/api/businesses', { method: 'POST', token: u1.token, body: { type: 'clinic', name: 'Selftest Clinic', city: 'Delhi', description: 'Family clinic, general physician and dental' } }), 200);
      bid = r.d.id; return `profile: ${String(r.d.ai_profile?.summary || '').slice(0, 90)}${r.d.ai_profile?.fallback ? ' [FALLBACK - no AI provider answered]' : ''}`;
    });
    if (bid) {
      const B = p => `/api/b/${bid}${p}`;
      await add('User journey', 'Lead add + AI score', async () => {
        lid = expect(await http(B('/leads'), { method: 'POST', token: u1.token, body: { name: 'Test Patient', phone: '9999999999' } }), 200).d.id;
        const r = expect(await http(B(`/leads/${lid}/ai`), { method: 'POST', token: u1.token }), 200); return `score=${r.d.score}`;
      });
      await add('User journey', 'Research (Gemini/AI)', async () => { const r = expect(await http(B('/research'), { method: 'POST', token: u1.token, body: { topic: 'seasonal health tips' } }), 200); return `ideas=${(r.d.body?.ideas || []).length} sources=${(r.d.body?.sources || []).length}${r.d.body?.fallback ? ' [FALLBACK]' : ''}`; });
      await add('User journey', 'Content: video script', async () => { const r = expect(await http(B('/content/generate'), { method: 'POST', token: u1.token, body: { count: 1 } }), 200); cid = r.d[0]?.id; return `scenes=${(r.d[0]?.script?.scenes || []).length}${r.d[0]?.script?.fallback ? ' [FALLBACK]' : ''}`; });
      await add('User journey', 'Order add + status', async () => { const o = expect(await http(B('/orders'), { method: 'POST', token: u1.token, body: { customer_name: 'T', amount: 500, items: 'Consult' } }), 200).d; expect(await http(B(`/orders/${o.id}`), { method: 'PATCH', token: u1.token, body: { status: 'confirmed' } }), 200); return 'ok'; });
      await add('User journey', 'Audience + growth plan', async () => { expect(await http(B('/audience'), { method: 'POST', token: u1.token, body: { platform: 'Instagram', followers: 10 } }), 200); const r = expect(await http(B('/audience/plan'), { method: 'POST', token: u1.token }), 200); return `days=${(r.d.body?.days || []).length}`; });
      await add('User journey', 'Overview + autopilot status', async () => { expect(await http(B('/overview'), { token: u1.token }), 200); expect(await http(B('/autopilot'), { token: u1.token }), 200); return 'ok'; });
      await add('Security', 'Tenant isolation', async () => { expect(await http(B('/leads'), { token: u2.token }), 404); return "another user can't read this business"; });
      if (opts.deep && cid) {
        await add('Media', 'fal.ai cover image', async () => { if (!sec.fal_api_key.set) skip('fal key not set'); const r = await http(B(`/content/${cid}/image`), { method: 'POST', token: u1.token, body: {} }); if (r.s !== 200) throw new Error(r.d?.error || 'HTTP ' + r.s); return 'image: ' + (r.d.media?.images?.[0]?.url || '').slice(0, 70); });
        await add('Media', 'ElevenLabs voiceover', async () => { if (!sec.elevenlabs_api_key.set) skip('ElevenLabs key not set'); const r = await fetch(BASE() + B(`/content/${cid}/voice`), { headers: { Authorization: 'Bearer ' + u1.token }, signal: AbortSignal.timeout(90000) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status); const buf = await r.arrayBuffer(); if (buf.byteLength < 2000) throw new Error('audio too small'); return `${r.headers.get('content-type')} ${buf.byteLength} bytes`; });
      }
    }

    // ---------- D2. WhatsApp workflow (simulated patient, nothing is sent to a real phone) ----------
    if (bid) {
      const B = p => `/api/b/${bid}${p}`, sim = async o => { const r = await http(B('/wa/simulate'), { method: 'POST', token: u1.token, body: { phone: '919000000099', name: 'Self Test', ...o } }); if (r.s !== 200) throw new Error(r.d?.error || 'HTTP ' + r.s); return r.d.out; };
      let appt;
      await add('WhatsApp workflow', 'Enable assistant + defaults', async () => { const r = expect(await http(B('/wa'), { method: 'PUT', token: u1.token, body: { enabled: true, days: [1, 2, 3, 4, 5, 6, 7], hours: { start: '00:00', end: '23:50' }, address: 'Test address', lead_minutes: 0 } }), 200); return `services=${r.d.wf.services.length}, slot=${r.d.wf.slot_minutes}min`; });
      await add('WhatsApp workflow', 'Patient books an appointment', async () => {
        let o = await sim({ text: 'menu' }); if (o[0]?.type !== 'buttons') throw new Error('no menu');
        o = await sim({ button: 'book' }); o = await sim({ button: 'svc:0' }); const d = o[0]?.rows?.[0]?.[0]; if (!d) throw new Error('no dates offered');
        o = await sim({ button: d }); const t = o[0]?.rows?.[0]?.[0]; if (!t) throw new Error('no times offered');
        o = await sim({ button: t }); o = await sim({ button: 'ok' });
        appt = (await q("select * from orders where business_id=$1 and customer_phone='919000000099' order by id desc limit 1", [bid])).rows[0];
        if (!appt || appt.status !== 'confirmed' || !appt.scheduled_at) throw new Error('order not created/confirmed: ' + JSON.stringify(appt?.status)); return `order #${appt.id} confirmed for ${new Date(appt.scheduled_at).toISOString()}`;
      });
      await add('WhatsApp workflow', 'Slot is blocked for the next patient', async () => {
        const free = await http(B('/wa/simulate'), { method: 'POST', token: u1.token, body: { phone: '919000000098', text: 'menu' } }); void free;
        await http(B('/wa/simulate'), { method: 'POST', token: u1.token, body: { phone: '919000000098', button: 'book' } }); await http(B('/wa/simulate'), { method: 'POST', token: u1.token, body: { phone: '919000000098', button: 'svc:0' } });
        const d = `date:${new Date(appt.scheduled_at.getTime() + 330 * 60000).toISOString().slice(0, 10)}`;
        const r = await http(B('/wa/simulate'), { method: 'POST', token: u1.token, body: { phone: '919000000098', button: d } }); const t = new Date(appt.scheduled_at.getTime() + 330 * 60000).toISOString().slice(11, 16);
        if ((r.d.out[0]?.rows || []).some(x => x[0] === 'time:' + t)) throw new Error('taken slot was offered again'); return 'double booking prevented';
      });
      await add('WhatsApp workflow', 'Prescription + completion message', async () => {
        if (!appt) skip('no appointment');
        expect(await http(B(`/orders/${appt.id}/prescription`), { method: 'POST', token: u1.token, body: { text: 'Self-test prescription text' } }), 200);
        expect(await http(B(`/orders/${appt.id}`), { method: 'PATCH', token: u1.token, body: { status: 'completed' } }), 200);
        await new Promise(r => setTimeout(r, 1500));
        const m = (await q("select body from wa_messages where business_id=$1 and phone='919000000099' and direction='out' order by id desc limit 8", [bid])).rows.map(x => x.body).join(' || ');
        if (!/Self-test prescription text/.test(m)) throw new Error('prescription not found in outgoing messages'); return 'prescription + thank-you queued for the patient';
      });
      await add('WhatsApp workflow', 'Background jobs run', async () => JSON.stringify(await require('./wa/jobs').runJobs({ capture: [] })));
      await add('WhatsApp workflow', 'Meta (WhatsApp Cloud) connection', async () => {
        if (!sec.whatsapp_access_token.set || !sec.whatsapp_phone_number_id.set) skip('WhatsApp credentials not set in admin yet');
        const r = await http('/api/admin/test/whatsapp', { method: 'POST', token: adminTok }); if (r.s !== 200) throw new Error(r.d?.error || 'HTTP ' + r.s); return r.d.info;
      });
      await add('WhatsApp workflow', 'Webhook security', async () => {
        const r1 = await http('/api/webhooks/whatsapp', { method: 'POST', body: { entry: [] } }); if (r1.s !== 403) throw new Error('unsigned webhook got ' + r1.s);
        const r2 = await http('/api/webhooks/razorpay', { method: 'POST', body: {} }); if (r2.s !== 403) throw new Error('unsigned razorpay webhook got ' + r2.s);
        const vt = await S.secret('whatsapp_verify_token'); const v = vt ? await http('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=' + encodeURIComponent(vt) + '&hub.challenge=777') : null;
        if (vt && (v.s !== 200 || String(v.d) !== '777')) throw new Error('verify handshake failed');
        return `unsigned calls rejected${vt ? '; Meta verify handshake ok' : '; verify token not set yet'}${(await S.secret('whatsapp_app_secret')) ? '' : '; app secret NOT set (webhook cannot accept messages)'}`;
      });
    }

    // ---------- E. admin panel ----------
    if (adminTok) {
      for (const [n, p, chk] of [['stats', '/api/admin/stats', d => d.totals ? `users=${d.totals.users} businesses=${d.totals.businesses}` : 'no totals'], ['users', '/api/admin/users', d => d.length + ' users'], ['businesses', '/api/admin/businesses', d => d.length + ' businesses'], ['logs', '/api/admin/logs', d => d.length + ' log rows'], ['AI usage', '/api/admin/usage', d => d.length + ' calls'], ['homepage CMS', '/api/admin/home', d => d.hero_title]])
        await add('Admin panel', n, async () => { const r = expect(await http(p, { token: adminTok }), 200); return chk(r.d); });
      await add('Admin panel', 'Settings never expose secrets', async () => { const r = expect(await http('/api/admin/settings', { token: adminTok }), 200); const j = JSON.stringify(r.d); if (/sk-or-|AIza|rzp_(live|test)_[A-Za-z0-9]{8,}\b.*secret/.test(j)) throw new Error('possible raw key in response'); return 'masked'; });
      await add('Admin panel', 'Non-admin blocked', async () => { expect(await http('/api/admin/stats', { token: u1.token }), 403); return '403 as expected'; });
    }
  } finally {
    if (tempUsers.length) await q('delete from users where id = any($1)', [tempUsers]).catch(e => console.error('selftest cleanup', e.message));
    await q("delete from wa_sessions where phone in ('919000000099','919000000098')").catch(() => { });
    await add('Cleanup', 'Temporary test users removed', async () => `${tempUsers.length} removed`);
  }
}

const summary = () => { const c = state.checks; return { total: c.length, passed: c.filter(x => x.ok && !x.skip).length, skipped: c.filter(x => x.skip).length, failed: c.filter(x => !x.ok).length }; };
function run(opts = {}) {
  if (state.running) return state;
  state = { running: true, started: Date.now(), finished: null, checks: [], opts };
  execute(opts).catch(e => { state.checks.push({ group: 'Runner', name: 'Self-test crashed', ok: false, detail: e.message }); console.log('SELFTEST', JSON.stringify({ crashed: e.message })); })
    .finally(async () => {
      state.running = false; state.finished = Date.now(); state.summary = summary();
      console.log('SELFTEST_DONE', JSON.stringify(state.summary));
      await S.put('selftest.last', { at: state.finished, opts, summary: state.summary, checks: state.checks }).catch(() => { });
    });
  return state;
}
async function last() { if (state.started) return { ...state, summary: summary() }; const m = (await q("select value from settings where key='selftest.last'")).rows[0]; return m ? { running: false, ...m.value, finished: m.value.at, saved: true } : { running: false, checks: [] }; }
module.exports = { run, last };
