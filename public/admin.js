const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const A = { token: localStorage.getItem('upness_t'), me: null, tab: (location.hash || '#dashboard').slice(1).split('/')[0] || 'dashboard', pg: {}, orModels: null };
const NAV = [['dashboard', '📊', 'Dashboard'], ['users', '👥', 'Users'], ['clients', '🏢', 'Clients'], ['logs', '🧾', 'Activity logs'], '—Platform',
  ['models', '🧠', 'AI & models'], ['creds', '🔑', 'API & credentials'], ['homepage', '🌐', 'Homepage & SEO'], ['general', '⚙️', 'Site settings']];

async function api(path, o = {}) {
  const r = await fetch('/api/admin' + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + A.token }, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) { localStorage.removeItem('upness_t'); A.token = null; render(); } throw new Error(d.error || 'Something went wrong'); }
  return d;
}
function toast(m, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), err ? 5000 : 2800); }
async function busy(btn, fn) {
  const old = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}
const fmtD = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
const ago = d => { if (!d) return 'never'; const m = (Date.now() - new Date(d)) / 6e4; return m < 1 ? 'just now' : m < 60 ? Math.round(m) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const num = n => Number(n || 0).toLocaleString('en-IN');
const initials = s => esc(String(s || '?').trim().slice(0, 1).toUpperCase());
const av = u => `<span class="avatar">${u.avatar ? `<img src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : initials(u.name || u.email)}</span>`;
const detail = d => { const s = JSON.stringify(d || {}); return s === '{}' ? '' : esc(s.length > 160 ? s.slice(0, 160) + '…' : s); };
const rolePill = r => `<span class="pill ${r === 'admin' ? 'blue' : ''}">${esc(r)}</span>`;
const statusPill = s => `<span class="pill ${s === 'active' ? 'ok' : 'bad'}">${esc(s)}</span>`;

function pager(key, total, size, fn) {
  const p = A.pg[key] || 1, pages = Math.max(1, Math.ceil(total / size));
  return `<div class="pager"><span>${total} total</span><button class="btn ghost sm" data-pg="${key}" data-d="-1" ${p <= 1 ? 'disabled' : ''}>Prev</button><span>${p} / ${pages}</span><button class="btn ghost sm" data-pg="${key}" data-d="1" ${p >= pages ? 'disabled' : ''}>Next</button></div>`;
}
// 30-day bar chart as inline SVG (one colour; values readable on hover + first/last labels)
function bars(data, label) {
  const W = 600, H = 130, pad = 22, max = Math.max(1, ...data.map(d => d.v)), bw = (W - 8) / data.length;
  return `<svg class="chart" viewBox="0 0 ${W} ${H + pad}" role="img" aria-label="${esc(label)}">
  <line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="#dde3ea"/>
  ${data.map((d, i) => { const h = d.v / max * (H - 14); return `<rect x="${4 + i * bw + 1}" y="${H - h}" width="${Math.max(2, bw - 3)}" height="${Math.max(h, d.v ? 2 : 0)}" rx="2" fill="#2d5bff"><title>${esc(d.label)}: ${d.v}</title></rect>`; }).join('')}
  <text x="4" y="${H + 15}">${esc(data[0]?.label)}</text><text x="${W - 4}" y="${H + 15}" text-anchor="end">${esc(data.at(-1)?.label)}</text>
  <text x="${W - 4}" y="11" text-anchor="end">max ${max}</text></svg>`;
}

// ---------- shell ----------
async function boot() {
  if (A.token) { try { const m = await fetch('/api/me', { headers: { Authorization: 'Bearer ' + A.token } }); if (m.ok) A.me = await m.json(); else A.token = null; } catch { } }
  render();
}
function render() {
  const root = $('#root');
  if (!A.token || !A.me) return root.innerHTML = loginView();
  if (A.me.role !== 'admin') return root.innerHTML = `<div class="center"><div class="auth"><h2>Admin only</h2><p class="mute">${esc(A.me.email)} is not an admin.</p><a class="btn" href="/app">Go to the app</a></div></div>`;
  root.innerHTML = `<div class="app"><aside class="rail"><div class="logo">upness<b>.ai</b></div><span class="tag">Admin</span>
  ${NAV.map(n => typeof n === 'string' ? `<div class="sep">${n.slice(1)}</div>` : `<button class="n ${A.tab === n[0] ? 'on' : ''}" data-tab="${n[0]}"><span aria-hidden="true">${n[1]}</span>${n[2]}</button>`).join('')}
  <div class="foot"><a href="/" target="_blank" rel="noopener">View homepage ↗</a><a href="/app">Open user app</a><button data-act="logout">Log out (${esc(A.me.email)})</button></div></aside>
  <main id="view"></main></div>`;
  go(A.tab);
}
function loginView() {
  return `<div class="center"><form class="auth" id="loginf"><div class="logo" style="color:var(--ink)">upness<b style="color:var(--blue)">.ai</b> <span class="pill blue">admin</span></div>
  <label>Admin email</label><input name="email" type="email" required autocomplete="email"><label>Password</label><input name="password" type="password" required autocomplete="current-password">
  <button class="btn" style="width:100%;margin-top:16px;padding:10px">Log in</button><p class="small mute">Signed in with Google? Use the user app first, then come back here.</p></form></div>`;
}
function go(tab) { A.tab = tab; location.hash = tab; document.querySelectorAll('.rail button.n').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); (views[tab] || views.dashboard)(); }
const head = (t, p, extra = '') => `<div class="head"><div><h1>${t}</h1>${p ? `<p>${p}</p>` : ''}</div><div class="row">${extra}</div></div>`;
const loading = () => { $('#view').innerHTML = '<p class="empty">Loading...</p>'; };
const view = h => { $('#view').innerHTML = h; };

// ---------- views ----------
const views = {
  async dashboard() {
    loading(); const s = await api('/stats'), u = s.users, c = s.system.configured;
    const todo = [['openrouter_key', 'OpenRouter key (content, leads, agent)'], ['gemini_key', 'Gemini key (research)'], ['google_client_id', 'Google sign-in'], ['elevenlabs_key', 'ElevenLabs voice'], ['fal_key', 'fal.ai images & video'], ['razorpay_key_id', 'Razorpay payments']].filter(([k]) => !c[k]);
    view(`${head('Dashboard', 'Everything happening on the platform')}
    ${todo.length ? `<div class="panel" style="border-color:#f5d48a;background:#fffaf0"><b>Finish setup</b> <span class="mute">- not connected yet:</span> ${todo.map(t => `<span class="pill warn">${esc(t[1])}</span>`).join(' ')} <a href="#creds" data-tab="creds">Add keys →</a></div>` : ''}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="stat"><b>${num(u.total)}</b><span>users</span><small>+${u.new7} this week · ${u.active7} active (7d)</small></div>
      <div class="stat"><b>${num(s.businesses.total)}</b><span>clients (businesses)</span><small>${s.businesses.autopilot} on autopilot</small></div>
      <div class="stat"><b>${num(s.leads.total)}</b><span>leads captured</span><small>+${s.leads.new7} this week</small></div>
      <div class="stat"><b>${inr(s.orders.revenue)}</b><span>paid order value</span><small>${num(s.orders.total)} orders</small></div>
      <div class="stat"><b>${num(s.content.total)}</b><span>content items</span></div>
      <div class="stat"><b>${num(s.ai.calls)}</b><span>AI calls (7d)</span><small>${s.ai.failed} failed · ${num(s.ai.tin + s.ai.tout)} tokens</small></div>
      <div class="stat"><b>${s.runs.total}</b><span>autopilot runs (7d)</span><small>${s.runs.bad} need attention</small></div>
      <div class="stat"><b>${u.suspended}</b><span>suspended users</span><small>${u.google} via Google · ${u.admins} admin${u.admins === 1 ? '' : 's'}</small></div></div>
    <div class="grid g2"><div class="panel"><h3>New users · 30 days</h3>${bars(s.signups, 'New users per day, last 30 days')}</div><div class="panel"><h3>New leads · 30 days</h3>${bars(s.leadsSeries, 'New leads per day, last 30 days')}</div></div>
    <div class="grid g2"><div class="panel"><h3>AI usage by section · 7 days</h3>${s.aiBySection.length ? `<div class="scroll"><table class="tbl"><tr><th>Section</th><th>Calls</th><th>Failed</th><th>Avg time</th><th>Tokens</th></tr>${s.aiBySection.map(r => `<tr><td>${esc(r.section)}</td><td>${r.calls}</td><td>${r.failed ? `<span class="pill bad">${r.failed}</span>` : 0}</td><td>${(r.avg_ms / 1000).toFixed(1)}s</td><td>${num(r.tokens)}</td></tr>`).join('')}</table></div>` : '<p class="empty">No AI calls yet.</p>'}
      ${s.errors.length ? `<h3 style="margin-top:12px">Latest AI errors</h3>${s.errors.map(e => `<div class="small" style="margin-top:6px"><span class="pill bad">${esc(e.section)}</span> ${esc(e.provider)}/${esc(e.model)} · ${ago(e.created_at)}<br><span class="mute">${esc(e.error)}</span></div>`).join('')}` : ''}</div>
    <div class="panel"><div class="row"><h3 class="grow">Recent activity</h3><a href="#logs" data-tab="logs">All logs →</a></div>${s.recent.map(l => `<div style="border-top:1px solid #edf0f5;padding:8px 0"><span class="pill ${l.actor === 'admin' ? 'blue' : ''}">${esc(l.action)}</span> <span class="small">${esc(l.email || l.actor)}</span> <span class="mute small">· ${ago(l.created_at)}</span><div class="det">${detail(l.detail)}</div></div>`).join('') || '<p class="empty">Nothing yet.</p>'}</div></div>
    <p class="small mute">Server: Node ${esc(s.system.node)} · ${esc(s.system.env)} · up ${Math.round(s.system.uptime / 3600 * 10) / 10}h · ${s.system.memoryMb} MB</p>`);
  },

  async users() {
    loading(); const p = A.pg.users || 1, f = A.uf || {};
    const d = await api(`/users?page=${p}&q=${encodeURIComponent(f.q || '')}&role=${f.role || ''}&status=${f.status || ''}`);
    view(`${head('Users', 'Everyone who signed up. Click a row to see their activity and manage the account.')}
    <form class="panel row" id="uf"><input class="grow" name="q" placeholder="Search name or email" value="${esc(f.q || '')}"><select name="role" style="width:auto"><option value="">All roles</option><option ${f.role === 'user' ? 'selected' : ''}>user</option><option ${f.role === 'admin' ? 'selected' : ''}>admin</option></select>
    <select name="status" style="width:auto"><option value="">Any status</option><option ${f.status === 'active' ? 'selected' : ''}>active</option><option ${f.status === 'suspended' ? 'selected' : ''}>suspended</option></select><button class="btn">Search</button></form>
    <div class="panel scroll"><table class="tbl"><tr><th>User</th><th>Role</th><th>Status</th><th>Clients</th><th>Sign-in</th><th>Last seen</th><th>Joined</th></tr>
    ${d.rows.map(u => `<tr class="click" data-user="${u.id}"><td>${av(u)}<b>${esc(u.name || '-')}</b><div class="small mute">${esc(u.email)}</div></td><td>${rolePill(u.role)}</td><td>${statusPill(u.status)}</td><td>${u.businesses}</td><td>${u.google ? 'Google' : 'Email'}</td><td>${ago(u.last_login_at)}</td><td>${fmtD(u.created_at)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No users match.</td></tr>'}</table>${pager('users', d.total, d.size)}</div>`);
  },
  async user(id) {
    loading(); const d = await api('/users/' + id), u = d.user, self = u.id === A.me.id;
    view(`${head(`${av(u)}${esc(u.name || u.email)}`, `${esc(u.email)} · joined ${fmtD(u.created_at)} · last seen ${ago(u.last_login_at)} · ${u.login_count || 0} sign-ins · ${u.google ? 'Google' : 'email'} account`, `<button class="btn ghost" data-tab="users">← Users</button>`)}
    <div class="panel"><div class="row">${rolePill(u.role)} ${statusPill(u.status)}<span class="grow"></span>
    ${self ? '<span class="mute small">This is you.</span>' : `<button class="btn ghost sm" data-act="ustatus" data-id="${u.id}" data-v="${u.status === 'active' ? 'suspended' : 'active'}">${u.status === 'active' ? 'Suspend' : 'Re-activate'}</button>
    <button class="btn ghost sm" data-act="urole" data-id="${u.id}" data-v="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
    <button class="btn ghost sm" data-act="upw" data-id="${u.id}">Reset password</button><button class="btn danger sm" data-act="udel" data-id="${u.id}" data-email="${esc(u.email)}">Delete</button>`}</div></div>
    <div class="panel"><h2>Their businesses</h2>${d.businesses.length ? `<div class="scroll"><table class="tbl"><tr><th>Name</th><th>Type</th><th>City</th><th>Leads</th><th>Orders</th><th>Autopilot</th></tr>${d.businesses.map(b => `<tr class="click" data-client="${b.id}"><td><b>${esc(b.name)}</b></td><td>${esc(b.type)}</td><td>${esc(b.city || '-')}</td><td>${b.leads}</td><td>${b.orders}</td><td>${b.autopilot ? '<span class="pill ok">on</span>' : '<span class="pill">off</span>'}</td></tr>`).join('')}</table></div>` : '<p class="empty">No businesses yet.</p>'}</div>
    <div class="panel"><h2>Activity (latest 60)</h2>${logTable(d.logs, false)}</div>`);
  },

  async clients() {
    loading(); const p = A.pg.clients || 1, f = A.cf || {};
    const d = await api(`/businesses?page=${p}&q=${encodeURIComponent(f.q || '')}&type=${f.type || ''}`);
    view(`${head('Clients', 'Every business on the platform with its numbers. Click one to see all its data.')}
    <form class="panel row" id="cf"><input class="grow" name="q" placeholder="Search business, city or owner email" value="${esc(f.q || '')}"><button class="btn">Search</button></form>
    <div class="panel scroll"><table class="tbl"><tr><th>Business</th><th>Owner</th><th>Leads</th><th>Orders</th><th>Paid</th><th>Content</th><th>Autopilot</th><th>Last run</th></tr>
    ${d.rows.map(b => `<tr class="click" data-client="${b.id}"><td><b>${esc(b.name)}</b><div class="small mute">${esc(b.type)}${b.city ? ' · ' + esc(b.city) : ''}</div></td><td class="small">${esc(b.owner)}</td><td>${b.leads}</td><td>${b.orders}</td><td>${inr(b.revenue)}</td><td>${b.content}</td><td>${b.autopilot ? '<span class="pill ok">on</span>' : '<span class="pill">off</span>'}</td><td>${ago(b.last_run)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No clients.</td></tr>'}</table>${pager('clients', d.total, d.size)}</div>`);
  },
  async client(id) {
    loading(); const d = await api('/businesses/' + id), b = d.business, p = b.ai_profile || {};
    view(`${head(esc(b.name), `${esc(b.type)}${b.city ? ' · ' + esc(b.city) : ''} · owner <a href="#users/${b.user_id}" data-user="${b.user_id}">${esc(b.owner)}</a> · created ${fmtD(b.created_at)}`, `<button class="btn ghost" data-tab="clients">← Clients</button>`)}
    <div class="panel"><div class="row"><span class="pill ${b.autopilot?.enabled ? 'ok' : ''}">Autopilot ${b.autopilot?.enabled ? 'on · ' + b.autopilot.hour + ':00 IST' : 'off'}</span>
    ${b.website ? `<a class="small" href="${esc(/^https?:/.test(b.website) ? b.website : 'https://' + b.website)}" target="_blank" rel="noopener">${esc(b.website)}</a>` : ''}${b.phone ? `<span class="small mute">${esc(b.phone)}</span>` : ''}<span class="grow"></span>
    <button class="btn ghost sm" data-act="aptoggle" data-id="${b.id}" data-v="${b.autopilot?.enabled ? 0 : 1}">${b.autopilot?.enabled ? 'Turn autopilot off' : 'Turn autopilot on'}</button><button class="btn ghost sm" data-act="aprun" data-id="${b.id}">Run now</button><button class="btn danger sm" data-act="cdel" data-id="${b.id}" data-name="${esc(b.name)}">Delete client</button></div>
    ${p.summary ? `<p style="margin:12px 0 0">${esc(p.summary)}</p>` : ''}</div>
    <div class="grid g4" style="margin-bottom:14px">${d.audience.map(a => `<div class="stat"><b>${num(a.followers)}</b><span>${esc(a.platform)}</span></div>`).join('')}<div class="stat"><b>${d.leads.length}</b><span>latest leads shown</span></div><div class="stat"><b>${d.orders.length}</b><span>latest orders shown</span></div></div>
    <div class="grid g2"><div class="panel scroll"><h2>Leads</h2>${d.leads.length ? `<table class="tbl"><tr><th>Lead</th><th>Status</th><th>Score</th><th>When</th></tr>${d.leads.map(l => `<tr><td><b>${esc(l.name || l.phone || l.email)}</b><div class="small mute">${esc([l.phone, l.source].filter(Boolean).join(' · '))}</div></td><td>${esc(l.status)}</td><td>${l.score ?? '-'}</td><td>${ago(l.created_at)}</td></tr>`).join('')}</table>` : '<p class="empty">None.</p>'}</div>
    <div class="panel scroll"><h2>Orders</h2>${d.orders.length ? `<table class="tbl"><tr><th>Customer</th><th>Amount</th><th>Status</th><th>Payment</th></tr>${d.orders.map(o => `<tr><td><b>${esc(o.customer_name || '-')}</b><div class="small mute">${esc(o.items || '')}</div></td><td>${inr(o.amount)}</td><td>${esc(o.status)}</td><td><span class="pill ${o.payment_status === 'paid' ? 'ok' : 'warn'}">${esc(o.payment_status)}</span></td></tr>`).join('')}</table>` : '<p class="empty">None.</p>'}</div></div>
    <div class="grid g2"><div class="panel"><h2>Content</h2>${d.content.map(c => `<div style="border-top:1px solid #edf0f5;padding:6px 0"><b>${esc(c.title)}</b> <span class="pill">${esc(c.kind)}</span> <span class="pill">${esc(c.status)}</span> <span class="mute small">${ago(c.created_at)}</span></div>`).join('') || '<p class="empty">None.</p>'}</div>
    <div class="panel"><h2>Autopilot runs</h2>${d.runs.map(r => `<div style="border-top:1px solid #edf0f5;padding:8px 0"><b>${ago(r.started_at)}</b> <span class="pill ${r.status === 'done' ? 'ok' : 'warn'}">${esc(r.status)}</span><div class="steps" style="margin-top:6px">${(r.steps || []).map(s => `<div class="step" title="${esc(s.note)}"><span class="dot ${s.ok ? '' : 'bad'}"></span>${esc(s.name)}</div>`).join('')}</div></div>`).join('') || '<p class="empty">No runs.</p>'}</div></div>
    <div class="panel"><h2>Activity for this client</h2>${logTable(d.logs, false)}</div>`);
  },

  async logs() {
    loading(); const p = A.pg.logs || 1, f = A.lf || {};
    const qs = new URLSearchParams({ page: p, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }).toString();
    const d = await api('/logs?' + qs);
    view(`${head('Activity logs', 'Sign-ins, signups, AI actions, content, orders and every admin change.', `<button class="btn ghost" data-act="csv">Export CSV</button>`)}
    <form class="panel row" id="lf"><input class="grow" name="q" placeholder="Search action, email or details" value="${esc(f.q || '')}">
    <select name="action" style="width:auto"><option value="">All actions</option>${d.actions.map(a => `<option value="${esc(a.action)}" ${f.action === a.action ? 'selected' : ''}>${esc(a.action)} (${a.n})</option>`).join('')}</select>
    <select name="actor" style="width:auto"><option value="">All actors</option>${['user', 'admin', 'system', 'visitor'].map(a => `<option ${f.actor === a ? 'selected' : ''}>${a}</option>`).join('')}</select>
    <input name="from" type="date" style="width:auto" value="${esc(f.from || '')}" aria-label="From date"><input name="to" type="date" style="width:auto" value="${esc(f.to || '')}" aria-label="To date"><button class="btn">Filter</button></form>
    <div class="panel scroll">${logTable(d.rows, true)}${pager('logs', d.total, d.size)}</div>`);
  },

  async models() {
    loading(); const [m, usage] = await Promise.all([api('/models'), api('/ai-usage?size=15')]);
    const SEC = [['analyze', 'Business analysis', 'Reads a business + website and builds its setup'], ['research', 'Research', 'Trends, keywords, competitor gaps (Gemini with Google Search works best)'], ['content', 'Content writing', 'Video scripts, posts, SEO articles'], ['leads', 'Lead scoring & replies', 'Cheap + fast is fine'], ['growth', 'Growth plans', 'Weekly follower plan'], ['agent', 'AI agent (chat)', 'Needs tool-calling: use an OpenRouter model'], ['fallback', 'Fallback', 'Used when a section’s model fails']];
    const prov = k => k === 'research' ? ['gemini', 'openrouter', 'anthropic'] : k === 'agent' ? ['openrouter'] : ['openrouter', 'gemini', 'anthropic'];
    view(`${head('AI & models', 'Choose which model handles each part of the product. Keys live in API & credentials.', `<button class="btn ghost" data-act="loadmodels">Load OpenRouter model list</button>`)}
    <datalist id="orm">${(A.orModels || []).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</datalist>
    <form class="panel" id="mf">${SEC.map(([k, t, d]) => `<div class="cred"><div class="row"><div style="flex:1 1 220px"><b>${t}</b><div class="small mute">${d}</div></div>
      <select name="${k}_provider" style="width:130px">${prov(k).map(p => `<option ${m[k].provider === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <input name="${k}_model" list="orm" value="${esc(m[k].model)}" style="flex:1 1 260px;width:auto" aria-label="${t} model id">
      ${k === 'research' ? `<label class="small" style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" name="research_grounding" style="width:auto" ${m.research.grounding !== false ? 'checked' : ''}>Google Search grounding</label>` : ''}
      <button type="button" class="btn ghost sm" data-act="mtest" data-k="${k}">Test</button></div></div>`).join('')}
    <h3 style="margin-top:18px">Media models</h3>
    ${[['image', 'Images (fal.ai)', 'e.g. fal-ai/flux/schnell, fal-ai/flux/dev'], ['video', 'Video clips (fal.ai)', 'e.g. fal-ai/ltx-video, fal-ai/kling-video/v2/master/text-to-video'], ['voice', 'Voice (ElevenLabs)', 'model id e.g. eleven_multilingual_v2']].map(([k, t, d]) => `<div class="cred"><div class="row"><div style="flex:1 1 220px"><b>${t}</b><div class="small mute">${d}</div></div><input name="${k}_model" value="${esc(m[k].model)}" style="flex:1 1 260px;width:auto" aria-label="${t}"></div></div>`).join('')}
    <div class="row" style="margin-top:14px"><button class="btn">Save models</button><span class="small mute">Changes apply within ~20 seconds.</span></div></form>
    <div class="panel scroll"><h2>Recent AI calls</h2>${usage.rows.length ? `<table class="tbl"><tr><th>When</th><th>Section</th><th>Model</th><th>Result</th><th>Time</th><th>Tokens</th><th>Client</th></tr>${usage.rows.map(r => `<tr><td>${ago(r.created_at)}</td><td>${esc(r.section)}</td><td class="small">${esc(r.provider)}/${esc(r.model)}</td><td>${r.ok ? '<span class="pill ok">ok</span>' : `<span class="pill bad" title="${esc(r.error)}">failed</span> <span class="small mute">${esc((r.error || '').slice(0, 70))}</span>`}</td><td>${(r.ms / 1000).toFixed(1)}s</td><td>${num((r.tokens_in || 0) + (r.tokens_out || 0))}</td><td class="small">${esc(r.business || '-')}</td></tr>`).join('')}</table>` : '<p class="empty">No AI calls yet.</p>'}</div>`);
  },

  async creds() {
    loading(); const { creds, googleRedirectUri } = await api('/credentials');
    const groups = {}; Object.entries(creds).forEach(([k, v]) => (groups[v.group] ||= []).push([k, v]));
    const test = { 'Google sign-in': 'google', 'Research (Gemini)': 'gemini', 'AI models (OpenRouter)': 'openrouter', 'Voice (ElevenLabs)': 'elevenlabs', 'Images & video (fal.ai)': 'fal', 'Payments (Razorpay)': 'razorpay' };
    view(`${head('API & credentials', 'Keys are encrypted before they are stored. Users never see them. Leave a field empty to keep the current value.')}
    <form id="cf2">${Object.entries(groups).map(([g, items]) => `<div class="panel"><div class="row"><h2 class="grow">${esc(g)}</h2>${test[g] ? `<button type="button" class="btn ghost sm" data-act="ctest" data-k="${test[g]}">Test connection${test[g] === 'fal' ? ' (makes 1 image)' : ''}</button>` : ''}${g === 'Research (Gemini)' ? '<button type="button" class="btn ghost sm" data-act="ctest" data-k="serper">Test Serper</button>' : ''}${g === 'AI models (OpenRouter)' ? '<button type="button" class="btn ghost sm" data-act="ctest" data-k="anthropic">Test Anthropic</button>' : ''}</div>
      ${g === 'Google sign-in' ? `<p class="small mute">In Google Cloud Console → APIs &amp; Services → Credentials → OAuth client ID (Web application), add this <b>Authorized redirect URI</b>:</p><div class="row"><code class="grow">${esc(googleRedirectUri)}</code><button type="button" class="btn ghost sm" data-act="copy" data-text="${esc(googleRedirectUri)}">Copy</button></div>` : ''}
      ${items.map(([k, v]) => `<div class="cred"><label for="k_${k}">${esc(v.label)} ${v.set ? `<span class="pill ok">set via ${v.source}</span>` : '<span class="pill">not set</span>'}</label>
        <div class="row"><input class="grow" id="k_${k}" name="${k}" ${v.value !== undefined ? `value="${esc(v.value)}"` : 'type="password"'} placeholder="${v.set && v.value === undefined ? v.hint + '  (saved - type to replace)' : 'Paste here'}" autocomplete="off">${v.source === 'admin' ? `<button type="button" class="btn danger sm" data-act="cclear" data-k="${k}">Remove</button>` : ''}</div></div>`).join('')}</div>`).join('')}
    <button class="btn">Save credentials</button></form>`);
  },

  async homepage() {
    loading(); const s = await api('/site'), h = s.home, seo = s.seo, t = A.hpTab || 'content';
    const lenCls = (n, lo, hi) => n >= lo && n <= hi ? 'good' : 'bad';
    const list = (name, items, fields, addLabel) => `<div data-list="${name}">${items.map((it, i) => `<div class="item" data-i="${i}"><div class="row">${fields.map(([f, ph, w, area]) => area ? `<textarea data-f="${f}" placeholder="${ph}" style="flex:${w || 3} 1 240px;width:auto;min-height:48px">${esc(it[f])}</textarea>` : `<input data-f="${f}" placeholder="${ph}" value="${esc(it[f])}" style="flex:${w || 1} 1 ${w ? 130 : 90}px;width:auto">`).join('')}<button type="button" class="btn danger sm" data-act="rmrow" aria-label="Remove">✕</button></div></div>`).join('')}<button type="button" class="btn ghost sm" data-act="addrow" data-list="${name}">+ ${addLabel}</button></div>`;
    view(`${head('Homepage & SEO', 'Edit what visitors see at <code>/</code>. The page is rendered on the server with full SEO markup.', `<a class="btn ghost" href="/" target="_blank" rel="noopener">Open homepage ↗</a>`)}
    <div class="tabs">${[['content', 'Content'], ['seo', 'SEO']].map(([k, l]) => `<button data-hp="${k}" class="${t === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${t === 'content' ? `<form class="panel" id="hf"><h2>Hero</h2><label>Badge</label><input name="heroBadge" value="${esc(h.heroBadge)}"><label>Headline (the main H1)</label><input name="heroTitle" value="${esc(h.heroTitle)}"><label>Sub-headline</label><textarea name="heroSub">${esc(h.heroSub)}</textarea>
      <div class="grid g2"><div><label>Primary button</label><input name="ctaPrimary" value="${esc(h.ctaPrimary)}"></div><div><label>Secondary button</label><input name="ctaSecondary" value="${esc(h.ctaSecondary)}"></div></div>
      <h2 style="margin-top:18px">Highlights under the hero</h2>${list('stats', h.stats, [['v', 'Value e.g. 8+'], ['l', 'Label', 3]], 'Add highlight')}
      <h2 style="margin-top:18px">Features</h2>${list('features', h.features, [['icon', 'Emoji'], ['t', 'Title', 2], ['d', 'Description', 4, true]], 'Add feature')}
      <h2 style="margin-top:18px">How it works</h2>${list('steps', h.steps, [['t', 'Step title', 2], ['d', 'Description', 4, true]], 'Add step')}
      <h2 style="margin-top:18px">FAQ <span class="small mute">(also sent to Google as FAQ rich results)</span></h2>${list('faqs', h.faqs, [['q', 'Question', 2], ['a', 'Answer', 4, true]], 'Add question')}
      <h2 style="margin-top:18px">Closing banner & footer</h2><div class="grid g2"><div><label>Title</label><input name="finalTitle" value="${esc(h.finalTitle)}"></div><div><label>Text</label><input name="finalSub" value="${esc(h.finalSub)}"></div></div><label>Footer text</label><input name="footer" value="${esc(h.footer)}">
      <label>Custom CSS (advanced)</label><textarea name="customCss" style="font-family:ui-monospace,monospace" placeholder=".hero{...}">${esc(h.customCss)}</textarea>
      <div class="row" style="margin-top:14px"><button class="btn">Save homepage</button><button type="button" class="btn ghost" data-act="hreset">Reset to defaults</button></div></form>`
    : `<form class="panel" id="sf"><h2>Search & sharing</h2><label>Page title <span class="count ${lenCls(seo.title.length, 30, 60)}" id="ct">${seo.title.length}/60</span></label><input name="title" value="${esc(seo.title)}" data-count="ct" data-lo="30" data-hi="60">
      <label>Meta description <span class="count ${lenCls(seo.description.length, 110, 160)}" id="cd">${seo.description.length}/160</span></label><textarea name="description" data-count="cd" data-lo="110" data-hi="160">${esc(seo.description)}</textarea>
      <label>Keywords (comma separated)</label><input name="keywords" value="${esc(seo.keywords)}"><label>Share image URL (1200×630 recommended, https://)</label><input name="ogImage" value="${esc(seo.ogImage)}">
      <label>Canonical URL (your final domain, e.g. https://upness.ai/)</label><input name="canonical" value="${esc(seo.canonical)}"><label>Robots</label><select name="robots">${['index,follow', 'noindex,nofollow'].map(x => `<option ${seo.robots === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <div class="row" style="margin-top:14px"><button class="btn">Save SEO</button></div>
      <p class="small mute" style="margin-top:14px">Already built in: server-rendered HTML, one H1, canonical, Open Graph + Twitter tags, JSON-LD (Organization, WebSite, SoftwareApplication, FAQ), <a href="/sitemap.xml" target="_blank">sitemap.xml</a>, <a href="/robots.txt" target="_blank">robots.txt</a> (app, admin and API are kept out of search). After launch, submit the sitemap in Google Search Console.</p></form>`}`);
  },

  async general() {
    loading(); const g = (await api('/site')).general;
    view(`${head('Site settings', 'Branding, sign-ups, analytics and maintenance mode.')}
    <form class="panel" id="gf"><div class="grid g2"><div><label>Site name</label><input name="siteName" value="${esc(g.siteName)}"></div><div><label>Support email</label><input name="supportEmail" type="email" value="${esc(g.supportEmail)}"></div>
    <div><label>Accent colour</label><input name="accent" type="color" value="${esc(g.accent)}" style="height:40px;padding:3px"></div><div><label>Tagline</label><input name="tagline" value="${esc(g.tagline)}"></div></div>
    <h2 style="margin-top:18px">Tracking</h2><p class="small mute">Injected on the public homepage only. Leave empty to disable.</p>
    <div class="grid g3"><div><label>Google Analytics 4 ID</label><input name="gaId" value="${esc(g.gaId)}" placeholder="G-XXXXXXXXXX"></div><div><label>Google Tag Manager ID</label><input name="gtmId" value="${esc(g.gtmId)}" placeholder="GTM-XXXXXXX"></div><div><label>Meta Pixel ID</label><input name="metaPixelId" value="${esc(g.metaPixelId)}" placeholder="1234567890"></div></div>
    <h2 style="margin-top:18px">Access</h2>
    <label class="row" style="color:var(--ink);font-size:14px"><input type="checkbox" name="signupEnabled" style="width:auto" ${g.signupEnabled ? 'checked' : ''}> Allow new sign-ups (email and Google)</label>
    <label class="row" style="color:var(--ink);font-size:14px"><input type="checkbox" name="maintenance" style="width:auto" ${g.maintenance ? 'checked' : ''}> Maintenance mode - the app is paused for everyone except admins</label>
    <div class="row" style="margin-top:14px"><button class="btn">Save settings</button></div></form>`);
  }
};

function logTable(rows, withUser) {
  if (!rows.length) return '<p class="empty">No activity.</p>';
  return `<div class="scroll"><table class="tbl"><tr><th>When</th>${withUser ? '<th>User</th>' : ''}<th>Action</th><th>Details</th><th>IP</th></tr>${rows.map(l => `<tr><td class="small" style="white-space:nowrap">${fmtD(l.created_at)}</td>${withUser ? `<td class="small">${l.user_id ? `<a href="#users/${l.user_id}" data-user="${l.user_id}">${esc(l.email || '#' + l.user_id)}</a>` : '<span class="mute">' + esc(l.actor) + '</span>'}${l.business ? `<div class="mute">${esc(l.business)}</div>` : ''}</td>` : ''}<td><span class="pill ${l.actor === 'admin' ? 'blue' : /fail/.test(l.action) ? 'bad' : ''}">${esc(l.action)}</span></td><td class="det">${detail(l.detail)}</td><td class="small mute">${esc(l.ip || '')}</td></tr>`).join('')}</table></div>`;
}

// ---------- editors ----------
function readList(name) {
  return [...document.querySelectorAll(`[data-list="${name}"] .item`)].map(it => Object.fromEntries([...it.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e.value.trim()]))).filter(o => Object.values(o).some(Boolean));
}
const fd = f => Object.fromEntries(new FormData(f));
const rowFields = { stats: ['v', 'l'], features: ['icon', 't', 'd'], steps: ['t', 'd'], faqs: ['q', 'a'] };

// ---------- events ----------
const acts = {
  logout() { localStorage.removeItem('upness_t'); A.token = null; A.me = null; render(); },
  copy(el) { navigator.clipboard?.writeText(el.dataset.text).then(() => toast('Copied')); },
  async ustatus(el) { await busy(el, async () => { await api('/users/' + el.dataset.id, { method: 'PATCH', body: { status: el.dataset.v } }); toast('Updated'); views.user(el.dataset.id); }); },
  async urole(el) { if (!confirm(el.dataset.v === 'admin' ? 'Give this user full admin access?' : 'Remove admin access?')) return; await busy(el, async () => { await api('/users/' + el.dataset.id, { method: 'PATCH', body: { role: el.dataset.v } }); toast('Updated'); views.user(el.dataset.id); }); },
  async upw(el) { if (!confirm('Generate a new password for this user? The old one stops working.')) return; await busy(el, async () => { const r = await api(`/users/${el.dataset.id}/reset-password`, { method: 'POST' }); prompt('New password (shown once). Copy it and send it to the user:', r.password); }); },
  async udel(el) { if (!confirm(`Delete ${el.dataset.email} and ALL their businesses and data? This cannot be undone.`)) return; await busy(el, async () => { await api('/users/' + el.dataset.id, { method: 'DELETE' }); toast('User deleted'); go('users'); }); },
  async aptoggle(el) { await busy(el, async () => { await api('/businesses/' + el.dataset.id, { method: 'PATCH', body: { autopilot: { enabled: el.dataset.v === '1' } } }); views.client(el.dataset.id); }); },
  async aprun(el) { await busy(el, async () => { await api(`/businesses/${el.dataset.id}/autopilot-run`, { method: 'POST' }); toast('Autopilot run finished'); views.client(el.dataset.id); }); },
  async cdel(el) { if (!confirm(`Delete client "${el.dataset.name}" and all its data? This cannot be undone.`)) return; await busy(el, async () => { await api('/businesses/' + el.dataset.id, { method: 'DELETE' }); toast('Client deleted'); go('clients'); }); },
  async csv(el) { await busy(el, async () => { const f = A.lf || {}; const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))); const r = await fetch('/api/admin/logs.csv?' + qs, { headers: { Authorization: 'Bearer ' + A.token } }); if (!r.ok) throw new Error('Export failed'); const u = URL.createObjectURL(await r.blob()); Object.assign(document.createElement('a'), { href: u, download: 'activity-logs.csv' }).click(); URL.revokeObjectURL(u); }); },
  async loadmodels(el) { await busy(el, async () => { A.orModels = await api('/openrouter-models'); toast(A.orModels.length + ' models loaded - start typing in a model box'); const dl = $('#orm'); if (dl) dl.innerHTML = A.orModels.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join(''); }); },
  async mtest(el) { const k = el.dataset.k; await busy(el, async () => { await api('/models', { method: 'PUT', body: collectModels() }); const r = await api('/models/test/' + k, { method: 'POST' }); toast(`${k}: ${r.note} (${(r.ms / 1000).toFixed(1)}s)`); }); },
  async ctest(el) { await busy(el, async () => { const f = $('#cf2'); const body = {}; new FormData(f).forEach((v, k) => { if (v) body[k] = v; }); if (Object.keys(body).length) await api('/credentials', { method: 'PUT', body }); const r = await api('/credentials/test/' + el.dataset.k, { method: 'POST' }); toast(`${el.dataset.k}: ${r.note}`); if (r.url) window.open(r.url, '_blank', 'noopener'); if (Object.keys(body).length) views.creds(); }); },
  async cclear(el) { if (!confirm('Remove this saved key?')) return; await busy(el, async () => { await api('/credentials', { method: 'PUT', body: { [el.dataset.k]: '__clear__' } }); views.creds(); }); },
  rmrow(el) { el.closest('.item').remove(); },
  addrow(el) { const list = el.dataset.list, cont = el.closest('[data-list]'), first = cont.querySelector('.item'); const tpl = document.createElement('div'); tpl.className = 'item';
    if (first) { tpl.innerHTML = first.innerHTML; tpl.querySelectorAll('[data-f]').forEach(e => { e.value = ''; if (e.tagName === 'TEXTAREA') e.textContent = ''; }); }
    else tpl.innerHTML = `<div class="row">${rowFields[list].map(f => `<input data-f="${f}" placeholder="${f}">`).join('')}<button type="button" class="btn danger sm" data-act="rmrow">✕</button></div>`;
    cont.insertBefore(tpl, el); },
  async hreset(el) { if (!confirm('Replace the homepage copy with the defaults?')) return; await busy(el, async () => { const d = (await api('/site')).defaults.home; await api('/site/home', { method: 'PUT', body: d }); toast('Reset'); views.homepage(); }); }
};
function collectModels() {
  const f = fd($('#mf')), o = {};
  for (const k of ['analyze', 'research', 'content', 'leads', 'growth', 'agent', 'fallback']) o[k] = { provider: f[k + '_provider'], model: f[k + '_model'].trim(), ...(k === 'research' ? { grounding: !!f.research_grounding } : {}) };
  o.image = { provider: 'fal', model: f.image_model.trim() }; o.video = { provider: 'fal', model: f.video_model.trim() }; o.voice = { provider: 'elevenlabs', model: f.voice_model.trim() };
  return o;
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]'); if (a) { acts[a.dataset.act]?.(a, e); return; }
  const pg = e.target.closest('[data-pg]'); if (pg) { A.pg[pg.dataset.pg] = Math.max(1, (A.pg[pg.dataset.pg] || 1) + +pg.dataset.d); views[A.tab](); return; }
  const hp = e.target.closest('[data-hp]'); if (hp) { A.hpTab = hp.dataset.hp; views.homepage(); return; }
  const c = e.target.closest('[data-client]'); if (c) { views.client(c.dataset.client); return; }
  const u = e.target.closest('[data-user]'); if (u) { e.preventDefault(); views.user(u.dataset.user); return; }
  const t = e.target.closest('[data-tab]'); if (t) { e.preventDefault(); A.pg = {}; go(t.dataset.tab); }
});
document.addEventListener('input', e => {
  const t = e.target; if (!t.dataset.count) return;
  const n = t.value.length, c = $('#' + t.dataset.count); c.textContent = n + '/' + t.dataset.hi; c.className = 'count ' + (n >= +t.dataset.lo && n <= +t.dataset.hi ? 'good' : 'bad');
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button:not([type=button])');
  await busy(btn, async () => {
    if (f.id === 'loginf') {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fd(f)) }); const d = await r.json();
      if (!r.ok) throw new Error(d.error); A.token = d.token; A.me = d.user; localStorage.setItem('upness_t', d.token); render();
    } else if (f.id === 'uf') { A.uf = fd(f); A.pg.users = 1; views.users(); }
    else if (f.id === 'cf') { A.cf = fd(f); A.pg.clients = 1; views.clients(); }
    else if (f.id === 'lf') { A.lf = fd(f); A.pg.logs = 1; views.logs(); }
    else if (f.id === 'mf') { await api('/models', { method: 'PUT', body: collectModels() }); toast('Models saved'); views.models(); }
    else if (f.id === 'cf2') { const body = {}; new FormData(f).forEach((v, k) => { if (v) body[k] = v; }); if (!Object.keys(body).length) throw new Error('Nothing to save'); await api('/credentials', { method: 'PUT', body }); toast('Credentials saved'); views.creds(); }
    else if (f.id === 'hf') { const o = fd(f); for (const k of Object.keys(rowFields)) o[k] = readList(k); await api('/site/home', { method: 'PUT', body: o }); toast('Homepage saved'); }
    else if (f.id === 'sf') { await api('/site/seo', { method: 'PUT', body: fd(f) }); toast('SEO saved'); }
    else if (f.id === 'gf') { const o = fd(f); o.signupEnabled = !!o.signupEnabled; o.maintenance = !!o.maintenance; await api('/site/general', { method: 'PUT', body: o }); toast('Settings saved'); }
  });
});
window.addEventListener('hashchange', () => { const [t, id] = location.hash.slice(1).split('/'); if (!A.me || t === A.tab && !id) return; if (t === 'users' && id) views.user(id); else if (views[t]) go(t); });
boot();
