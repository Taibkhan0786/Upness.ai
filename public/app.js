const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { cfg: {}, token: localStorage.getItem('upness_t'), user: null, list: [], types: {}, bid: +localStorage.getItem('upness_b') || null, tab: 'overview', mode: /signup/.test(location.hash) ? 'register' : 'login', ob: { type: null } };
const b = () => S.list.find(x => x.id === S.bid);
const TABS = [['overview', '🏠', 'Overview'], ['leads', '🎯', 'Leads'], ['research', '🔎', 'Research'], ['marketing', '🎬', 'Marketing'], ['orders', '🧾', 'Orders'], ['audience', '📈', 'Audience'], ['agent', '🤖', 'AI agent'], ['autopilot', '🚀', 'Autopilot'], ['settings', '⚙️', 'Settings']];

async function api(path, o = {}) {
  const r = await fetch('/api' + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && S.token) logout(); throw new Error(d.error || 'Something went wrong'); }
  return d;
}
const bapi = (p, o) => api(`/b/${S.bid}${p}`, o);
function toast(m, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 3200); }
async function busy(btn, fn) {
  const old = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Working...'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}
const fd = f => Object.fromEntries(new FormData(f));
const ago = d => { const m = (Date.now() - new Date(d)) / 6e4; return m < 60 ? Math.max(1, Math.round(m)) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const waLink = (phone, text) => { const p = String(phone || '').replace(/\D/g, ''); return p ? `https://wa.me/${p.length === 10 ? '91' + p : p}?text=${encodeURIComponent(text || '')}` : null; };
const list = a => (a && a.length) ? `<ul class="clean">${a.map(x => `<li>${esc(typeof x === 'string' ? x : x.title || JSON.stringify(x))}</li>`).join('')}</ul>` : '<span class="mute">-</span>';

function logout() { localStorage.removeItem('upness_t'); S.token = null; S.user = null; render(); }

async function boot() {
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('token')) { S.token = hp.get('token'); localStorage.setItem('upness_t', S.token); }
  S.cfg = await fetch('/api/auth/config').then(r => r.json()).catch(() => ({}));
  S.types = await api('/types').catch(() => ({}));
  if (S.token) {
    try { S.user = await api('/me'); S.list = await api('/businesses'); if (!S.list.find(x => x.id === S.bid)) S.bid = S.list[0]?.id || null; } catch { }
  }
  if (location.hash) history.replaceState(null, '', location.pathname);
  render();
  if (hp.get('error')) toast(hp.get('error'), true);
}

function render() {
  const root = $('#root');
  if (!S.user) return root.innerHTML = authView();
  if (!S.list.length || S.mode === 'new') return root.innerHTML = onboardView();
  localStorage.setItem('upness_b', S.bid);
  root.innerHTML = `<div class="app"><aside class="rail"><div class="logo">upness<b>.ai</b></div>
    <select id="bsel">${S.list.map(x => `<option value="${x.id}" ${x.id === S.bid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <nav class="nav">${TABS.map(([k, i, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</nav>
    <div class="foot">${S.user.role === 'admin' ? '<a href="/admin" style="color:#9fb0c8;padding:6px 12px;text-decoration:none">🛡️ Admin panel</a>' : ''}<button data-act="newbiz">+ Add another business</button><button data-act="logout">Log out (${esc(S.user.email)})</button></div></aside>
    <main><div class="mobtop"><select id="bsel2" style="flex:1">${S.list.map(x => `<option value="${x.id}" ${x.id === S.bid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn ghost sm" data-act="newbiz">+ New</button>${S.user.role === 'admin' ? '<a class="btn ghost sm" href="/admin" style="text-decoration:none">Admin</a>' : ''}<button class="btn ghost sm" data-act="logout">Log out</button></div><div id="view"><p class="empty">Loading...</p></div></main></div>`;
  views[S.tab]();
}

// ---------- auth ----------
function authView() {
  const reg = S.mode === 'register';
  return `<div class="center"><form class="auth" id="authf"><a href="/" class="logo" style="margin-bottom:6px;display:block;text-decoration:none;color:inherit">upness<b>.ai</b></a>
  <p class="mute" style="margin:0 0 12px">Leads, content, orders and follow-ups for your business, on autopilot.</p>
  ${reg ? '<label>Your name</label><input name="name" autocomplete="name">' : ''}
  <label>Email</label><input name="email" type="email" required autocomplete="email">
  <label>Password</label><input name="password" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}">
  <button class="btn" style="width:100%;margin-top:16px">${reg ? 'Create account' : 'Log in'}</button>
  ${S.cfg.google ? `<div class="or"><span>or</span></div><a class="gbtn" href="/api/auth/google"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>Continue with Google</a>` : ''}
  ${!reg && S.cfg.signupEnabled === false ? '' : ''}${(reg || S.cfg.signupEnabled !== false) ? `<p class="small mute" style="text-align:center">${reg ? 'Already have an account?' : 'New here?'} <a href="#" data-act="toggleauth">${reg ? 'Log in' : 'Create account'}</a></p>` : '<p class="small mute" style="text-align:center">Sign-ups are closed right now.</p>'}</form></div>`;
}

// ---------- onboarding ----------
function onboardView() {
  const t = S.ob.type;
  return `<div class="center"><div style="width:min(100%,760px)">
  <div class="logo" style="margin-bottom:8px">upness<b>.ai</b></div>
  <div class="head"><div><h1>Set up your business</h1><p>Choose what you run. Upness reads your details and website, then builds your setup for payments, orders, followers and marketing.</p></div>${S.list.length ? '<button class="btn ghost sm" data-act="cancelnew">Cancel</button>' : ''}</div>
  <div class="panel"><h3>1. Business type</h3><div class="tiles" style="margin-top:10px">${Object.entries(S.types).map(([k, v]) => `<div class="tile ${t === k ? 'on' : ''}" data-type="${k}" tabindex="0" role="button"><span>${v.icon}</span>${esc(v.label)}</div>`).join('')}</div></div>
  <form class="panel" id="obf"><h3>2. Business details</h3>
  <div class="grid g2"><div><label>Business name *</label><input name="name" required></div><div><label>City</label><input name="city" placeholder="Delhi"></div>
  <div><label>Website or Instagram link</label><input name="website" placeholder="yourbusiness.com"></div><div><label>WhatsApp / phone</label><input name="phone"></div></div>
  <label>Content language</label><select name="language"><option>Hinglish</option><option>Hindi</option><option>English</option></select>
  <label>What do you offer? Prices, speciality, who your customers are</label><textarea name="description" rows="4"></textarea>
  <button class="btn" style="margin-top:14px" ${t ? '' : 'disabled'} id="obgo">${t ? 'Analyze and set up with AI' : 'Pick a business type first'}</button></form></div></div>`;
}

// ---------- views ----------
const views = {
  async overview() {
    const o = await bapi('/overview'), B = b(), p = B.ai_profile || {};
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(B.name)}</h1><p>${esc(S.types[B.type]?.label || B.type)}${B.city ? ' · ' + esc(B.city) : ''}</p></div></div>
    <div class="pulse"><h2>Autopilot is ${B.autopilot?.enabled ? 'on' : 'off'}</h2><p>${B.autopilot?.enabled ? `Runs every day around ${B.autopilot.hour}:00 IST.` : 'Turn it on and Upness researches, writes video scripts, scores leads and creates payment links every day.'}${o.lastRun ? ` Last run ${ago(o.lastRun.started_at)}.` : ''}</p><button class="btn" data-tab="autopilot">Open autopilot</button></div>
    <div class="grid g4" style="margin-bottom:16px"><div class="stat"><b>${o.leads.fresh}</b><span>new leads (${o.leads.total} total)</span></div><div class="stat"><b>${o.orders.pending}</b><span>pending ${esc((S.types[B.type]?.orders || 'orders').toLowerCase())}</span></div><div class="stat"><b>${inr(o.orders.revenue)}</b><span>paid revenue</span></div><div class="stat"><b>${o.content.ready}</b><span>videos ready (${o.content.total} total)</span></div>
    ${o.followers.map(f => `<div class="stat"><b>${Number(f.followers).toLocaleString('en-IN')}</b><span>${esc(f.platform)} followers</span></div>`).join('')}</div>
    <div class="panel"><h2>What Upness understood about your business</h2><p>${esc(p.summary)}</p>
    <div class="grid g2"><div><h3>Customers</h3>${list(p.audience)}</div><div><h3>Why people choose you</h3>${list(p.usp)}</div><div><h3>Content themes</h3>${list(p.content_pillars)}</div><div><h3>Best channels</h3>${list(p.channels)}</div></div></div>
    <div class="panel"><h2>Your automated setup</h2><div class="grid g2"><div><h3>Payments</h3><p>${esc(p.setup?.payments)}</p></div><div><h3>Orders</h3><p>${esc(p.setup?.orders)}</p></div><div><h3>Followers</h3><p>${esc(p.setup?.followers)}</p></div><div><h3>Reviews</h3><p>${esc(p.setup?.reviews)}</p></div></div>
    <p class="small mute">Track: ${esc((p.kpis || []).join(' · '))}</p>${p.fallback ? '<p class="small"><span class="pill warn">Basic setup</span> AI is not enabled on this platform yet. Once it is, press "Re-analyze" in Settings for the full analysis.</p>' : ''}</div>`;
  },

  async leads() {
    const rows = await bapi('/leads'), B = b();
    $('#view').innerHTML = `<div class="head"><div><h1>Leads</h1><p>Capture, score and follow up. AI writes the WhatsApp reply.</p></div></div>
    <form class="panel" id="leadf"><div class="row"><input class="grow" name="name" placeholder="Name"><input class="grow" name="phone" placeholder="Phone"><input class="grow" name="email" placeholder="Email"><input class="grow" name="source" placeholder="Source (Instagram, walk-in...)"></div><div class="row" style="margin-top:10px"><input class="grow" name="notes" placeholder="Notes: what do they need?"><button class="btn">Add lead</button></div></form>
    <div class="panel">${rows.length ? rows.map(l => { const wa = waLink(l.phone, l.followup || ''); return `<div class="item"><div class="row"><div class="grow"><b>${esc(l.name || l.phone || l.email)}</b> <span class="mute small">${esc([l.phone, l.email, l.source].filter(Boolean).join(' · '))} · ${ago(l.created_at)}</span></div>
      ${l.score != null ? `<span class="score" title="${esc(l.score_reason)}">${l.score}</span>` : ''}
      <select data-lead="${l.id}" style="width:auto">${['new', 'contacted', 'qualified', 'won', 'lost'].map(s => `<option ${l.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      ${l.notes ? `<div class="small mute">${esc(l.notes)}</div>` : ''}${l.followup ? `<div class="scene" style="grid-template-columns:1fr"><div><b>Suggested reply</b>${esc(l.followup)}</div></div>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="leadai" data-id="${l.id}">${l.followup ? 'Re-score' : 'AI score + reply'}</button>${l.followup ? `<button class="btn sm ghost" data-act="copy" data-text="${esc(l.followup)}">Copy</button>` : ''}${wa ? `<a class="btn sm ghost" style="text-decoration:none" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ''}<button class="btn sm danger" data-act="del" data-path="/leads/${l.id}">Delete</button></div></div>`; }).join('') : '<p class="empty">No leads yet. Add one above or share your lead form link from Settings.</p>'}</div>`;
  },

  async research() {
    const rows = await bapi('/research');
    $('#view').innerHTML = `<div class="head"><div><h1>Research</h1><p>Trends, content ideas, keywords and competitor gaps for your business${b().integrations?.serper ? ' (with live Google results)' : ''}.</p></div></div>
    <form class="panel row" id="resf"><input class="grow" name="topic" placeholder="Topic (optional) e.g. winter offers, bridal season"><button class="btn">Run research</button></form>
    ${rows.length ? rows.map(r => { const d = r.body || {}; return `<div class="panel"><div class="row"><h3 class="grow">${esc(r.title)} <span class="pill">${r.kind === 'growth_plan' ? 'growth plan' : 'research'}</span></h3><span class="mute small">${ago(r.created_at)}</span><button class="btn sm danger" data-act="del" data-path="/research/${r.id}">Delete</button></div>
    ${r.kind === 'growth_plan' ? planHtml(d) : `<div class="grid g2"><div><h3>Trends</h3>${list((d.trends || []).map(t => t.title + (t.why ? ': ' + t.why : '')))}</div>
    <div><h3>Video ideas</h3>${(d.ideas || []).map(i => `<div class="small" style="margin:6px 0"><b>${esc(i.title)}</b> <span class="pill">${esc(i.format)}</span><br><span class="mute">${esc(i.angle)}</span><br><a href="#" data-act="idea" data-idea="${esc(i.title)}">Make video script</a></div>`).join('')}</div>
    <div><h3>Keywords</h3>${list(d.keywords)}</div><div><h3>Competitor gaps</h3>${list(d.competitor_angles)}</div><div><h3>Offer ideas</h3>${list(d.offers)}</div><div><h3>Best times</h3>${list(d.best_times)}</div></div>
    ${(d.sources || []).length ? `<h3 style="margin-top:10px">Google results used</h3>${d.sources.map(s => `<div class="small"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.title)}</a></div>`).join('')}` : ''}`}</div>`; }).join('') : '<div class="panel empty">No research yet. Press "Run research".</div>'}`;
  },

  async marketing() {
    const rows = await bapi('/content'), B = b(), I = B.integrations || {};
    S.pending = rows.flatMap(c => (c.assets || []).filter(a => a.type === 'video' && a.status === 'pending').map(a => ({ cid: c.id, rid: a.request_id })));
    $('#view').innerHTML = `<div class="head"><div><h1>Marketing</h1><p>Short-video scripts, social posts and SEO articles written for your business. Add AI voiceover, cover images and video clips.</p></div></div>
    <form class="panel row" id="genf"><select name="kind" style="width:auto"><option value="short_video">Short videos</option><option value="post">Social posts</option><option value="blog">SEO article</option></select><input class="grow" name="idea" placeholder="Idea (optional) - leave empty and AI picks from research"><select name="count" style="width:auto"><option>1</option><option selected>3</option><option>5</option></select><button class="btn">Generate</button></form>
    ${rows.length ? rows.map(c => contentCard(c, I)).join('') : '<div class="panel empty">Nothing yet. Generate your first three.</div>'}`;
    pollVideos();
  },

  async orders() {
    const rows = await bapi('/orders'), B = b(), lab = S.types[B.type]?.orders || 'Orders';
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(lab)}</h1><p>Track every order or booking. Create a payment link and send it on WhatsApp.</p></div></div>
    <form class="panel" id="ordf"><div class="row"><input class="grow" name="customer_name" placeholder="Customer name"><input class="grow" name="customer_phone" placeholder="Phone"><input class="grow" name="amount" type="number" min="0" step="1" placeholder="Amount (₹)"></div><div class="row" style="margin-top:10px"><input class="grow" name="items" placeholder="What did they book / order?"><button class="btn">Add</button></div></form>
    <div class="panel">${rows.length ? rows.map(o => { const msg = `Hi ${o.customer_name || ''}, your ${o.items || 'order'} at ${B.name} - ${inr(o.amount)}.${o.payment_link ? ' Pay here: ' + o.payment_link : ''}`, wa = waLink(o.customer_phone, msg);
      return `<div class="item"><div class="row"><div class="grow"><b>${esc(o.customer_name || 'Customer')}</b> <span class="mute small">${esc(o.items || '')} · ${ago(o.created_at)}</span></div><b>${inr(o.amount)}</b><span class="pill ${o.payment_status === 'paid' ? 'ok' : 'warn'}">${o.payment_status}</span>
      <select data-order="${o.id}" style="width:auto">${['pending', 'confirmed', 'completed', 'cancelled'].map(x => `<option ${o.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="row" style="margin-top:8px">${o.payment_status !== 'paid' ? `<button class="btn sm ghost" data-act="paylink" data-id="${o.id}">${o.payment_link ? 'New payment link' : 'Create payment link'}</button><button class="btn sm ghost" data-act="paid" data-id="${o.id}">Mark paid</button>` : ''}
      ${o.payment_link ? `<button class="btn sm ghost" data-act="copy" data-text="${esc(o.payment_link)}">Copy link</button>` : ''}${wa ? `<a class="btn sm ghost" style="text-decoration:none" target="_blank" rel="noopener" href="${wa}">Send on WhatsApp</a>` : ''}<button class="btn sm danger" data-act="del" data-path="/orders/${o.id}">Delete</button></div></div>`; }).join('') : `<p class="empty">No ${esc(lab.toLowerCase())} yet.</p>`}</div>`;
  },

  async audience() {
    const { snaps, plan } = await bapi('/audience');
    const latest = {}; snaps.forEach(s => { if (!latest[s.platform]) latest[s.platform] = s; });
    $('#view').innerHTML = `<div class="head"><div><h1>Audience</h1><p>Log your follower counts and get a 7-day growth plan.</p></div></div>
    <form class="panel row" id="audf"><select name="platform" class="grow">${['Instagram', 'YouTube', 'Facebook', 'WhatsApp channel', 'Google reviews'].map(x => `<option>${x}</option>`).join('')}</select><input class="grow" name="followers" type="number" min="0" placeholder="Count today" required><button class="btn">Save</button></form>
    <div class="grid g4" style="margin-bottom:16px">${Object.values(latest).map(s => `<div class="stat"><b>${Number(s.followers).toLocaleString('en-IN')}</b><span>${esc(s.platform)} · ${ago(s.created_at)}</span></div>`).join('') || '<p class="empty">No counts yet.</p>'}</div>
    <div class="panel"><div class="row"><h2 class="grow">7-day growth plan</h2><button class="btn" data-act="plan">${plan ? 'Make a new plan' : 'Create plan'}</button></div>${plan ? planHtml(plan.body) : '<p class="mute">No plan yet.</p>'}</div>`;
  },

  async agent() {
    const msgs = await bapi('/agent'), I = b().integrations || {};
    $('#view').innerHTML = `<div class="head"><div><h1>AI agent</h1><p>Tell it what to do in plain words. It can add leads, score them, create orders and payment links, run research, write content and log follower counts.</p></div><button class="btn ghost sm" data-act="agentclear">Clear chat</button></div>
    ${I.ai ? '' : '<div class="panel"><span class="pill warn">AI is not enabled on this platform yet</span> The admin needs to add the model keys.</div>'}
    <div class="panel chat" id="chat">${msgs.length ? msgs.map(chatMsg).join('') : `<p class="empty">Try: <a href="#" data-act="agentex" data-t="Show me my new leads and score them">“Show me my new leads and score them”</a> · <a href="#" data-act="agentex" data-t="Research what is trending for my business this week and write 2 Reels scripts">“Research this week and write 2 Reels”</a> · <a href="#" data-act="agentex" data-t="Give me a summary of my business numbers">“Summary of my numbers”</a></p>`}</div>
    <form class="panel row" id="agentf"><input class="grow" name="message" placeholder="Ask the agent to do something..." required autocomplete="off" maxlength="2000"><button class="btn">Send</button></form>`;
    const c = $('#chat'); c.scrollTop = c.scrollHeight;
  },

  async autopilot() {
    const { settings, runs } = await bapi('/autopilot'), B = b(), i = B.integrations || {};
    $('#view').innerHTML = `<div class="head"><div><h1>Autopilot</h1><p>One switch. Every connected tool works together for this business.</p></div></div>
    <div class="pulse"><h2>${settings.enabled ? 'Running daily' : 'Paused'}</h2><p>Each run: research the market → write 3 short-video scripts → score new leads and draft replies → create payment links for unpaid orders → (Mondays) plan follower growth.</p>
    <div class="row"><label class="toggle" style="color:#fff;margin:0"><input type="checkbox" id="apon" ${settings.enabled ? 'checked' : ''}> Enabled</label><span>at</span><select id="aphr" style="width:auto;color:#000">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === settings.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select><span>IST</span><button class="btn" data-act="apsave">Save</button><button class="btn" data-act="aprun">Run now</button></div></div>
    <div class="panel"><h3>Connected tools</h3><div class="row" style="margin-top:8px"><span class="pill ${i.ai ? 'ok' : 'warn'}">AI ${i.ai ? 'on' : 'not enabled'}</span><span class="pill ${i.research ? 'ok' : ''}">Live research ${i.research ? 'on' : 'off'}</span><span class="pill ${i.voice ? 'ok' : ''}">Voiceover ${i.voice ? 'on' : 'off'}</span><span class="pill ${i.images ? 'ok' : ''}">Images &amp; video ${i.images ? 'on' : 'off'}</span><span class="pill ${i.payments ? 'ok' : ''}">Payment links ${i.payments ? 'on' : 'off'}</span></div><p class="small mute">These tools are managed by the platform. Anything switched off is skipped; the rest still run.</p></div>
    <div class="panel"><h2>Run history</h2>${runs.length ? runs.map(r => `<div class="item"><div class="row"><b>${ago(r.started_at)}</b><span class="pill ${r.status === 'done' ? 'ok' : r.status === 'running' ? '' : 'warn'}">${r.status}</span></div><div class="steps">${(r.steps || []).map(s => `<div class="step"><span class="dot ${s.ok ? '' : 'bad'}"></span><div><b>${esc(s.name)}</b><br><span class="mute">${esc(s.note)}</span></div></div>`).join('')}</div></div>`).join('') : '<p class="empty">No runs yet. Press "Run now" to see it work.</p>'}</div>`;
  },

  async settings() {
    const B = b(), i = B.integrations || {}, link = `${location.origin}/capture/${B.slug}`;
    $('#view').innerHTML = `<div class="head"><div><h1>Settings</h1></div></div>
    <form class="panel" id="setf"><h2>Business</h2><div class="grid g2"><div><label>Name</label><input name="name" value="${esc(B.name)}"></div><div><label>City</label><input name="city" value="${esc(B.city)}"></div><div><label>Website</label><input name="website" value="${esc(B.website)}"></div><div><label>Phone</label><input name="phone" value="${esc(B.phone)}"></div></div>
    <label>Content language</label><select name="language">${['Hinglish', 'Hindi', 'English'].map(x => `<option ${B.language === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <label>Description</label><textarea name="description" rows="3">${esc(B.description)}</textarea>
    <div class="row" style="margin-top:12px"><button class="btn">Save</button><button type="button" class="btn ghost" data-act="reanalyze">Re-analyze with AI</button></div></form>
    <form class="panel" id="intf"><h2>Voiceover</h2><p class="small mute">AI tools (models, voice, images, payments) are managed by the platform, so you never have to paste any API keys. Optionally choose your own ElevenLabs voice.</p>
    <label>ElevenLabs voice id (optional)</label><input name="elevenlabs_voice" value="${esc(i.elevenlabs_voice)}" autocomplete="off"><button class="btn" style="margin-top:12px">Save</button></form>
    <div class="panel"><h2>Lead capture form</h2><p class="small mute">Put this link in your Instagram bio, WhatsApp status or website. Every submission lands in Leads.</p><div class="row"><input class="grow" readonly value="${esc(link)}"><button class="btn ghost" data-act="copy" data-text="${esc(link)}">Copy</button></div></div>
    <div class="panel"><h2>Danger zone</h2><button class="btn danger" data-act="delbiz">Delete this business and all its data</button></div>`;
  }
};

function assetsHtml(c) {
  const a = c.assets || [];
  if (!a.length) return '';
  return `<div class="assets">${a.map(x => x.type === 'image' ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="${esc(x.prompt)}" loading="lazy"></a>`
    : x.status === 'done' ? `<video src="${esc(x.url)}" controls playsinline preload="metadata"></video>` : `<div class="pend" id="v${esc(x.request_id)}">🎞️ Generating video...</div>`).join('')}</div>`;
}
function contentCard(c, I) {
  const s = c.script || {}, k = c.kind || 'short_video';
  const body = k === 'blog' ? `<p><b>${esc(s.meta_description)}</b></p><p class="small mute">Keywords: ${esc((s.keywords || []).join(', '))}</p><div class="article">${esc(s.body_markdown)}</div>`
    : k === 'post' ? `<p style="white-space:pre-wrap">${esc(s.post_caption)}</p><p class="small mute">${esc((s.hashtags || []).join(' '))}</p><p><b>CTA:</b> ${esc(s.cta)}</p>`
    : `<p><b>Hook:</b> ${esc(s.hook)}</p>${(s.scenes || []).map((x, i) => `<div class="scene"><div><b>Scene ${i + 1} - film</b>${esc(x.visual)}</div><div><b>Voiceover</b>${esc(x.voiceover)}<br><span class="mute small">On screen: ${esc(x.caption)}</span></div></div>`).join('')}<p><b>CTA:</b> ${esc(s.cta)}</p><p class="small mute">${esc((s.hashtags || []).join(' '))}</p><p class="small">${esc(s.post_caption)}</p>`;
  const copy = k === 'blog' ? [s.title, s.body_markdown].join('\n\n') : [s.post_caption, (s.hashtags || []).join(' ')].filter(Boolean).join('\n\n');
  return `<div class="panel"><div class="row"><h3 class="grow">${esc(c.title)}</h3><span class="pill">${k === 'short_video' ? 'video' : k}</span><span class="pill">${esc(c.platform || '')}</span><select data-content="${c.id}" style="width:auto">${['draft', 'ready', 'scheduled', 'posted'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
  ${body}${assetsHtml(c)}
  <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="copy" data-text="${esc(copy)}">Copy</button>
  ${k === 'short_video' ? `<button class="btn sm ghost" data-act="voice" data-id="${c.id}" ${I.voice ? '' : 'disabled title="Voiceover is not enabled on this platform yet"'}>Make voiceover</button>` : ''}
  <button class="btn sm ghost" data-act="img" data-id="${c.id}" ${I.images ? '' : 'disabled title="Image generation is not enabled on this platform yet"'}>${k === 'blog' ? 'Cover image' : 'Make image'}</button>
  ${k === 'short_video' ? `<button class="btn sm ghost" data-act="vid" data-id="${c.id}" ${I.images ? '' : 'disabled'}>Make video clip</button>` : ''}
  <button class="btn sm danger" data-act="del" data-path="/content/${c.id}">Delete</button></div><div class="aud" id="aud${c.id}"></div></div>`;
}
let pollT = null;
function pollVideos() {
  clearTimeout(pollT);
  if (S.tab !== 'marketing' || !S.pending?.length) return;
  pollT = setTimeout(async () => {
    let changed = false;
    for (const p of S.pending) { try { const c = await bapi(`/content/${p.cid}/video/${p.rid}`); if ((c.assets || []).some(a => a.request_id === p.rid && a.status === 'done')) changed = true; } catch (e) { toast(e.message, true); S.pending = S.pending.filter(x => x !== p); } }
    if (changed && S.tab === 'marketing') views.marketing(); else pollVideos();
  }, 6000);
}

function chatMsg(m) {
  const tools = (m.meta?.tools || []).map(t => `<span class="pill ${t.ok ? 'ok' : 'warn'}">${esc(t.tool.replace(/_/g, ' '))}</span>`).join(' ');
  return `<div class="msg ${m.role}"><div class="bub">${esc(m.content)}${tools ? `<div class="tools">${tools}</div>` : ''}</div></div>`;
}
function planHtml(d) {
  return `<p><b>Goal:</b> ${esc(d.goal)}</p><div class="grid g2">${(d.days || []).map(x => `<div><h3>${esc(x.day)}</h3>${list(x.tasks)}</div>`).join('')}</div><h3>Engagement rules</h3>${list(d.engagement_rules)}<p class="small"><b>Reviews:</b> ${esc(d.review_plan)}</p>`;
}

// ---------- events ----------
const acts = {
  logout, toggleauth() { S.mode = S.mode === 'login' ? 'register' : 'login'; render(); },
  newbiz() { S.mode = 'new'; S.ob = { type: null }; render(); }, cancelnew() { S.mode = 'login'; render(); },
  copy(el) { navigator.clipboard?.writeText(el.dataset.text).then(() => toast('Copied')); },
  async del(el) { if (!confirm('Delete this?')) return; await busy(el, async () => { await bapi(el.dataset.path, { method: 'DELETE' }); views[S.tab](); }); },
  async leadai(el) { await busy(el, async () => { await bapi(`/leads/${el.dataset.id}/ai`, { method: 'POST' }); views.leads(); }); },
  idea(el, e) { e.preventDefault(); S.tab = 'marketing'; render(); setTimeout(() => { const f = $('#genf'); if (f) { f.idea.value = el.dataset.idea; toast('Idea added. Press Generate videos.'); } }, 400); },
  async voice(el) { await busy(el, async () => { const r = await fetch(`/api/b/${S.bid}/content/${el.dataset.id}/voice`, { headers: { Authorization: 'Bearer ' + S.token } }); if (!r.ok) throw new Error((await r.json()).error); const u = URL.createObjectURL(await r.blob()); $('#aud' + el.dataset.id).innerHTML = `<audio controls autoplay src="${u}" style="width:100%;margin-top:8px"></audio><a class="small" download="voiceover.mp3" href="${u}">Download mp3</a>`; }); },
  async img(el) { await busy(el, async () => { await bapi(`/content/${el.dataset.id}/image`, { method: 'POST', body: {} }); toast('Image ready'); views.marketing(); }); },
  async vid(el) { await busy(el, async () => { await bapi(`/content/${el.dataset.id}/video`, { method: 'POST', body: {} }); toast('Video started - it appears here in about a minute'); views.marketing(); }); },
  agentex(el, e) { e.preventDefault(); $('#agentf').message.value = el.dataset.t; $('#agentf').requestSubmit(); },
  async agentclear(el) { if (!confirm('Clear this conversation?')) return; await busy(el, async () => { await bapi('/agent', { method: 'DELETE' }); views.agent(); }); },
  async paylink(el) { await busy(el, async () => { await bapi(`/orders/${el.dataset.id}/paylink`, { method: 'POST' }); toast('Payment link ready'); views.orders(); }); },
  async paid(el) { await busy(el, async () => { await bapi(`/orders/${el.dataset.id}`, { method: 'PATCH', body: { payment_status: 'paid' } }); views.orders(); }); },
  async plan(el) { await busy(el, async () => { await bapi('/audience/plan', { method: 'POST' }); views.audience(); }); },
  async apsave(el) { await busy(el, async () => { const B = await bapi('', { method: 'PUT', body: { autopilot: { enabled: $('#apon').checked, hour: $('#aphr').value } } }); upd(B); toast('Autopilot saved'); views.autopilot(); }); },
  async aprun(el) { await busy(el, async () => { await bapi('/autopilot/run', { method: 'POST' }); toast('Autopilot run finished'); views.autopilot(); }); },
  async reanalyze(el) { await busy(el, async () => { upd(await bapi('/reanalyze', { method: 'POST' })); toast('Business re-analyzed'); }); },
  async delbiz(el) { if (!confirm('Delete this business and ALL its data? This cannot be undone.')) return; await busy(el, async () => { await bapi('', { method: 'DELETE' }); S.list = S.list.filter(x => x.id !== S.bid); S.bid = S.list[0]?.id || null; render(); }); }
};
const upd = B => { const i = S.list.findIndex(x => x.id === B.id); if (i >= 0) S.list[i] = B; else S.list.push(B); };

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]'); if (a) { acts[a.dataset.act]?.(a, e); if (a.tagName === 'A') e.preventDefault(); return; }
  const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; clearTimeout(pollT); render(); return; }
  const ty = e.target.closest('[data-type]'); if (ty) { const f = $('#obf'), keep = f ? fd(f) : {}; S.ob.type = ty.dataset.type; render(); const nf = $('#obf'); Object.entries(keep).forEach(([k, v]) => { if (nf[k]) nf[k].value = v; }); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset?.type) e.target.click(); });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'bsel' || t.id === 'bsel2') { S.bid = +t.value; render(); }
  else if (t.dataset.lead) busy(null, () => bapi(`/leads/${t.dataset.lead}`, { method: 'PATCH', body: { status: t.value } }));
  else if (t.dataset.content) busy(null, () => bapi(`/content/${t.dataset.content}`, { method: 'PATCH', body: { status: t.value } }));
  else if (t.dataset.order) busy(null, () => bapi(`/orders/${t.dataset.order}`, { method: 'PATCH', body: { status: t.value } }));
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button:not([type=button])'), id = f.id;
  await busy(btn, async () => {
    if (id === 'authf') { const r = await api('/auth/' + (S.mode === 'register' ? 'register' : 'login'), { method: 'POST', body: fd(f) }); S.token = r.token; localStorage.setItem('upness_t', r.token); S.user = r.user; S.list = await api('/businesses'); S.bid = S.list[0]?.id || null; S.mode = 'login'; render(); }
    else if (id === 'obf') { if (!S.ob.type) throw new Error('Pick a business type'); btn.textContent = 'AI is analyzing your business...'; const B = await api('/businesses', { method: 'POST', body: { ...fd(f), type: S.ob.type } }); S.list.push(B); S.bid = B.id; S.tab = 'overview'; S.mode = 'login'; render(); }
    else if (id === 'leadf') { await bapi('/leads', { method: 'POST', body: fd(f) }); views.leads(); }
    else if (id === 'resf') { await bapi('/research', { method: 'POST', body: fd(f) }); views.research(); }
    else if (id === 'genf') { const d = fd(f); btn.textContent = 'Writing...'; await bapi('/content/generate', { method: 'POST', body: { idea: d.idea, count: +d.count, kind: d.kind } }); views.marketing(); }
    else if (id === 'ordf') { await bapi('/orders', { method: 'POST', body: fd(f) }); views.orders(); }
    else if (id === 'audf') { await bapi('/audience', { method: 'POST', body: fd(f) }); views.audience(); }
    else if (id === 'setf') { upd(await bapi('', { method: 'PUT', body: fd(f) })); toast('Saved'); render(); }
    else if (id === 'agentf') {
      const input = f.message, text = input.value.trim(); if (!text) return; input.value = '';
      const c = $('#chat'); c.querySelector('.empty')?.remove();
      c.insertAdjacentHTML('beforeend', chatMsg({ role: 'user', content: text }) + '<div class="msg assistant" id="typing"><div class="bub mute">Working on it...</div></div>'); c.scrollTop = c.scrollHeight;
      try { const r = await bapi('/agent', { method: 'POST', body: { message: text } }); $('#typing').outerHTML = chatMsg({ role: 'assistant', content: r.reply, meta: { tools: r.tools } }); }
      catch (e) { $('#typing')?.remove(); toast(e.message, true); }
      c.scrollTop = c.scrollHeight;
    }
    else if (id === 'intf') { upd(await bapi('', { method: 'PUT', body: { integrations: fd(f) } })); toast('Saved'); views.settings(); }
  });
});
boot();
