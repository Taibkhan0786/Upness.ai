const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { cfg: {}, sys: {}, token: localStorage.getItem('upness_t'), user: null, list: [], types: {}, bid: +localStorage.getItem('upness_b') || null, tab: 'overview', mode: 'login', ob: { type: null } };
const b = () => S.list.find(x => x.id === S.bid);
const T = () => THEMES[(S.mode === 'new' || !b()) ? S.ob.type : b().type] || THEMES.other;
const tabs = () => { const t = T(); return [['overview', '🏠', 'Overview'], ['leads', t.icons.leads, t.vocab.leads], ['research', '🔎', 'Research'], ['marketing', t.icons.marketing, t.vocab.marketing], ['orders', t.icons.orders, t.vocab.orders], ['automation', '💬', 'WhatsApp'], ['audience', '📈', 'Audience'], ['autopilot', '🚀', 'Autopilot'], ['settings', '⚙️', 'Settings']]; };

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
  const qs = new URLSearchParams(location.search);
  if (location.hash.startsWith('#token=')) { S.token = location.hash.slice(7); localStorage.setItem('upness_t', S.token); }
  const err = qs.get('error'); if (qs.get('signup')) S.mode = 'register';
  if (location.hash || location.search) history.replaceState(null, '', '/app');
  S.cfg = await api('/public/config').catch(() => ({}));
  S.types = await api('/types').catch(() => ({}));
  if (S.token) {
    try { S.user = await api('/me'); S.list = await api('/businesses'); S.sys = await api('/system-status').catch(() => ({})); if (!S.list.find(x => x.id === S.bid)) S.bid = S.list[0]?.id || null; } catch { }
  }
  render(); if (err) toast(err, true);
}

