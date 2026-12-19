const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const A = { token: localStorage.getItem('upness_t'), me: null, tab: 'dash', user: null, cache: {} };
const TABS = [['dash', '📊', 'Dashboard'], ['users', '👥', 'Users'], ['biz', '🏢', 'Businesses'], ['billing', '💰', 'Plans & billing'], ['logs', '🧾', 'Activity logs'], ['ai', '🧠', 'AI agents'], ['keys', '🔑', 'Credentials'], ['home', '🏠', 'Homepage'], ['platform', '⚙️', 'Platform']];
const AGENTS = {
  analysis: ['Business analyst', 'Studies a new business and builds its setup'],
  research: ['Research agent', 'Trends, keywords, competitor gaps. Gemini + Google Search grounding recommended'],
  content: ['Content studio', 'Short-video scripts and captions'],
  leads: ['Lead agent', 'Scores leads and writes WhatsApp follow-ups'],
  growth: ['Growth agent', '7-day follower and review plans']
};
const KEYS = [
  ['AI providers', [['openrouter_api_key', 'OpenRouter API key', 'openrouter', 'Routes every section to any model'], ['gemini_api_key', 'Google Gemini API key', 'gemini', 'Research with Google Search grounding'], ['anthropic_api_key', 'Anthropic API key (optional fallback)', 'anthropic', ''], ['openai_api_key', 'OpenAI API key (GPT images + video scenes)', 'openai', 'AI cover images and GPT-powered video rendering']]],
  ['Media and voice', [['fal_api_key', 'fal.ai API key (optional fallback)', 'fal', 'AI images and video clips (used when OpenAI fails or is not set)'], ['elevenlabs_api_key', 'ElevenLabs API key', 'elevenlabs', 'Voiceovers']]],
  ['Search and payments', [['serper_api_key', 'Serper (Google search) key, optional', 'serper', ''], ['razorpay_key_id', 'Razorpay key id', null, ''], ['razorpay_key_secret', 'Razorpay key secret', 'razorpay', 'Payment links settle to this Razorpay account']]],
  ['Google sign-in (OAuth 2.0)', [['google_client_id', 'Google OAuth client ID', null, ''], ['google_client_secret', 'Google OAuth client secret', 'google', '']]],
  ['Instagram login (optional)', [['instagram_client_id', 'Instagram app client ID', null, 'For "Login with Instagram" on the user Instagram tab'], ['instagram_client_secret', 'Instagram app client secret', 'instagram', 'Without this, users can still connect manually with @username']]],
  ['Facebook page login (optional)', [['facebook_client_id', 'Facebook app client ID (App ID)', null, 'For "Login with Facebook" on the user Facebook tab'], ['facebook_client_secret', 'Facebook app client secret', 'facebook', 'Without this, users can still connect manually with the page URL']]]
];