function render() {
  const root = $('#root');
  const bn = S.cfg.announcement ? `<div class="banner">${esc(S.cfg.announcement)}</div>` : '';
  if (!S.user) { applyTheme('other'); return root.innerHTML = bn + authView(); }
  if (!S.list.length || S.mode === 'new') { applyTheme(S.ob.type || 'other'); return root.innerHTML = bn + onboardView(); }
  applyTheme(b().type);
  localStorage.setItem('upness_b', S.bid);
  root.innerHTML = bn + `<div class="app"><aside class="rail"><div class="logo">upness<b>.ai</b></div>
    <select id="bsel">${S.list.map(x => `<option value="${x.id}" ${x.id === S.bid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <nav class="nav">${tabs().map(([k, i, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</nav>
    <div class="foot">${S.user.role === 'admin' ? '<a href="/admin" style="color:var(--railtext);padding:6px 12px;text-decoration:none">Admin panel</a>' : ''}<button data-act="newbiz">+ Add another business</button><button data-act="logout">Log out (${esc(S.user.email)})</button></div></aside>
    <main><div class="mobtop"><select id="bsel2" style="flex:1">${S.list.map(x => `<option value="${x.id}" ${x.id === S.bid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn ghost sm" data-act="newbiz">+ New</button>${S.user.role === 'admin' ? '<a class="btn ghost sm" href="/admin" style="text-decoration:none">Admin</a>' : ''}<button class="btn ghost sm" data-act="logout">Log out</button></div><div id="view"><p class="empty">Loading...</p></div></main></div>`;
  views[S.tab]();
}

// ---------- auth ----------
function authView() {
  const reg = S.mode === 'register';
  return `<div class="center"><form class="auth" id="authf"><div class="logo" style="margin-bottom:6px">upness<b>.ai</b></div>
  <p class="mute" style="margin:0 0 12px">Leads, content, orders and follow-ups for your business, on autopilot.</p>
  ${S.cfg.google ? '<a class="gbtn" href="/api/auth/google"><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>Continue with Google</a><div class="or">or use email</div>' : ''}
  ${reg ? '<label>Your name</label><input name="name" autocomplete="name">' : ''}
  <label>Email</label><input name="email" type="email" required autocomplete="email">
  <label>Password</label><input name="password" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}">
  <button class="btn" style="width:100%;margin-top:16px">${reg ? 'Create account' : 'Log in'}</button>
  ${(reg || S.cfg.signup_enabled !== false) ? `<p class="small mute" style="text-align:center">${reg ? 'Already have an account?' : 'New here?'} <a href="#" data-act="toggleauth">${reg ? 'Log in' : 'Create account'}</a></p>` : ''}<p class="small" style="text-align:center"><a href="/">Back to homepage</a></p></form></div>`;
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
    $('#view').innerHTML = `<div class="head"><div class="hero-os"><span class="em">${T().emoji}</span><div><h1>${esc(B.name)}</h1><p>${esc(T().greet)} · ${esc(S.types[B.type]?.label || B.type)}${B.city ? ' · ' + esc(B.city) : ''}</p></div></div></div>
    <div class="pulse"><h2>Autopilot is ${B.autopilot?.enabled ? 'on' : 'off'}</h2><p>${B.autopilot?.enabled ? `Runs every day around ${B.autopilot.hour}:00 IST.` : 'Turn it on and Upness researches, writes video scripts, scores leads and creates payment links every day.'}${o.lastRun ? ` Last run ${ago(o.lastRun.started_at)}.` : ''}</p><button class="btn" data-tab="autopilot">Open autopilot</button></div>
    <div class="panel"><h2>Today for your ${esc(S.types[B.type]?.label?.toLowerCase() || 'business')}</h2><p class="small mute" style="margin:2px 0 12px">Your daily playbook. One tap and it opens ready to run.</p><div class="board">${T().playbook.map(p => `<div class="task"><b>${esc(p.t)}</b><button class="btn sm ghost" data-act="quick" data-tab="${p.tab}" data-idea="${esc(p.idea || '')}" data-topic="${esc(p.topic || '')}">Open</button></div>`).join('')}</div></div>
    <div class="grid g4" style="margin-bottom:16px"><div class="stat"><b>${o.leads.fresh}</b><span>new ${esc(T().vocab.leads.toLowerCase())} (${o.leads.total} total)</span></div><div class="stat"><b>${o.orders.pending}</b><span>pending ${esc(T().vocab.orders.toLowerCase())}</span></div><div class="stat"><b>${inr(o.orders.revenue)}</b><span>paid revenue</span></div><div class="stat"><b>${o.content.ready}</b><span>videos ready (${o.content.total} total)</span></div>
    ${o.followers.map(f => `<div class="stat"><b>${Number(f.followers).toLocaleString('en-IN')}</b><span>${esc(f.platform)} followers</span></div>`).join('')}</div>
    <div class="panel"><h2>What Upness understood about your business</h2><p>${esc(p.summary)}</p>
    <div class="grid g2"><div><h3>Customers</h3>${list(p.audience)}</div><div><h3>Why people choose you</h3>${list(p.usp)}</div><div><h3>Content themes</h3>${list(p.content_pillars)}</div><div><h3>Best channels</h3>${list(p.channels)}</div></div></div>
    <div class="panel"><h2>Your automated setup</h2><div class="grid g2"><div><h3>Payments</h3><p>${esc(p.setup?.payments)}</p></div><div><h3>Orders</h3><p>${esc(p.setup?.orders)}</p></div><div><h3>Followers</h3><p>${esc(p.setup?.followers)}</p></div><div><h3>Reviews</h3><p>${esc(p.setup?.reviews)}</p></div></div>
    <p class="small mute">Track: ${esc((p.kpis || []).join(' · '))}</p>${p.fallback ? '<p class="small"><span class="pill warn">Basic setup</span> Add ANTHROPIC_API_KEY on the server for a full AI analysis, then press "Re-analyze" in Settings.</p>' : ''}</div>`;
  },

  async leads() {
    const rows = await bapi('/leads'), B = b();
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(T().vocab.leads)}</h1><p>Capture, score and follow up. AI writes the WhatsApp reply.</p></div></div>
    <form class="panel" id="leadf"><div class="row"><input class="grow" name="name" placeholder="Name"><input class="grow" name="phone" placeholder="Phone"><input class="grow" name="email" placeholder="Email"><input class="grow" name="source" placeholder="${esc(T().ph.source)}"></div><div class="row" style="margin-top:10px"><input class="grow" name="notes" placeholder="${esc(T().ph.notes)}"><button class="btn">Add ${esc(T().vocab.lead)}</button></div></form>
    <div class="panel">${rows.length ? rows.map(l => { const wa = waLink(l.phone, l.followup || ''); return `<div class="item"><div class="row"><div class="grow"><b>${esc(l.name || l.phone || l.email)}</b> <span class="mute small">${esc([l.phone, l.email, l.source].filter(Boolean).join(' · '))} · ${ago(l.created_at)}</span></div>
      ${l.score != null ? `<span class="score" title="${esc(l.score_reason)}">${l.score}</span>` : ''}
      <select data-lead="${l.id}" style="width:auto">${['new', 'contacted', 'qualified', 'won', 'lost'].map(s => `<option ${l.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      ${l.notes ? `<div class="small mute">${esc(l.notes)}</div>` : ''}${l.followup ? `<div class="scene" style="grid-template-columns:1fr"><div><b>Suggested reply</b>${esc(l.followup)}</div></div>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="leadai" data-id="${l.id}">${l.followup ? 'Re-score' : 'AI score + reply'}</button>${l.followup ? `<button class="btn sm ghost" data-act="copy" data-text="${esc(l.followup)}">Copy</button>` : ''}${wa ? `<a class="btn sm ghost" style="text-decoration:none" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ''}<button class="btn sm danger" data-act="del" data-path="/leads/${l.id}">Delete</button></div></div>`; }).join('') : '<p class="empty">No leads yet. Add one above or share your lead form link from Settings.</p>'}</div>`;
  },

  async research() {
    const rows = await bapi('/research');
    $('#view').innerHTML = `<div class="head"><div><h1>Research</h1><p>Trends, content ideas, keywords and competitor gaps for your business${S.sys.research ? ' (live Google-grounded)' : ''}.</p></div></div>
    <form class="panel row" id="resf"><input class="grow" name="topic" placeholder="Topic (optional) e.g. winter offers, bridal season"><button class="btn">Run research</button></form>
    ${rows.length ? rows.map(r => { const d = r.body || {}; return `<div class="panel"><div class="row"><h3 class="grow">${esc(r.title)} <span class="pill">${r.kind === 'growth_plan' ? 'growth plan' : 'research'}</span></h3><span class="mute small">${ago(r.created_at)}</span><button class="btn sm danger" data-act="del" data-path="/research/${r.id}">Delete</button></div>
    ${r.kind === 'growth_plan' ? planHtml(d) : `<div class="grid g2"><div><h3>Trends</h3>${list((d.trends || []).map(t => t.title + (t.why ? ': ' + t.why : '')))}</div>
    <div><h3>Video ideas</h3>${(d.ideas || []).map(i => `<div class="small" style="margin:6px 0"><b>${esc(i.title)}</b> <span class="pill">${esc(i.format)}</span><br><span class="mute">${esc(i.angle)}</span><br><a href="#" data-act="idea" data-idea="${esc(i.title)}">Make video script</a></div>`).join('')}</div>
    <div><h3>Keywords</h3>${list(d.keywords)}</div><div><h3>Competitor gaps</h3>${list(d.competitor_angles)}</div><div><h3>Offer ideas</h3>${list(d.offers)}</div><div><h3>Best times</h3>${list(d.best_times)}</div></div>
    ${(d.sources || []).length ? `<h3 style="margin-top:10px">Google results used</h3>${d.sources.map(s => `<div class="small"><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.title)}</a></div>`).join('')}` : ''}`}</div>`; }).join('') : '<div class="panel empty">No research yet. Press "Run research".</div>'}`;
  },

  async marketing() {
    const rows = await bapi('/content'), B = b();
    if (rows.some(c => c.media?.video?.state === 'processing')) pollVideos(rows);
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(T().vocab.marketing)}</h1><p>Short-video scripts (Reels / Shorts) written for your business. Film on your phone, add the voiceover, post.</p></div></div>
    <form class="panel row" id="genf"><input class="grow" name="idea" placeholder="Idea (optional) - leave empty and AI picks from research"><select name="count" style="width:auto"><option>1</option><option selected>3</option><option>5</option></select><button class="btn">Generate videos</button></form>
    <div class="chips">${T().ideas.map(i => `<button type="button" class="btn sm ghost" data-act="chip" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}</div>
    ${rows.length ? rows.map(c => { const s = c.script || {}; return `<div class="panel"><div class="row"><h3 class="grow">${esc(c.title)}</h3><span class="pill">${esc(c.platform || '')}</span><select data-content="${c.id}" style="width:auto">${['draft', 'ready', 'scheduled', 'posted'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <p><b>Hook:</b> ${esc(s.hook)}</p>${(s.scenes || []).map((x, i) => `<div class="scene"><div><b>Scene ${i + 1} - film</b>${esc(x.visual)}</div><div><b>Voiceover</b>${esc(x.voiceover)}<br><span class="mute small">On screen: ${esc(x.caption)}</span></div></div>`).join('')}
    <p><b>CTA:</b> ${esc(s.cta)}</p><p class="small mute">${esc((s.hashtags || []).join(' '))}</p><p class="small">${esc(s.post_caption)}</p>
    <div class="row"><button class="btn sm ghost" data-act="copy" data-text="${esc([s.post_caption, (s.hashtags || []).join(' ')].filter(Boolean).join('\n\n'))}">Copy caption</button>${S.sys.voice ? `<button class="btn sm ghost" data-act="voice" data-id="${c.id}">Make voiceover</button>` : ''}${S.sys.media ? `<button class="btn sm ghost" data-act="image" data-id="${c.id}">AI cover image</button><button class="btn sm ghost" data-act="video" data-id="${c.id}" ${c.media?.video?.state === 'processing' ? 'disabled' : ''}>${c.media?.video?.state === 'processing' ? 'Video rendering...' : 'AI video clip'}</button>` : ''}<button class="btn sm danger" data-act="del" data-path="/content/${c.id}">Delete</button></div><div class="aud" id="aud${c.id}"></div>${mediaHtml(c)}</div>`; }).join('') : '<div class="panel empty">No videos yet. Generate your first three.</div>'}`;
  },

  async orders() {
    const rows = await bapi('/orders'), B = b(), lab = T().vocab.orders, rx = B.type === 'clinic' ? 'Prescription' : 'Visit notes';
    const when = d => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(lab)}</h1><p>Bookings and orders from WhatsApp and manual entry. Status changes message the customer automatically.</p></div></div>
    <form class="panel" id="ordf"><div class="row"><input class="grow" name="customer_name" placeholder="Customer name"><input class="grow" name="customer_phone" placeholder="WhatsApp number"><input class="grow" name="amount" type="number" min="0" step="1" placeholder="${esc(T().ph.amount)}"></div><div class="row" style="margin-top:10px"><input class="grow" name="items" placeholder="${esc(T().ph.items)}"><input class="grow" name="scheduled_at" type="datetime-local" title="Date and time (optional)"></div><div class="row" style="margin-top:10px"><label class="toggle" style="margin:0"><input type="checkbox" name="notify"> Send confirmation on WhatsApp</label><button class="btn">Add</button></div></form>
    <div class="panel">${rows.length ? rows.map(o => { const wa = waLink(o.customer_phone, `Hi ${o.customer_name || ''}, ${o.items || ''} at ${B.name}${o.payment_link ? '. Pay here: ' + o.payment_link : ''}`), paid = o.payment_status;
      return `<div class="item"><div class="row"><div class="grow"><b>${esc(o.customer_name || 'Customer')}</b> ${o.source === 'whatsapp' ? '<span class="pill ok">WhatsApp</span>' : ''} <span class="mute small">${esc(o.items || '')} · ${ago(o.created_at)}</span>${o.scheduled_at ? `<br><span class="small">📅 ${esc(when(o.scheduled_at))}</span>` : ''}${o.notes ? `<br><span class="small mute">${esc(o.notes)}</span>` : ''}</div><b>${inr(o.amount)}</b><span class="pill ${paid === 'paid' ? 'ok' : paid === 'partial' ? 'warn' : 'warn'}">${paid}${paid === 'partial' ? ' ' + inr(o.paid_amount) : ''}</span>
      <select data-order="${o.id}" style="width:auto">${['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled', 'no_show'].map(x => `<option ${o.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="row" style="margin-top:8px">${paid !== 'paid' ? `<button class="btn sm ghost" data-act="paylink" data-id="${o.id}">${o.payment_link ? 'New payment link' : 'Create payment link'}</button><button class="btn sm ghost" data-act="paid" data-id="${o.id}">Mark paid</button>` : ''}
      ${o.scheduled_at ? `<button class="btn sm ghost" data-act="rxopen" data-id="${o.id}">${o.prescription || o.prescription_url ? 'Edit ' : 'Add '}${rx.toLowerCase()}</button>` : ''}${o.payment_link ? `<button class="btn sm ghost" data-act="copy" data-text="${esc(o.payment_link)}">Copy link</button>` : ''}${wa ? `<a class="btn sm ghost" style="text-decoration:none" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ''}<button class="btn sm danger" data-act="del" data-path="/orders/${o.id}">Delete</button></div>
      ${o.prescription || o.prescription_url ? `<div class="scene" style="grid-template-columns:1fr"><div><b>${esc(rx)}</b>${esc(o.prescription || '')}${o.prescription_url ? `<br><a href="${esc(o.prescription_url)}" target="_blank" rel="noopener">Attached file</a>` : ''}</div></div>` : ''}<div id="rx${o.id}"></div></div>`; }).join('') : `<p class="empty">No ${esc(lab.toLowerCase())} yet.</p>`}</div>`;
  },

  async automation() {
    const [d, convs] = await Promise.all([bapi('/wa'), bapi('/wa/conversations')]), w = d.wf, B = b();
    const hasA = d.kinds.includes('appointment'), hasO = d.kinds.includes('order'), DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const lines = (arr, f) => (arr || []).map(f).join('\n');
    const T6 = ['greeting', 'confirm', 'reminder', 'completed', 'rx', 'followup'].concat(hasO ? ['order_confirmed', 'order_ready'] : []);
    $('#view').innerHTML = `<div class="head"><div><h1>WhatsApp automation</h1><p>Customers book, pay and get reminders on WhatsApp. The assistant handles the whole flow for your ${esc((S.types[B.type]?.label || 'business').toLowerCase())}.</p></div></div>
    <div class="panel"><div class="row"><div class="grow"><h2>${w.enabled ? '🟢 Assistant is ON' : '⚪ Assistant is OFF'}</h2>
    <p class="small mute" style="margin:4px 0 0">${d.platform ? 'WhatsApp number is connected.' : 'The WhatsApp number is not connected yet. Test chat below works now; real customers can book once the Upness team connects the number.'}</p></div></div>
    ${d.link ? `<label>Booking link: put it in your Instagram bio, Google profile, posters and website</label><div class="row"><input class="grow" readonly value="${esc(d.link)}"><button class="btn ghost" data-act="copy" data-text="${esc(d.link)}">Copy</button></div>` : `<p class="small">Your business code: <b>${esc(d.slug)}</b> (customers send "Hi ${esc(d.slug)}" to start).</p>`}</div>
    <div class="grid g2" style="align-items:start"><div class="panel"><h2>Test chat</h2><p class="small mute" style="margin:2px 0 8px">Try the booking as your customer. This creates real test bookings in ${esc(T().vocab.orders)}; delete them after.</p>
      <div id="simbox" style="height:340px;overflow:auto;background:var(--soft);border-radius:var(--rs);padding:10px"></div>
      <form id="simf" class="row" style="margin-top:8px"><input class="grow" name="text" placeholder="Type a message" autocomplete="off"><button class="btn">Send</button><button type="button" class="btn ghost" data-act="simreset">Restart</button></form></div>
    <div class="panel"><h2>Inbox</h2>${convs.length ? convs.map(c => `<div class="item" style="cursor:pointer" data-act="thread" data-phone="${esc(c.phone)}"><div class="row"><b class="grow">${esc(c.name || '+' + c.phone)}</b>${c.human ? '<span class="pill warn">needs you</span>' : ''}<span class="mute small">${ago(c.created_at)}</span></div><div class="small mute">${c.direction === 'in' ? '' : 'You: '}${esc((c.body || '').slice(0, 80))}</div></div>`).join('') : '<p class="empty">No conversations yet.</p>'}<div id="thread"></div></div></div>
    <form class="panel" id="waf"><h2>Settings</h2>
    <label class="toggle"><input type="checkbox" name="enabled" ${w.enabled ? 'checked' : ''}> Turn the WhatsApp assistant on</label>
    <div class="grid g2"><div><label>Opens</label><input name="start" type="time" value="${esc(w.hours.start)}"></div><div><label>Closes</label><input name="end" type="time" value="${esc(w.hours.end)}"></div>
    <div><label>Break from (optional)</label><input name="bstart" type="time" value="${esc(w.break?.start || '')}"></div><div><label>Break to</label><input name="bend" type="time" value="${esc(w.break?.end || '')}"></div></div>
    <label>Working days</label><div class="row">${DAYS.map((n, i) => `<label class="toggle" style="margin:0"><input type="checkbox" name="day${i + 1}" ${w.days.includes(i + 1) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
    ${hasA ? `<div class="grid g2"><div><label>Slot length (minutes)</label><input name="slot_minutes" type="number" min="5" max="240" value="${w.slot_minutes}"></div><div><label>Bookings per slot (staff / tables)</label><input name="capacity" type="number" min="1" max="50" value="${w.capacity}"></div>
    <div><label>Minimum notice (minutes)</label><input name="lead_minutes" type="number" min="0" value="${w.lead_minutes}"></div><div><label>Payment for bookings</label><select name="pay_timing"><option value="none" ${w.pay_timing === 'none' ? 'selected' : ''}>No online payment</option><option value="before" ${w.pay_timing === 'before' ? 'selected' : ''}>Advance before the visit</option><option value="after" ${w.pay_timing === 'after' ? 'selected' : ''}>Fee link after the visit</option></select></div>
    <div><label>Advance % (when advance)</label><input name="advance_pct" type="number" min="0" max="100" value="${w.advance_pct}"></div><div><label>Hold unpaid slot (minutes)</label><input name="hold_minutes" type="number" min="15" value="${w.hold_minutes}"></div>
    <div><label>Reminders before visit (minutes, comma separated)</label><input name="reminders" value="${esc((w.reminders || []).join(', '))}"></div><div><label>Follow-up after (hours)</label><input name="followup_hours" type="number" min="1" value="${w.followup_hours}"></div></div>
    <label>${B.type === 'restaurant' ? 'Table party sizes' : 'Services'}, one per line: name | price | minutes</label><textarea name="services" rows="4">${esc(lines(w.services, s => `${s.name} | ${s.price || 0} | ${s.minutes || ''}`))}</textarea>` : `<div class="grid g2"><div><label>Follow-up after (hours)</label><input name="followup_hours" type="number" min="1" value="${w.followup_hours}"></div><div><label>Hold unpaid order (minutes)</label><input name="hold_minutes" type="number" min="15" value="${w.hold_minutes}"></div></div>`}
    ${hasO ? `<div class="grid g2"><div><label>Order payment</label><select name="order_pay"><option value="online" ${w.order_pay === 'online' ? 'selected' : ''}>Online (payment link)</option><option value="cod" ${w.order_pay === 'cod' ? 'selected' : ''}>Cash on delivery or pickup</option></select></div><div></div></div><label>Menu or catalogue, one per line: name | price</label><textarea name="catalog" rows="6">${esc(lines(w.catalog, s => `${s.name} | ${s.price}`))}</textarea>` : ''}
    <label>Address shown in confirmations</label><input name="address" value="${esc(w.address)}">
    <details style="margin-top:12px"><summary><b>Customer messages</b> (optional, use {name} {business} {service} {date} {time} {amount} {link})</summary>${T6.map(k => `<label>${k.replace(/_/g, ' ')}</label><textarea name="tpl_${k}" rows="3" placeholder="${esc(d.defaults[k])}">${esc(d.saved.templates?.[k] || '')}</textarea>`).join('')}</details>
    <button class="btn" style="margin-top:14px">Save automation</button></form>`;
    S.sim = []; simRender(); simSend({ text: 'Hi ' + d.slug });
  },

  async audience() {
    const { snaps, plan } = await bapi('/audience');
    const latest = {}; snaps.forEach(s => { if (!latest[s.platform]) latest[s.platform] = s; });
    $('#view').innerHTML = `<div class="head"><div><h1>Audience</h1><p>Log your follower counts and get a 7-day growth plan.</p></div></div>
    <form class="panel row" id="audf"><select name="platform" class="grow">${['Instagram', 'YouTube', 'Facebook', 'WhatsApp channel', 'Google reviews'].map(x => `<option>${x}</option>`).join('')}</select><input class="grow" name="followers" type="number" min="0" placeholder="Count today" required><button class="btn">Save</button></form>
    <div class="grid g4" style="margin-bottom:16px">${Object.values(latest).map(s => `<div class="stat"><b>${Number(s.followers).toLocaleString('en-IN')}</b><span>${esc(s.platform)} · ${ago(s.created_at)}</span></div>`).join('') || '<p class="empty">No counts yet.</p>'}</div>
    <div class="panel"><div class="row"><h2 class="grow">7-day growth plan</h2><button class="btn" data-act="plan">${plan ? 'Make a new plan' : 'Create plan'}</button></div>${plan ? planHtml(plan.body) : '<p class="mute">No plan yet.</p>'}</div>`;
  },

  async autopilot() {
    const { settings, runs } = await bapi('/autopilot'), B = b();
    $('#view').innerHTML = `<div class="head"><div><h1>Autopilot</h1><p>One switch. Every connected tool works together for this business.</p></div></div>
    <div class="pulse"><h2>${settings.enabled ? 'Running daily' : 'Paused'}</h2><p>Each run: research the market → write 3 short-video scripts → score new leads and draft replies → create payment links for unpaid orders → (Mondays) plan follower growth.</p>
    <div class="row"><label class="toggle" style="color:#fff;margin:0"><input type="checkbox" id="apon" ${settings.enabled ? 'checked' : ''}> Enabled</label><span>at</span><select id="aphr" style="width:auto;color:#000">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === settings.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select><span>IST</span><button class="btn" data-act="apsave">Save</button><button class="btn" data-act="aprun">Run now</button></div></div>
    <div class="panel"><h3>Your AI team</h3><div class="row" style="margin-top:8px"><span class="pill ${S.sys.ai ? 'ok' : 'warn'}">Writing and analysis ${S.sys.ai ? 'on' : 'offline'}</span><span class="pill ${S.sys.research ? 'ok' : ''}">Research ${S.sys.research ? 'on' : 'off'}</span><span class="pill ${S.sys.voice ? 'ok' : ''}">Voiceover ${S.sys.voice ? 'on' : 'off'}</span><span class="pill ${S.sys.media ? 'ok' : ''}">Images and video ${S.sys.media ? 'on' : 'off'}</span><span class="pill ${S.sys.payments ? 'ok' : ''}">Payment links ${S.sys.payments ? 'on' : 'off'}</span></div><p class="small mute">Tools are managed by the Upness team. Anything switched off is skipped and the rest still runs.</p></div>
    <div class="panel"><h2>Run history</h2>${runs.length ? runs.map(r => `<div class="item"><div class="row"><b>${ago(r.started_at)}</b><span class="pill ${r.status === 'done' ? 'ok' : r.status === 'running' ? '' : 'warn'}">${r.status}</span></div><div class="steps">${(r.steps || []).map(s => `<div class="step"><span class="dot ${s.ok ? '' : 'bad'}"></span><div><b>${esc(s.name)}</b><br><span class="mute">${esc(s.note)}</span></div></div>`).join('')}</div></div>`).join('') : '<p class="empty">No runs yet. Press "Run now" to see it work.</p>'}</div>`;
  },

  async settings() {
    const B = b(), link = `${location.origin}/capture/${B.slug}`;
    $('#view').innerHTML = `<div class="head"><div><h1>Settings</h1></div></div>
    <form class="panel" id="setf"><h2>Business</h2><div class="grid g2"><div><label>Name</label><input name="name" value="${esc(B.name)}"></div><div><label>City</label><input name="city" value="${esc(B.city)}"></div><div><label>Website</label><input name="website" value="${esc(B.website)}"></div><div><label>Phone</label><input name="phone" value="${esc(B.phone)}"></div></div>
    <label>Content language</label><select name="language">${['Hinglish', 'Hindi', 'English'].map(x => `<option ${B.language === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <label>Description</label><textarea name="description" rows="3">${esc(B.description)}</textarea>
    <div class="row" style="margin-top:12px"><button class="btn">Save</button><button type="button" class="btn ghost" data-act="reanalyze">Re-analyze with AI</button></div></form>
    <form class="panel" id="pwf"><h2>Account</h2><p class="small mute">${esc(S.user.email)}</p><div class="grid g2">${S.user.google ? '' : '<div><label>Current password</label><input name="current" type="password" autocomplete="current-password"></div>'}<div><label>New password (8+ characters)</label><input name="password" type="password" minlength="8" autocomplete="new-password" required></div></div><button class="btn" style="margin-top:12px">Change password</button></form>
    <div class="panel"><h2>Lead capture form</h2><p class="small mute">Put this link in your Instagram bio, WhatsApp status or website. Every submission lands in Leads.</p><div class="row"><input class="grow" readonly value="${esc(link)}"><button class="btn ghost" data-act="copy" data-text="${esc(link)}">Copy</button></div></div>
    <div class="panel"><h2>Danger zone</h2><button class="btn danger" data-act="delbiz">Delete this business and all its data</button></div>`;
  }
};

function planHtml(d) {
  return `<p><b>Goal:</b> ${esc(d.goal)}</p><div class="grid g2">${(d.days || []).map(x => `<div><h3>${esc(x.day)}</h3>${list(x.tasks)}</div>`).join('')}</div><h3>Engagement rules</h3>${list(d.engagement_rules)}<p class="small"><b>Reviews:</b> ${esc(d.review_plan)}</p>`;
}

// ---------- events ----------
function mediaHtml(c) {
  const m = c.media || {}, v = m.video;
  return `<div class="media">${(m.images || []).map(i => `<a href="${esc(i.url)}" target="_blank" rel="noopener"><img src="${esc(i.url)}" alt="AI image" loading="lazy"></a>`).join('')}${v?.state === 'ready' ? `<video controls playsinline src="${esc(v.url)}"></video>` : ''}</div>${v?.state === 'failed' ? `<p class="small" style="color:var(--rose)">Video failed: ${esc(v.error)}</p>` : ''}`;
}
const SIM_PHONE = '919000000001';
function simRender() {
  const box = $('#simbox'); if (!box) return;
  box.innerHTML = (S.sim || []).map(m => m.me ? `<div style="text-align:right;margin:6px 0"><span class="pill" style="background:var(--blue);color:var(--onblue)">${esc(m.me)}</span></div>` : `<div style="margin:6px 0;max-width:92%"><div style="background:var(--card);border:1px solid var(--line);border-radius:var(--rs);padding:8px 10px;white-space:pre-wrap">${esc(m.msg.text || (m.msg.type === 'document' ? '📎 ' + (m.msg.caption || 'file') : ''))}</div>${m.msg.buttons ? `<div class="row" style="margin-top:4px">${m.msg.buttons.map(([id, t]) => `<button class="btn sm ghost" data-act="simbtn" data-id="${esc(id)}" data-label="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}${m.msg.rows ? `<div style="margin-top:4px;border:1px solid var(--line);border-radius:var(--rs);background:var(--card)">${m.msg.rows.map(([id, t, ds]) => `<div class="small" style="padding:7px 10px;border-top:1px solid var(--line);cursor:pointer" data-act="simbtn" data-id="${esc(id)}" data-label="${esc(t)}"><b>${esc(t)}</b>${ds ? ` <span class="mute">${esc(ds)}</span>` : ''}</div>`).join('')}</div>` : ''}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}
async function simSend(o) {
  if (o.label || o.text) S.sim.push({ me: o.label || o.text }); simRender();
  try { const r = await bapi('/wa/simulate', { method: 'POST', body: { phone: SIM_PHONE, text: o.button ? '' : o.text, button: o.button || null } }); r.out.forEach(m => S.sim.push({ msg: m })); if (r.paused) S.sim.push({ msg: { type: 'text', text: '(Assistant is paused while a human replies. Type MENU to resume.)' } }); } catch (e) { toast(e.message, true); }
  simRender();
}
let pollT = null;
function pollVideos(rows) {
  clearTimeout(pollT);
  pollT = setTimeout(async () => {
    if (S.tab !== 'marketing') return;
    let again = false;
    for (const c of rows.filter(x => x.media?.video?.state === 'processing')) { try { const n = await bapi(`/content/${c.id}/video/status`); if (n.media?.video?.state !== 'processing') again = true; } catch { } }
    if (again) views.marketing(); else pollVideos(rows);
  }, 7000);
}
const acts = {
  simbtn(el) { simSend({ button: el.dataset.id, label: el.dataset.label }); },
  simreset() { S.sim = []; simSend({ text: 'Hi ' + (b().slug || '') }); },
  async thread(el) {
    const ms = await bapi('/wa/messages?phone=' + el.dataset.phone);
    $('#thread').innerHTML = `<div class="panel" style="margin-top:12px;background:var(--soft)"><h3>+${esc(el.dataset.phone)}</h3><div style="max-height:260px;overflow:auto">${ms.map(m => `<div class="small" style="margin:6px 0;${m.direction === 'out' ? 'text-align:right' : ''}"><span class="pill ${m.status === 'not_sent' ? 'bad' : ''}">${m.direction === 'out' ? 'You/Bot' : 'Customer'}${m.status === 'not_sent' ? ' · not delivered' : ''}</span><br>${esc(m.body)}</div>`).join('')}</div>
      <form id="replyf" data-phone="${esc(el.dataset.phone)}" class="row" style="margin-top:8px"><input class="grow" name="text" placeholder="Reply as yourself (pauses the assistant for 2 hours)" required><button class="btn sm">Send</button></form></div>`;
  },
  rxopen(el) {
    const box = $('#rx' + el.dataset.id); if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = `<form id="rxf" data-id="${el.dataset.id}" class="panel" style="margin:10px 0 0;background:var(--soft)"><label>Write it here (sent to the patient on WhatsApp)</label><textarea name="text" rows="4" placeholder="Medicines, dose, instructions..."></textarea><label>Or link to a PDF or image (https://...)</label><input name="url" placeholder="https://"><div class="row" style="margin-top:10px"><button class="btn sm">Save and send on WhatsApp</button></div><p class="small mute">Only what you write is sent. The AI never writes prescriptions or medical advice.</p></form>`;
  },
  quick(el, e) { e.preventDefault(); S.tab = el.dataset.tab; render(); setTimeout(() => { const v = el.dataset.idea || el.dataset.topic, f = el.dataset.idea ? $('#genf') : el.dataset.topic ? $('#resf') : null; if (f && v) { (f.idea || f.topic).value = v; toast('Filled in. Press the button to run.'); } }, 500); },
  chip(el) { const f = $('#genf'); if (f) { f.idea.value = el.dataset.idea; f.idea.focus(); } },
  logout, toggleauth() { S.mode = S.mode === 'login' ? 'register' : 'login'; render(); },
  newbiz() { S.mode = 'new'; S.ob = { type: null }; render(); }, cancelnew() { S.mode = 'login'; render(); },
  copy(el) { navigator.clipboard?.writeText(el.dataset.text).then(() => toast('Copied')); },
  async del(el) { if (!confirm('Delete this?')) return; await busy(el, async () => { await bapi(el.dataset.path, { method: 'DELETE' }); views[S.tab](); }); },
  async leadai(el) { await busy(el, async () => { await bapi(`/leads/${el.dataset.id}/ai`, { method: 'POST' }); views.leads(); }); },
  idea(el, e) { e.preventDefault(); S.tab = 'marketing'; render(); setTimeout(() => { const f = $('#genf'); if (f) { f.idea.value = el.dataset.idea; toast('Idea added. Press Generate videos.'); } }, 400); },
  async voice(el) { await busy(el, async () => { const r = await fetch(`/api/b/${S.bid}/content/${el.dataset.id}/voice`, { headers: { Authorization: 'Bearer ' + S.token } }); if (!r.ok) throw new Error((await r.json()).error); const u = URL.createObjectURL(await r.blob()); $('#aud' + el.dataset.id).innerHTML = `<audio controls autoplay src="${u}" style="width:100%;margin-top:8px"></audio><a class="small" download="voiceover.mp3" href="${u}">Download mp3</a>`; }); },
  async image(el) { await busy(el, async () => { await bapi(`/content/${el.dataset.id}/image`, { method: 'POST', body: {} }); views.marketing(); }); },
  async video(el) { await busy(el, async () => { await bapi(`/content/${el.dataset.id}/video`, { method: 'POST' }); toast('Video is rendering. It appears here in 1-3 minutes.'); views.marketing(); }); },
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
  const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; render(); return; }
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
    else if (id === 'genf') { const d = fd(f); await bapi('/content/generate', { method: 'POST', body: { idea: d.idea, count: +d.count } }); views.marketing(); }
    else if (id === 'ordf') { await bapi('/orders', { method: 'POST', body: fd(f) }); views.orders(); }
    else if (id === 'audf') { await bapi('/audience', { method: 'POST', body: fd(f) }); views.audience(); }
    else if (id === 'setf') { upd(await bapi('', { method: 'PUT', body: fd(f) })); toast('Saved'); render(); }
    else if (id === 'rxf') { const r = await bapi(`/orders/${f.dataset.id}/prescription`, { method: 'POST', body: { text: f.text.value, url: f.url.value, send: true } }); toast(r.sent ? 'Sent on WhatsApp' : 'Saved (no phone number on this booking, so nothing was sent)'); views.orders(); }
    else if (id === 'replyf') { const r = await bapi('/wa/send', { method: 'POST', body: { phone: f.dataset.phone, text: f.text.value } }); toast(r.sent ? 'Sent' : 'Saved, but WhatsApp is not connected so it was not delivered', !r.sent); f.text.value = ''; }
    else if (id === 'simf') { const t = f.text.value.trim(); if (t) { f.text.value = ''; await simSend({ text: t }); } }
    else if (id === 'waf') {
      const d = fd(f), days = [1, 2, 3, 4, 5, 6, 7].filter(n => f['day' + n].checked), ln = v => String(v || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => x.split('|').map(p => p.trim()));
      const body = { enabled: f.enabled.checked, hours: { start: d.start, end: d.end }, break: { start: d.bstart || '', end: d.bend || '' }, days, address: d.address, followup_hours: d.followup_hours, hold_minutes: d.hold_minutes };
      for (const k of ['slot_minutes', 'capacity', 'lead_minutes', 'advance_pct', 'pay_timing', 'order_pay']) if (d[k] !== undefined) body[k] = d[k];
      if (d.reminders !== undefined) body.reminders = d.reminders.split(',').map(x => +x.trim()).filter(Boolean);
      if (d.services !== undefined) body.services = ln(d.services).map(p => ({ name: p[0], price: p[1], minutes: p[2] }));
      if (d.catalog !== undefined) body.catalog = ln(d.catalog).map(p => ({ name: p[0], price: p[1] }));
      body.templates = {}; Object.keys(d).filter(k => k.startsWith('tpl_')).forEach(k => { if (d[k].trim()) body.templates[k.slice(4)] = d[k]; });
      await bapi('/wa', { method: 'PUT', body }); toast('Automation saved'); views.automation();
    }
    else if (id === 'pwf') { await api('/auth/password', { method: 'POST', body: fd(f) }); f.reset(); toast('Password changed'); }
  });
});
boot();