async function api(path, o = {}) {
  const r = await fetch('/api' + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(A.token ? { Authorization: 'Bearer ' + A.token } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) { localStorage.removeItem('upness_t'); A.token = null; A.me = null; } throw new Error(d.error || 'Error'); }
  return d;
}
function toast(m, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 3500); }
async function busy(btn, fn) {
  const old = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Working...'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}
const fd = f => Object.fromEntries(new FormData(f));
const dt = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
const ago = d => { if (!d) return 'never'; const m = (Date.now() - new Date(d)) / 6e4; return m < 60 ? Math.max(1, Math.round(m)) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const mb = b => (b / 1048576).toFixed(1) + ' MB';
const up = s => s > 86400 ? Math.floor(s / 86400) + 'd ' + Math.floor(s % 86400 / 3600) + 'h' : s > 3600 ? Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm' : Math.floor(s / 60) + 'm';

async function boot() {
  if (A.token) { try { A.me = await api('/me'); } catch { } }
  render();
}
function render() {
  const root = $('#root');
  if (!A.me) return root.innerHTML = loginView();
  if (A.me.role !== 'admin') return root.innerHTML = `<div class="center"><div class="auth"><h2>Admin only</h2><p class="mute">${esc(A.me.email)} is not an admin.</p><a class="btn" href="/app" style="text-decoration:none">Go to dashboard</a> <button class="btn ghost" data-act="logout">Log out</button></div></div>`;
  root.innerHTML = `<div class="app"><aside class="rail"><div class="logo">upness<b>.ai</b> <span class="small" style="color:#9fb0c8">admin</span></div>
  <nav class="nav">${TABS.map(([k, i, l]) => `<button data-tab="${k}" class="${A.tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</nav>
  <div class="foot"><a href="/" target="_blank" style="color:#9fb0c8;padding:6px 12px;text-decoration:none">View homepage</a><a href="/app" style="color:#9fb0c8;padding:6px 12px;text-decoration:none">User dashboard</a><button data-act="logout">Log out (${esc(A.me.email)})</button></div></aside>
  <main><div id="view"><p class="empty">Loading...</p></div></main></div>`;
  V[A.tab]().catch(e => { $('#view').innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
}
function loginView() {
  return `<div class="center"><form class="auth" id="loginf"><div class="logo">upness<b>.ai</b> admin</div><p class="mute small">Sign in with your admin account.</p>
  <a class="gbtn" href="/api/auth/google" style="margin-bottom:6px">Continue with Google</a><div class="or">or</div>
  <label>Email</label><input name="email" type="email" required autocomplete="email"><label>Password</label><input name="password" type="password" required autocomplete="current-password">
  <button class="btn" style="width:100%;margin-top:16px">Log in</button></form></div>`;
}
const kpi = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
const tbl = (head, rows, empty = 'Nothing yet') => rows.length ? `<div class="tw"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<p class="empty">${empty}</p>`;
const head = (t, p, extra = '') => `<div class="head"><div><h1>${t}</h1>${p ? `<p>${p}</p>` : ''}</div>${extra}</div>`;
const sel = (name, opts, cur, attrs = '') => `<select name="${name}" ${attrs}>${opts.map(o => `<option ${o === cur ? 'selected' : ''}>${o}</option>`).join('')}</select>`;

const V = {
  async dash() {
    setTimeout(loadTest, 50);
    const [s, runs] = await Promise.all([api('/admin/stats'), api('/admin/runs')]);
    const t = s.totals, max = Math.max(1, ...s.signups.map(x => x.n));
    $('#view').innerHTML = head('Dashboard', 'Live overview of the whole platform', '<button class="btn ghost sm" data-tab="dash">Refresh</button>') + `
    <div class="panel"><div class="row"><div class="grow"><h2>Live self-test</h2><p class="small mute" style="margin:2px 0 0">Tests this running site end to end: database, pages, login, AI keys, your business flow, media and admin APIs. Uses a temporary test user that is deleted afterwards.</p></div><button class="btn sm ghost" data-act="selftest" data-deep="0">Quick test</button><button class="btn sm" data-act="selftest" data-deep="1">Full test (image + voice)</button></div><div id="stres"></div></div>
    <div class="grid g4" style="margin-bottom:16px">${kpi(t.users, 'users (' + t.users_7d + ' new this week)')}${kpi(t.active_24h, 'active in 24h')}${kpi(t.businesses, 'businesses')}${kpi(t.autopilot_on, 'on autopilot')}${kpi(t.leads, 'leads')}${kpi(t.orders, 'orders')}${kpi(inr(t.paid_gmv), 'paid order value')}${kpi(t.content, 'videos written')}${kpi(t.runs_24h + (t.runs_bad_24h ? ` <small style="color:var(--rose)">${t.runs_bad_24h} partial</small>` : ''), 'autopilot runs 24h')}${kpi(`<span style="color:${t.errors_24h ? 'var(--rose)' : 'inherit'}">${t.errors_24h}</span>`, 'server errors 24h')}${kpi(t.events_24h, 'actions logged 24h')}${kpi(t.suspended, 'suspended users')}</div>
    <div class="panel"><h2>Sign-ups, last 14 days</h2><div class="bars" style="margin-top:22px">${s.signups.map(x => `<div style="height:${x.n / max * 100}%"><span>${x.n || ''}</span></div>`).join('')}</div><div class="lbl">${s.signups.map(x => `<span>${esc(x.day.slice(0, 6))}</span>`).join('')}</div></div>
    <div class="grid g2"><div class="panel"><h2>AI usage, last 7 days</h2>${tbl(['Provider', 'Section', 'Calls', 'Failed', 'Tokens in/out', 'Avg ms'], s.usage.map(u => `<tr><td>${esc(u.provider)}</td><td>${esc(u.section)}</td><td>${u.calls}</td><td>${u.calls - u.ok ? `<span class="pill bad">${u.calls - u.ok}</span>` : 0}</td><td>${u.tin}/${u.tout}</td><td>${u.avg_ms}</td></tr>`), 'No AI calls yet')}</div>
    <div class="panel"><h2>System</h2><div class="kv"><div><span class="mute small">Uptime</span><br><b>${up(s.system.uptime_s)}</b></div><div><span class="mute small">Memory</span><br><b>${s.system.rss_mb} MB</b></div><div><span class="mute small">Database size</span><br><b>${mb(s.db_size)}</b></div><div><span class="mute small">Node</span><br><b>${esc(s.system.node)}</b></div></div>
    <h3 style="margin-top:14px">Table rows</h3>${s.tables.map(x => `<span class="pill" style="margin:2px">${esc(x.name)} ${x.rows}</span>`).join('')}</div></div>
    ${'' /* self-test result loaded below */}${s.recent_errors.length ? `<div class="panel"><h2>Recent server errors</h2>${tbl(['When', 'Request', 'Status'], s.recent_errors.map(e => `<tr><td>${dt(e.created_at)}</td><td class="mono">${esc(e.method)} ${esc(e.path)}</td><td><span class="pill bad">${e.status}</span></td></tr>`))}</div>` : ''}
    <div class="panel"><h2>Latest autopilot runs</h2>${tbl(['Business', 'When', 'Status', 'Steps'], runs.slice(0, 12).map(r => `<tr><td>${esc(r.business)}</td><td>${ago(r.started_at)}</td><td><span class="pill ${r.status === 'done' ? 'ok' : 'warn'}">${r.status}</span></td><td class="small">${(r.steps || []).map(x => `<span class="pill ${x.ok ? 'ok' : 'bad'}" title="${esc(x.note)}">${esc(x.name)}</span>`).join(' ')}</td></tr>`), 'No runs yet')}</div>`;
  },

  async users() {
    const rows = await api('/admin/users?q=' + encodeURIComponent(A.uq || ''));
    $('#view').innerHTML = head('Users', 'Everyone who signed up. Click a row for activity log and controls.') + `
    <form class="panel row" id="uqf"><input class="grow" name="q" placeholder="Search name or email" value="${esc(A.uq || '')}"><button class="btn">Search</button></form>
    <div class="panel">${tbl(['User', 'Role', 'Status', 'Plan', 'Businesses', 'Sign-in', 'Joined', 'Last login'], rows.map(u => `<tr class="click" data-act="user" data-id="${u.id}"><td><b>${esc(u.name || '-')}</b><br><span class="mute small">${esc(u.email)}</span></td><td><span class="pill ${u.role === 'admin' ? 'warn' : ''}">${u.role}</span></td><td><span class="pill ${u.status === 'active' ? 'ok' : 'bad'}">${u.status}</span></td><td>${esc(u.plan_name || '—')}</td><td>${u.businesses}</td><td>${u.google ? 'Google' : 'Email'}</td><td>${dt(u.created_at)}</td><td>${ago(u.last_login_at)}</td></tr>`))}</div><div id="udetail"></div>`;
  },

  async biz() {
    const rows = await api('/admin/businesses?q=' + encodeURIComponent(A.bq || ''));
    $('#view').innerHTML = head('Businesses', 'All client businesses on the platform') + `<form class="panel row" id="bqf"><input class="grow" name="q" placeholder="Search business or owner email" value="${esc(A.bq || '')}"><button class="btn">Search</button></form>
    <div class="panel">${tbl(['Business', 'Owner', 'Type', 'Leads', 'Orders', 'Videos', 'Autopilot', 'Last run', ''], rows.map(b => `<tr><td><b>${esc(b.name)}</b><br><span class="mute small">${esc(b.city || '')} ${esc(b.website || '')}</span></td><td class="small">${esc(b.owner)}</td><td>${esc(b.type)}</td><td>${b.leads}</td><td>${b.orders}</td><td>${b.content}</td><td><span class="pill ${b.autopilot ? 'ok' : ''}">${b.autopilot ? 'on' : 'off'}</span></td><td>${ago(b.last_run)}</td><td style="white-space:nowrap"><button class="btn sm ghost" data-act="runbiz" data-id="${b.id}">Run autopilot</button> <button class="btn sm danger" data-act="delbiz" data-id="${b.id}">Delete</button></td></tr>`))}</div>`;
  },

  async billing() {
    const [plans, clients, invoices] = await Promise.all([api('/admin/plans'), api('/admin/billing/clients'), api('/admin/billing/invoices')]);
    A.cache.plans = plans;
    const totalMrr = clients.reduce((s, c) => s + (Number(c.custom_monthly_charge) || 0), 0);
    const totalDue = clients.reduce((s, c) => s + (Number(c.due_amount) || 0), 0);
    $('#view').innerHTML = head('Plans & billing', 'Apke clients, unka plan, setup charge aur monthly charge — sab yahan se control karein.') + `
    <div class="grid g4" style="margin-bottom:16px">${kpi(clients.length, 'clients')}${kpi(inr(totalMrr), 'monthly recurring (plan charges)')}${kpi(inr(totalDue), 'unpaid invoices')}${kpi(plans.length, 'plans')}</div>
    <div class="panel"><div class="row"><div class="grow"><h2>Plans</h2><p class="small mute">Setup charge one-time hai (invoice assign karte hi banta hai), monthly charge har mahine 1 tareekh ko auto-invoice hota hai.</p></div><button class="btn sm" data-act="newplan">+ New plan</button><button class="btn sm ghost" data-act="geninv">Generate this month's invoices</button></div>
    ${tbl(['Plan', 'Setup ₹', 'Monthly ₹', 'Features', 'Clients', 'Active', ''], plans.map(p => { const n = clients.filter(c => c.plan_id === p.id).length; return `<tr><td><b>${esc(p.name)}</b><br><span class="mute small">${esc(p.note || '')}</span></td><td>${inr(p.setup_charge)}</td><td>${inr(p.monthly_charge)}</td><td class="small">${esc((p.features || []).join(', '))}</td><td>${n}</td><td><span class="pill ${p.active ? 'ok' : ''}">${p.active ? 'yes' : 'no'}</span></td>
      <td style="white-space:nowrap"><button class="btn sm ghost" data-act="editplan" data-id="${p.id}">Edit</button> <button class="btn sm danger" data-act="delplan" data-id="${p.id}">Delete</button></td></tr>`; }), 'No plans yet')}</div>
    <div class="panel"><h2>Clients — kaun kis plan par hai</h2>
    ${tbl(['Client', 'Plan', 'Setup ₹', 'Monthly ₹', 'Businesses', 'Unpaid ₹', 'Since', ''], clients.map(c => `<tr><td><b>${esc(c.name || '-')}</b><br><span class="mute small">${esc(c.email)}</span> <span class="pill ${c.status === 'active' ? 'ok' : 'bad'}">${c.status}</span></td>
      <td>${esc(c.plan_name || '— none —')}</td><td>${c.plan_name ? inr(c.custom_setup_charge ?? 0) : '-'}</td><td>${c.plan_name ? inr(c.custom_monthly_charge ?? 0) : '-'}</td><td>${c.businesses}</td><td>${c.due_amount ? `<span class="pill warn">${inr(c.due_amount)}</span>` : '-'}</td><td>${c.plan_since ? dt(c.plan_since) : '-'}</td>
      <td><button class="btn sm ghost" data-act="assignplan" data-id="${c.id}" data-email="${esc(c.email)}">Assign plan</button></td></tr>`), 'No users yet')}</div>
    <div class="panel"><h2>Invoices</h2>
    ${tbl(['#', 'Client', 'Kind', 'Plan', 'Amount', 'Period', 'Due date', 'Status', ''], invoices.map(i => `<tr><td>${i.id}</td><td class="small">${esc(i.owner)}<br><span class="mute">${esc(i.owner_name || '')}</span></td><td><span class="pill">${esc(i.kind)}</span></td><td>${esc(i.plan_name || '-')}</td><td><b>${inr(i.amount)}</b></td><td>${esc(i.period || '-')}</td><td>${i.due_date ? dt(i.due_date) : '-'}</td>
      <td><span class="pill ${i.status === 'paid' ? 'ok' : i.status === 'cancelled' ? '' : 'warn'}">${esc(i.status)}</span></td>
      <td style="white-space:nowrap">${i.status !== 'paid' && i.status !== 'cancelled' ? `<button class="btn sm ghost" data-act="payinv" data-id="${i.id}">Mark paid</button> ` : ''}<button class="btn sm danger" data-act="cancelinv" data-id="${i.id}">Cancel</button></td></tr>`), 'No invoices yet')}</div>
    <div id="plandetail"></div>`;
  },

  async logs() {
    const f = A.lf || { level: '', type: '', user: '', q: '', view: 'activity' };
    const qs = new URLSearchParams({ level: f.level, type: f.type, user: f.user, q: f.q });
    const rows = f.view === 'activity' ? await api('/admin/logs?' + qs) : await api('/admin/usage');
    $('#view').innerHTML = head('Activity logs', 'Every action by users and clients, plus AI calls. Kept 90 days.') + `
    <form class="panel row" id="lf"><select name="view" style="width:auto"><option value="activity" ${f.view === 'activity' ? 'selected' : ''}>User activity</option><option value="usage" ${f.view === 'usage' ? 'selected' : ''}>AI calls</option></select>
    ${f.view === 'activity' ? `${sel('level', ['', 'info', 'warn', 'error'], f.level, 'style="width:auto"')}${sel('type', ['', 'auth', 'api', 'admin', 'public', 'cron'], f.type, 'style="width:auto"')}<input class="grow" name="user" placeholder="User email" value="${esc(f.user)}"><input class="grow" name="q" placeholder="Path or detail" value="${esc(f.q)}">` : ''}<button class="btn">Apply</button></form>
    <div class="panel">${f.view === 'activity' ? tbl(['Time', 'Level', 'Type', 'User', 'Request', 'Status', 'IP', 'ms', 'Detail'], rows.map(e => `<tr><td style="white-space:nowrap">${dt(e.created_at)}</td><td><span class="pill ${e.level === 'error' ? 'bad' : e.level === 'warn' ? 'warn' : 'info'}">${e.level}</span></td><td>${esc(e.type)}</td><td class="small">${esc(e.email || '-')}</td><td class="mono">${esc(e.method)} ${esc(e.path)}</td><td>${e.status}</td><td class="small">${esc(e.ip)}</td><td>${e.ms}</td><td class="mono">${esc(Object.keys(e.meta || {}).length ? JSON.stringify(e.meta) : '')}</td></tr>`), 'No matching activity')
        : tbl(['Time', 'Provider', 'Section', 'Model', 'Business', 'OK', 'ms', 'Tokens', 'Error'], rows.map(u => `<tr><td style="white-space:nowrap">${dt(u.created_at)}</td><td>${esc(u.provider)}</td><td>${esc(u.section)}</td><td class="mono">${esc(u.model)}</td><td>${esc(u.business || '-')}</td><td><span class="pill ${u.ok ? 'ok' : 'bad'}">${u.ok ? 'ok' : 'fail'}</span></td><td>${u.ms}</td><td>${u.tokens_in || 0}/${u.tokens_out || 0}</td><td class="small">${esc(u.error || '')}</td></tr>`), 'No AI calls yet')}</div>`;
  },

  async ai() {
    const [s, orm, gm] = await Promise.all([api('/admin/settings'), api('/admin/models/openrouter'), api('/admin/models/gemini')]);
    A.cache.settings = s;
    const c = s.config, m = c.media, st = s.secrets;
    $('#view').innerHTML = head('AI agents', 'Each section runs on its own model. Pick provider and model per agent; if one fails the next configured provider takes over.') + `
    <datalist id="dl-openrouter">${orm.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</datalist><datalist id="dl-gemini">${gm.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</datalist><datalist id="dl-anthropic"><option value="claude-sonnet-5-5"><option value="claude-opus-5-5"><option value="claude-haiku-5-5"></datalist>
    <div class="panel"><div class="row"><div class="grow"><h2>Automatic failover</h2><p class="small mute" style="margin:2px 0 0">If a model is retired, unavailable or errors out, the AI tries your backup models, then models it finds live from OpenRouter / Gemini / Anthropic, finishes the job, and saves the working model for that agent.</p></div><button class="btn" data-act="healall">Check and auto-fix all agents</button></div><div id="healres"></div></div>
    <form id="aif"><div class="panel"><h3>Backup models (tried in this order)</h3><p class="small mute" style="margin:2px 0 8px">One per line: provider | model, for example openrouter | openai/gpt-4o-mini</p><textarea name="backups" rows="4">${esc((c.backups || []).map(b => `${b.provider} | ${b.model}`).join('\n'))}</textarea></div>${Object.entries(AGENTS).map(([k, [n, d]]) => { const r = c.routes[k]; return `<div class="agent" data-sec="${k}"><div class="t"><h3>${n}</h3><button type="button" class="btn sm ghost" data-act="testsec" data-sec="${k}">Test</button></div><p class="small mute" style="margin:0 0 8px">${d}${r.auto ? ` <span class="pill warn" title="The previous model stopped working, so the AI switched by itself">auto-switched from ${esc(r.auto.from)}</span>` : ''}</p>
      <div class="row"><div><label>Provider</label><select name="${k}_provider" data-prov="${k}">${['openrouter', 'gemini', 'anthropic'].map(p => `<option ${p === r.provider ? 'selected' : ''} value="${p}">${p}</option>`).join('')}</select></div>
      <div class="grow"><label>Model</label><input name="${k}_model" list="dl-${r.provider}" value="${esc(r.model)}" autocomplete="off"></div>
      <label class="toggle" style="margin-top:22px"><input type="checkbox" name="${k}_grounding" ${r.grounding ? 'checked' : ''}> Google Search grounding (Gemini)</label></div><div class="res" id="res-${k}"></div></div>`; }).join('')}
    <div class="panel"><h2>Media and voice</h2>
    <div class="grid g2">
    <div><label>Image provider</label><select name="image_provider">${[['openai', 'OpenAI GPT Image (recommended)'], ['fal', 'fal.ai (OpenAI fallback)']].map(([v, l]) => `<option value="${v}" ${m.image_provider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div><label>OpenAI image model</label><input name="image_model" value="${esc(m.image_model)}" placeholder="gpt-image-2.5-sunburst"></div>
    <div><label>OpenAI image size</label><input name="image_size" value="${esc(m.image_size)}" placeholder="1024x1536 (portrait for Reels)"></div>
    <div><label>Video mode</label><select name="video_mode">${[['gpt', 'GPT scenes + voiceover → MP4 (Sora API shut down Sep 2026)'], ['fal', 'fal.ai text-to-video']].map(([v, l]) => `<option value="${v}" ${m.video_mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div><label>Video style prompt (GPT mode)</label><input name="openai_video_style" value="${esc(m.openai_video_style || '')}" placeholder="cinematic, bright, natural, realistic"></div>
    <div><label>fal.ai image model (fallback)</label><input name="fal_image_model" value="${esc(m.fal_image_model || 'fal-ai/flux/schnell')}" placeholder="fal-ai/flux/schnell"></div>
    <div><label>fal.ai image size</label><input name="fal_image_size" value="${esc(m.fal_image_size || '')}" placeholder="portrait_16_9"></div>
    <div><label>fal.ai video model (fal mode)</label><input name="video_model" value="${esc(m.video_model)}" placeholder="fal-ai/veo3/fast"></div>
    <div><label>ElevenLabs voice id</label><input name="elevenlabs_voice" value="${esc(m.elevenlabs_voice)}"></div>
    <div><label>ElevenLabs model</label><input name="elevenlabs_model" value="${esc(m.elevenlabs_model)}"></div></div>
    <p class="small mute">Images: OpenAI GPT Image first; agar wo fail ho ya key na ho to fal.ai automatically try hota hai (ya ulta, upar wale selector se). Video: GPT mode har scene ka image banata hai + ElevenLabs voiceover, ffmpeg se vertical MP4 compose karta hai. fal mode purana text-to-video queue use karta hai (fal key chahiye). Note: OpenAI ka Sora/Videos API 24 Sep 2026 ko band ho chuka hai, isliye GPT mode default hai.</p></div>
    <button class="btn">Save AI settings</button></form>`;
  },

  async keys() {
    const s = await api('/admin/settings'); A.cache.settings = s; const st = s.secrets;
    $('#view').innerHTML = head('Credentials', 'API keys live here only. Users never see or enter keys. Stored encrypted.') + `<form id="kf">${KEYS.map(([g, items]) => `<div class="panel"><h2>${g}</h2>${items.map(([k, label, test, note]) => `<div class="row" style="margin-top:10px"><div class="grow"><label>${label} ${st[k].set ? `<span class="pill ok">set (${st[k].source}) ${esc(st[k].hint)}</span>` : '<span class="pill">not set</span>'}</label><input name="${k}" type="${k.includes('client_id') || k === 'razorpay_key_id' ? 'text' : 'password'}" placeholder="${st[k].set ? 'Leave empty to keep, type to replace' : 'Paste key'}" autocomplete="off"></div>
      ${test ? `<button type="button" class="btn sm ghost" data-act="testkey" data-t="${test}" style="margin-top:22px">Test</button>` : ''}${st[k].source === 'admin' ? `<button type="button" class="btn sm danger" data-act="clearkey" data-k="${k}" style="margin-top:22px">Remove</button>` : ''}</div>${note ? `<div class="small mute">${note}</div>` : ''}<div class="res" id="rk-${test || k}"></div>`).join('')}
      ${g.startsWith('Google') ? `<div style="margin-top:14px"><label>Authorized redirect URI (add this in Google Cloud Console → Credentials → OAuth client)</label><div class="row"><input class="grow mono" readonly value="${esc(s.google_redirect_uri)}"><button type="button" class="btn ghost sm" data-act="copy" data-text="${esc(s.google_redirect_uri)}">Copy</button></div></div>` : ''}</div>`).join('')}
    <button class="btn">Save credentials</button></form>`;
  },

  async home() {
    const h = await api('/admin/home');
    const L = (arr, f) => (arr || []).map(f).join('\n');
    $('#view').innerHTML = head('Homepage', 'Edit the public landing page. Changes go live immediately.', '<a class="btn ghost sm" href="/" target="_blank" style="text-decoration:none">Open homepage</a>') + `
    <form id="hf"><div class="panel"><h2>Hero and brand</h2><div class="grid g2"><div><label>Brand name</label><input name="brand" value="${esc(h.brand)}"></div><div><label>Accent colour</label><input name="accent" type="color" value="${esc(h.accent)}" style="height:42px;padding:3px"></div>
    <div><label>Button text</label><input name="cta_text" value="${esc(h.cta_text)}"></div><div><label>Second button text</label><input name="cta2_text" value="${esc(h.cta2_text)}"></div></div>
    <label>Headline</label><input name="hero_title" value="${esc(h.hero_title)}"><label>Sub-headline</label><textarea name="hero_sub" rows="3">${esc(h.hero_sub)}</textarea><label>Closing tagline</label><input name="tagline" value="${esc(h.tagline)}"></div>
    <div class="panel"><h2>Sections</h2><label>Features, one per line: icon | title | text</label><textarea class="big" name="features">${esc(L(h.features, f => `${f.icon} | ${f.title} | ${f.text}`))}</textarea>
    <div class="grid g2"><div><label>Steps heading</label><input name="steps_title" value="${esc(h.steps_title)}"></div><div><label>Business types heading</label><input name="types_title" value="${esc(h.types_title)}"></div></div>
    <label>Steps, one per line: title | text</label><textarea class="big" name="steps">${esc(L(h.steps, f => `${f.title} | ${f.text}`))}</textarea>
    <label>Business types, comma separated</label><input name="types" value="${esc((h.types || []).join(', '))}">
    <label>FAQ, one per line: question | answer</label><textarea class="big" name="faq">${esc(L(h.faq, f => `${f.q} | ${f.a}`))}</textarea></div>
    <div class="panel"><h2>Pricing</h2><label class="toggle"><input type="checkbox" name="pricing_show" ${h.pricing_show ? 'checked' : ''}> Show pricing section</label><label>Heading</label><input name="pricing_title" value="${esc(h.pricing_title)}">
    <label>Plans, one per line: name | price | note | highlight (yes/no) | feature; feature; feature</label><textarea class="big" name="pricing">${esc(L(h.pricing, p => `${p.name} | ${p.price} | ${p.note} | ${p.highlight ? 'yes' : 'no'} | ${(p.features || []).join('; ')}`))}</textarea></div>
    <div class="panel"><h2>SEO and footer</h2><label>Page title</label><input name="seo_title" value="${esc(h.seo_title)}"><label>Meta description</label><textarea name="seo_description" rows="2">${esc(h.seo_description)}</textarea><div class="grid g2"><div><label>Footer text</label><input name="footer" value="${esc(h.footer)}"></div><div><label>Contact email</label><input name="contact_email" value="${esc(h.contact_email)}"></div></div></div>
    <div class="row"><button class="btn">Save homepage</button><button type="button" class="btn danger" data-act="resethome">Reset to default</button></div></form>`;
  },

  async platform() {
    const s = await api('/admin/settings'), f = s.config.features, l = s.config.limits;
    $('#view').innerHTML = head('Platform', 'Site-wide controls') + `<form id="pf"><div class="panel"><h2>Access</h2>
    <label class="toggle"><input type="checkbox" name="signup_enabled" ${f.signup_enabled ? 'checked' : ''}> Allow new sign-ups</label><br>
    <label class="toggle"><input type="checkbox" name="google_signup" ${f.google_signup ? 'checked' : ''}> Show "Continue with Google"</label><br>
    <label class="toggle"><input type="checkbox" name="maintenance" ${f.maintenance ? 'checked' : ''}> Maintenance mode (only admins can use the app)</label>
    <label>Announcement banner (shown on homepage, login and dashboard; empty to hide)</label><input name="announcement" value="${esc(f.announcement)}" maxlength="240"></div>
    <div class="panel"><h2>Limits per user</h2><div class="grid g2"><div><label>AI calls per day (0 = unlimited)</label><input name="ai_calls_per_user_per_day" type="number" min="0" value="${l.ai_calls_per_user_per_day}"></div><div><label>Businesses per user (0 = unlimited)</label><input name="max_businesses_per_user" type="number" min="0" value="${l.max_businesses_per_user}"></div></div></div>
    <div class="panel"><h2>Admin account</h2><p class="small mute">Admin email from server setting: <b>${esc(s.admin_email || 'not set')}</b>. Promote other admins from the Users tab.</p></div>
    <button class="btn">Save platform settings</button></form>`;
  }
};

// ---------- events ----------
let stTimer = null;
function renderTest(d) {
  const box = $('#stres'); if (!box) return;
  if (!d || !d.checks || !d.checks.length) { box.innerHTML = '<p class="small mute">No test has been run yet.</p>'; return; }
  const s = d.summary || { total: d.checks.length, passed: d.checks.filter(c => c.ok && !c.skip).length, skipped: d.checks.filter(c => c.skip).length, failed: d.checks.filter(c => !c.ok).length };
  box.innerHTML = `<div class="row" style="margin:10px 0"><span class="pill ${s.failed ? 'bad' : 'ok'}">${s.failed ? s.failed + ' failed' : 'all good'}</span><span class="pill ok">${s.passed} passed</span><span class="pill">${s.skipped} skipped</span>${d.running ? '<span class="pill warn">running...</span>' : ''}<span class="mute small">${d.finished ? 'finished ' + ago(d.finished) : ''}${d.saved ? ' (last saved run)' : ''}</span></div>` +
    tbl(['Group', 'Check', 'Result', 'ms', 'Detail'], d.checks.map(c => `<tr><td class="small">${esc(c.group)}</td><td>${esc(c.name)}</td><td><span class="pill ${!c.ok ? 'bad' : c.skip ? '' : 'ok'}">${!c.ok ? 'FAIL' : c.skip ? 'skip' : 'ok'}</span></td><td>${c.ms ?? ''}</td><td class="small mono">${esc(c.detail)}</td></tr>`));
}
async function loadTest() {
  clearTimeout(stTimer);
  if (A.tab !== 'dash' || !$('#stres')) return;
  try { const d = await api('/admin/selftest'); renderTest(d); if (d.running) stTimer = setTimeout(loadTest, 3000); } catch { }
}
const act = {
  async selftest(el) { await busy(el, async () => { await api('/admin/selftest', { method: 'POST', body: { deep: el.dataset.deep === '1' } }); toast('Self-test started'); loadTest(); }); },
  logout() { localStorage.removeItem('upness_t'); A.token = null; A.me = null; render(); },
  copy(el) { navigator.clipboard?.writeText(el.dataset.text).then(() => toast('Copied')); },
  async user(el) {
    const d = await api('/admin/users/' + el.dataset.id), u = d.user; A.user = u;
    $('#udetail').innerHTML = `<div class="panel"><div class="row"><h2 class="grow">${esc(u.name || u.email)} <span class="pill ${u.status === 'active' ? 'ok' : 'bad'}">${u.status}</span> <span class="pill">${u.role}</span></h2></div>
    <p class="small mute">${esc(u.email)} · joined ${dt(u.created_at)} · last login ${ago(u.last_login_at)} · ${d.ai_calls_24h} AI calls in 24h · ${u.google ? 'Google sign-in' : 'Email sign-in'}</p>
    <div class="row"><button class="btn sm ${u.status === 'active' ? 'danger' : ''}" data-act="ustatus" data-id="${u.id}" data-v="${u.status === 'active' ? 'suspended' : 'active'}">${u.status === 'active' ? 'Suspend user' : 'Reactivate user'}</button>
    <button class="btn sm ghost" data-act="urole" data-id="${u.id}" data-v="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button><button class="btn sm ghost" data-act="upass" data-id="${u.id}">Set password</button><button class="btn sm danger" data-act="udel" data-id="${u.id}">Delete user</button></div>
    <h3 style="margin-top:16px">Businesses</h3>${tbl(['Name', 'Type', 'Leads', 'Orders', 'Videos', 'Autopilot'], d.businesses.map(b => `<tr><td>${esc(b.name)}</td><td>${esc(b.type)}</td><td>${b.leads}</td><td>${b.orders}</td><td>${b.content}</td><td>${b.autopilot ? 'on' : 'off'}</td></tr>`), 'No businesses')}
    <h3 style="margin-top:16px">Recent activity</h3>${tbl(['Time', 'Type', 'Request', 'Status', 'IP'], d.events.map(e => `<tr><td style="white-space:nowrap">${dt(e.created_at)}</td><td>${esc(e.type)}</td><td class="mono">${esc(e.method)} ${esc(e.path)}</td><td><span class="pill ${e.status >= 500 ? 'bad' : e.status >= 400 ? 'warn' : 'ok'}">${e.status}</span></td><td class="small">${esc(e.ip)}</td></tr>`), 'No activity')}</div>`;
    $('#udetail').scrollIntoView({ behavior: 'smooth' });
  },
  async ustatus(el) { await busy(el, async () => { await api('/admin/users/' + el.dataset.id, { method: 'PATCH', body: { status: el.dataset.v } }); toast('Updated'); V.users().then(() => act.user(el)); }); },
  async urole(el) { await busy(el, async () => { await api('/admin/users/' + el.dataset.id, { method: 'PATCH', body: { role: el.dataset.v } }); toast('Updated'); V.users().then(() => act.user(el)); }); },
  async upass(el) { const p = prompt('New password for this user (8+ characters):'); if (!p) return; await busy(el, async () => { await api(`/admin/users/${el.dataset.id}/password`, { method: 'POST', body: { password: p } }); toast('Password set'); }); },
  async udel(el) { if (!confirm('Delete this user and ALL their businesses and data? This cannot be undone.')) return; await busy(el, async () => { await api('/admin/users/' + el.dataset.id, { method: 'DELETE' }); toast('User deleted'); V.users(); }); },
  async runbiz(el) { await busy(el, async () => { const r = await api(`/admin/businesses/${el.dataset.id}/run`, { method: 'POST' }); toast('Autopilot: ' + r.status); V.biz(); }); },
  async delbiz(el) { if (!confirm('Delete this business and all its data?')) return; await busy(el, async () => { await api('/admin/businesses/' + el.dataset.id, { method: 'DELETE' }); V.biz(); }); },
  async healall(el) {
    await busy(el, async () => {
      const r = await api('/admin/models/heal', { method: 'POST' });
      $('#healres').innerHTML = tbl(['Agent', 'Result', 'Model in use'], r.map(x => `<tr><td>${esc(x.section)}</td><td><span class="pill ${x.ok ? 'ok' : 'bad'}">${x.ok ? (x.switched ? 'fixed' : 'ok') : 'FAILED'}</span> <span class="small mute">${esc(x.ok ? (x.switched ? 'switched from ' + x.switched.from : '') : x.error)}</span></td><td class="mono">${esc(x.ok ? x.provider + ' / ' + x.model : '-')}</td></tr>`));
      toast(r.every(x => x.ok) ? 'All agents are working' : 'Some agents could not be fixed. See details.', !r.every(x => x.ok));
    });
  },
  async closeplan() { $('#plandetail').innerHTML = ''; },
  async testsec(el) {
    const box = $('#res-' + el.dataset.sec), f = $('#aif'), k = el.dataset.sec;
    await busy(el, async () => {
      // save the current choice for this section first so the test uses it
      await api('/admin/settings', { method: 'PUT', body: { config: { routes: { [k]: routeFrom(f, k) } } } });
      try { const r = await api('/admin/test/' + k, { method: 'POST' }); box.className = 'res ok'; box.textContent = r.info; } catch (e) { box.className = 'res bad'; box.textContent = e.message; }
    });
  },
  async testkey(el) {
    const t = el.dataset.t, box = $('#rk-' + t), f = $('#kf');
    await busy(el, async () => {
      const sec = collectKeys(f); if (Object.keys(sec).length) { await api('/admin/settings', { method: 'PUT', body: { secrets: sec } }); }
      try { const r = await api('/admin/test/' + t, { method: 'POST' }); box.className = 'res ok'; box.textContent = r.info; } catch (e) { box.className = 'res bad'; box.textContent = e.message; }
    });
  },
  async clearkey(el) { if (!confirm('Remove this credential?')) return; await busy(el, async () => { await api('/admin/settings', { method: 'PUT', body: { secrets: { [el.dataset.k]: null } } }); V.keys(); }); },
  async resethome(el) { if (!confirm('Reset homepage to the default content?')) return; await busy(el, async () => { await api('/admin/home/reset', { method: 'POST' }); toast('Homepage reset'); V.home(); }); },
  async newplan(el) { planForm(); },
  async editplan(el) { const p = (await api('/admin/plans')).find(x => x.id === +el.dataset.id); planForm(p); },
  async delplan(el) { if (!confirm('Delete this plan? Users on it will have no plan.')) return; await busy(el, async () => { await api('/admin/plans/' + el.dataset.id, { method: 'DELETE' }); toast('Plan deleted'); V.billing(); }); },
  async assignplan(el) {
    const plans = await api('/admin/plans');
    const u = (await api('/admin/users/' + el.dataset.id)).user;
    const opts = plans.map(p => `<option value="${p.id}">${esc(p.name)} — setup ${inr(p.setup_charge)} / monthly ${inr(p.monthly_charge)}</option>`).join('');
    $('#plandetail').innerHTML = `<div class="panel"><h2>Assign plan — ${esc(u.email)}</h2><form id="planassignf" data-user-id="${u.id}">
    <div class="row"><select name="plan_id" class="grow"><option value="">— No plan —</option>${opts}</select></div>
    <div class="grid g2" style="margin-top:10px"><div><label>Custom setup charge ₹ (blank = plan price)</label><input name="setup_charge" type="number" min="0" placeholder="Plan default"></div>
    <div><label>Custom monthly charge ₹ (blank = plan price)</label><input name="monthly_charge" type="number" min="0" placeholder="Plan default"></div></div>
    <label>Note</label><input name="note" placeholder="e.g. Agarwal clinic, advance setup, GST extra">
    <button class="btn" style="margin-top:12px">Save assignment</button></form>
    <p class="small mute">Saving a plan with a setup charge creates the one-time setup invoice immediately.</p></div>`;
    $('#plandetail').scrollIntoView({ behavior: 'smooth' });
  },
  async payinv(el) { await busy(el, async () => { await api('/admin/billing/invoices/' + el.dataset.id, { method: 'PATCH', body: { status: 'paid' } }); toast('Invoice marked paid'); V.billing(); }); },
  async cancelinv(el) { if (!confirm('Cancel this invoice?')) return; await busy(el, async () => { await api('/admin/billing/invoices/' + el.dataset.id, { method: 'PATCH', body: { status: 'cancelled' } }); toast('Invoice cancelled'); V.billing(); }); },
  async geninv(el) { await busy(el, async () => { const r = await api('/admin/billing/invoices/generate', { method: 'POST' }); toast(r.created + ' monthly invoices created'); V.billing(); }); }
};
const routeFrom = (f, k) => ({ provider: f[k + '_provider'].value, model: f[k + '_model'].value.trim(), grounding: !!f[k + '_grounding']?.checked });
const collectKeys = f => { const o = {}; for (const [, items] of KEYS) for (const [k] of items) { const v = f[k]?.value.trim(); if (v) o[k] = v; } return o; };
const lines = v => String(v || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => x.split('|').map(p => p.trim()));
function planForm(p) {
  const box = $('#plandetail'); if (!box) return;
  box.innerHTML = `<div class="panel"><h2>${p ? 'Edit plan' : 'New plan'}</h2><form id="planf" ${p ? `data-edit-id="${p.id}"` : ''}>
  <div class="grid g2"><div><label>Plan name</label><input name="name" required value="${esc(p?.name || '')}"></div><div><label>Note (shown in list)</label><input name="note" value="${esc(p?.note || '')}"></div>
  <div><label>Setup charge ₹ (one-time)</label><input name="setup_charge" type="number" min="0" value="${p?.setup_charge ?? 0}"></div><div><label>Monthly charge ₹</label><input name="monthly_charge" type="number" min="0" value="${p?.monthly_charge ?? 0}"></div></div>
  <label>Features, comma separated</label><input name="features" value="${esc((p?.features || []).join(', '))}">
  <label class="toggle" style="margin-top:12px"><input type="checkbox" name="active" ${p?.active !== false ? 'checked' : ''}> Active (can be assigned)</label>
  <div class="row" style="margin-top:12px"><button class="btn">${p ? 'Save plan' : 'Create plan'}</button>${p ? `<button type="button" class="btn ghost" data-act="closeplan">Cancel</button>` : ''}</div></form></div>`;
  box.scrollIntoView({ behavior: 'smooth' });
}

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]'); if (a) { act[a.dataset.act]?.(a, e); return; }
  const t = e.target.closest('[data-tab]'); if (t) { A.tab = t.dataset.tab; render(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.prov) { const m = t.closest('.agent').querySelector(`[name="${t.dataset.prov}_model"]`); m.setAttribute('list', 'dl-' + t.value); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button:not([type=button])'), id = f.id;
  await busy(btn, async () => {
    if (id === 'loginf') { const r = await api('/auth/login', { method: 'POST', body: fd(f) }); A.token = r.token; localStorage.setItem('upness_t', r.token); A.me = await api('/me'); render(); }
    else if (id === 'uqf') { A.uq = f.q.value; V.users(); }
    else if (id === 'bqf') { A.bq = f.q.value; V.biz(); }
    else if (id === 'lf') { A.lf = { view: f.view.value, level: f.level?.value || '', type: f.type?.value || '', user: f.user?.value || '', q: f.q?.value || '' }; V.logs(); }
    else if (id === 'aif') {
      const routes = {}; for (const k of Object.keys(AGENTS)) routes[k] = routeFrom(f, k);
      const media = {}; for (const k of ['image_provider', 'image_model', 'image_size', 'fal_image_model', 'fal_image_size', 'video_mode', 'video_model', 'openai_video_style', 'elevenlabs_voice', 'elevenlabs_model']) media[k] = f[k].value;
      const backups = String(f.backups.value || '').split('\n').map(x => x.split('|').map(p => p.trim())).filter(p => p[0] && p[1]).map(p => ({ provider: p[0].toLowerCase(), model: p[1] }));
      await api('/admin/settings', { method: 'PUT', body: { config: { routes, media, backups } } }); toast('AI settings saved');
    }
    else if (id === 'kf') { await api('/admin/settings', { method: 'PUT', body: { secrets: collectKeys(f) } }); toast('Credentials saved'); V.keys(); }
    else if (id === 'planf') {
      const d = fd(f);
      const body = { name: d.name, note: d.note, setup_charge: +d.setup_charge || 0, monthly_charge: +d.monthly_charge || 0, features: (d.features || '').split(',').map(x => x.trim()).filter(Boolean), active: f.active.checked };
      const editId = f.getAttribute('data-edit-id');
      if (editId) { await api('/admin/plans/' + editId, { method: 'PATCH', body }); }
      else await api('/admin/plans', { method: 'POST', body });
      toast('Plan saved'); V.billing();
    }
    else if (id === 'planassignf') {
      const d = fd(f);
      await api('/admin/billing/assign', { method: 'POST', body: { user_id: +f.getAttribute('data-user-id'), plan_id: d.plan_id || null, setup_charge: d.setup_charge, monthly_charge: d.monthly_charge, note: d.note } });
      toast('Plan assigned'); V.billing();
    }
    else if (id === 'pf') {
      await api('/admin/settings', { method: 'PUT', body: { config: { features: { signup_enabled: f.signup_enabled.checked, google_signup: f.google_signup.checked, maintenance: f.maintenance.checked, announcement: f.announcement.value }, limits: { ai_calls_per_user_per_day: f.ai_calls_per_user_per_day.value, max_businesses_per_user: f.max_businesses_per_user.value } } } });
      toast('Platform settings saved');
    }
    else if (id === 'hf') {
      const d = fd(f);
      const body = { brand: d.brand, accent: d.accent, cta_text: d.cta_text, cta2_text: d.cta2_text, hero_title: d.hero_title, hero_sub: d.hero_sub, tagline: d.tagline, steps_title: d.steps_title, types_title: d.types_title, pricing_title: d.pricing_title, seo_title: d.seo_title, seo_description: d.seo_description, footer: d.footer, contact_email: d.contact_email, pricing_show: f.pricing_show.checked,
        features: lines(d.features).map(p => ({ icon: p[0], title: p[1], text: p.slice(2).join(' | ') })),
        steps: lines(d.steps).map(p => ({ title: p[0], text: p.slice(1).join(' | ') })),
        types: d.types.split(',').map(x => x.trim()).filter(Boolean),
        faq: lines(d.faq).map(p => ({ q: p[0], a: p.slice(1).join(' | ') })),
        pricing: lines(d.pricing).map(p => ({ name: p[0], price: p[1], note: p[2], highlight: /^y/i.test(p[3] || ''), features: (p[4] || '').split(';').map(x => x.trim()).filter(Boolean) })) };
      await api('/admin/home', { method: 'PUT', body }); toast('Homepage saved. It is live.');
    }
  });
});
boot();
