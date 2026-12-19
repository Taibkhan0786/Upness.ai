const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { cfg: {}, sys: {}, token: localStorage.getItem('upness_t'), user: null, list: [], types: {}, bid: +localStorage.getItem('upness_b') || null, tab: 'overview', mode: 'login', ob: { type: null } };
const b = () => S.list.find(x => x.id === S.bid);
const T = () => THEMES[(S.mode === 'new' || !b()) ? S.ob.type : b().type] || THEMES.other;
const tabs = () => { const t = T(); const medical = ['clinic', 'hospital'].includes((S.mode === 'new' ? S.ob.type : b()?.type)); const base = [['overview', '🏠', 'Overview'], ['leads', t.icons.leads, t.vocab.leads], ['bookings', '📅', medical ? 'Appointments' : 'Bookings'], ['orders', t.icons.orders, t.vocab.orders]]; if (medical) base.push(['prescriptions', '💊', 'Prescriptions']); base.push(['notes', '📝', 'Notes'], ['whatsapp', '💬', 'WhatsApp'], ['instagram', '📸', 'Social'], ['research', '🔎', 'Research'], ['marketing', t.icons.marketing, t.vocab.marketing], ['audience', '📈', 'Audience'], ['autopilot', '🚀', 'Autopilot'], ['settings', '⚙️', 'Settings']); return base; };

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
  if (location.hash === '#instagram=connected') toast('📸 Instagram connected!');
  if (location.hash === '#facebook=connected') toast('👍 Facebook page connected!');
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
const fmtIST = d => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
const dayIST = d => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short' });
const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const views = {
  async overview() {
    const o = await bapi('/overview'), B = b(), p = B.ai_profile || {};
    const medical = ['clinic', 'hospital'].includes(B.type);
    let bookingStats = null;
    try { bookingStats = (await bapi('/appointments')).stats; } catch { }
    $('#view').innerHTML = `<div class="head"><div class="hero-os"><span class="em">${T().emoji}</span><div><h1>${esc(B.name)}</h1><p>${esc(T().greet)} · ${esc(S.types[B.type]?.label || B.type)}${B.city ? ' · ' + esc(B.city) : ''}</p></div></div></div>
    <div class="pulse"><h2>Autopilot is ${B.autopilot?.enabled ? 'on' : 'off'}</h2><p>${B.autopilot?.enabled ? `Runs every day around ${B.autopilot.hour}:00 IST. Booking reminders, confirmations and no-show follow-ups run every morning 9:10 AM.` : 'Turn it on and Upness researches, writes video scripts, scores leads, sends booking reminders and creates payment links every day.'}${o.lastRun ? ` Last run ${ago(o.lastRun.started_at)}.` : ''}</p><button class="btn" data-tab="autopilot">Open autopilot</button></div>
    <div class="panel"><h2>Today for your ${esc(S.types[B.type]?.label?.toLowerCase() || 'business')}</h2><p class="small mute" style="margin:2px 0 12px">Your daily playbook. One tap and it opens ready to run.</p><div class="board">${T().playbook.map(p => `<div class="task"><b>${esc(p.t)}</b><button class="btn sm ghost" data-act="quick" data-tab="${p.tab}" data-idea="${esc(p.idea || '')}" data-topic="${esc(p.topic || '')}">Open</button></div>`).join('')}</div></div>
    <div class="grid g4" style="margin-bottom:16px">${bookingStats ? `<div class="stat"><b>${bookingStats.today}</b><span>${medical ? 'patients today' : 'bookings today'}</span></div><div class="stat"><b>${bookingStats.upcoming}</b><span>upcoming ${medical ? 'appointments' : 'bookings'}</span></div>` : ''}
    <div class="stat"><b>${o.leads.fresh}</b><span>new ${esc(T().vocab.leads.toLowerCase())} (${o.leads.total} total)</span></div><div class="stat"><b>${inr(o.orders.revenue)}</b><span>paid revenue</span></div>
    ${medical && bookingStats ? `<div class="stat"><b>${bookingStats.prescriptions}</b><span>prescriptions written</span></div>` : ''}${bookingStats && bookingStats.noshow_30d ? `<div class="stat"><b>${bookingStats.noshow_30d}</b><span>no-shows (30 days)</span></div>` : ''}
    <div class="stat"><b>${o.content.ready}</b><span>videos ready (${o.content.total} total)</span></div>
    ${o.followers.map(f => `<div class="stat"><b>${Number(f.followers).toLocaleString('en-IN')}</b><span>${esc(f.platform)} followers</span></div>`).join('')}</div>
    <div class="panel"><h2>What Upness understood about your business</h2><p>${esc(p.summary)}</p>
    <div class="grid g2"><div><h3>Customers</h3>${list(p.audience)}</div><div><h3>Why people choose you</h3>${list(p.usp)}</div><div><h3>Content themes</h3>${list(p.content_pillars)}</div><div><h3>Best channels</h3>${list(p.channels)}</div></div></div>
    <div class="panel"><h2>Your automated setup</h2><div class="grid g2"><div><h3>Payments</h3><p>${esc(p.setup?.payments)}</p></div><div><h3>Orders</h3><p>${esc(p.setup?.orders)}</p></div><div><h3>Followers</h3><p>${esc(p.setup?.followers)}</p></div><div><h3>Reviews</h3><p>${esc(p.setup?.reviews)}</p></div></div>
    <p class="small mute">Track: ${esc((p.kpis || []).join(' · '))}</p>${p.fallback ? '<p class="small"><span class="pill warn">Basic setup</span> Add ANTHROPIC_API_KEY on the server for a full AI analysis, then press "Re-analyze" in Settings.</p>' : ''}</div>`;
  },

  async bookings() {
    const B = b(), medical = ['clinic', 'hospital'].includes(B.type);
    const d = await bapi('/appointments');
    const upcoming = d.appointments.filter(a => ['booked', 'confirmed'].includes(a.status) && new Date(a.starts_at) > new Date() - 36e5 * 6);
    const past = d.appointments.filter(a => !upcoming.includes(a));
    const bookLink = `${location.origin}/book/${B.slug}`;
    $('#view').innerHTML = `<div class="head"><div><h1>${medical ? 'Appointments' : 'Bookings'}</h1><p>Booking page se customer khud slot book karta hai — confirmation aur reminder WhatsApp par automatic. No-show ko follow-up message bhi apne aap jata hai.</p></div></div>
    ${d.whatsapp ? `<p class="small"><span class="pill ${d.whatsapp.status === 'connected' ? 'ok' : 'warn'}">WhatsApp ${d.whatsapp.status}</span> <span class="pill ok">Bookings today: ${d.stats.today}</span> <span class="pill">Upcoming: ${d.stats.upcoming}</span> <span class="pill">No-shows 30d: ${d.stats.noshow_30d}</span></p>` : `<p class="small"><span class="pill warn">WhatsApp not connected</span> — connect it in the WhatsApp tab so confirmations and reminders go out automatically.</p>`}
    <div class="panel"><h2>Public booking page</h2><p class="small mute">Share this link — Instagram bio, WhatsApp status, Google profile. Customers pick a day and slot themselves.</p><div class="row"><input class="grow" readonly value="${esc(bookLink)}"><button class="btn ghost" data-act="copy" data-text="${esc(bookLink)}">Copy</button><a class="btn ghost" style="text-decoration:none" href="${esc(bookLink)}" target="_blank" rel="noopener">Open</a></div></div>
    <form class="panel" id="apptf"><h2>Add manually</h2>
    <div class="row"><input class="grow" name="name" placeholder="Name" required><input class="grow" name="phone" placeholder="WhatsApp phone" required><input class="grow" type="date" name="date" required value="${todayISO()}"><select name="slot" style="width:auto" id="apptslot"><option value="">Loading...</option></select></div>
    <div class="row" style="margin-top:10px"><input class="grow" name="service" placeholder="${medical ? 'Doctor / department' : 'Service'}"><button class="btn">Book + confirm on WhatsApp</button></div></form>
    <div class="panel"><h2>Upcoming</h2>${upcoming.length ? upcoming.map(a => apptHtml(a, medical)).join('') : `<p class="empty">No upcoming ${medical ? 'appointments' : 'bookings'}. Share your booking page link above.</p>`}</div>
    <div class="panel"><h2>Earlier</h2>${past.length ? past.slice(0, 30).map(a => apptHtml(a, medical)).join('') : '<p class="empty">Nothing yet.</p>'}</div>`;
    loadSlotsInto('#apptslot', $('#apptf')?.date?.value);
    const dateInput = document.querySelector('#apptf [name=date]');
    if (dateInput) dateInput.addEventListener('change', () => loadSlotsInto('#apptslot', dateInput.value));
  },

  async prescriptions() {
    const B = b();
    const rows = await bapi('/prescriptions');
    $('#view').innerHTML = `<div class="head"><div><h1>Prescriptions</h1><p>Write a prescription, save it in the patient record, and send it to the patient on WhatsApp in one tap.</p></div></div>
    <form class="panel" id="rxf"><h2>New prescription</h2>
    <div class="row"><input class="grow" name="patient_name" placeholder="Patient name *" required><input class="grow" name="patient_phone" placeholder="WhatsApp number"><input class="grow" type="number" name="age" placeholder="Age" min="0" max="120" style="width:90px"><select name="gender" style="width:auto"><option value="">Gender</option><option>male</option><option>female</option><option>other</option></select></div>
    <div class="row" style="margin-top:8px"><input class="grow" name="doctor" placeholder="Doctor name"><input class="grow" type="date" name="followup" title="Follow-up date"></div>
    <label>Diagnosis</label><input name="diagnosis" placeholder="e.g. Viral fever, acidity">
    <label>Medicines — one per line: name | dose | when</label><textarea name="medicines" rows="3" placeholder="Dolo 650 | 1 tablet | after breakfast&#10;Pan-D | 1 capsule | before dinner"></textarea>
    <label>Advice</label><textarea name="advice" rows="2"></textarea>
    <button class="btn" style="margin-top:12px">Save prescription</button></form>
    <div class="panel"><h2>Patient records</h2>${rows.length ? rows.map(r => `<div class="item"><div class="row"><div class="grow"><b>${esc(r.patient_name)}</b> <span class="mute small">${esc([r.age ? r.age + 'y' : '', r.gender, r.doctor].filter(Boolean).join(' · '))} · ${ago(r.created_at)}</span></div>
      <button class="btn sm ghost" data-act="rxwa" data-id="${r.id}" ${r.patient_phone ? '' : 'disabled title="No phone on record"'}>Send on WhatsApp</button><button class="btn sm danger" data-act="del" data-path="/prescriptions/${r.id}">Delete</button></div>
      ${r.diagnosis ? `<div class="small"><b>Diagnosis:</b> ${esc(r.diagnosis)}</div>` : ''}
      ${(r.medicines || []).length ? `<div class="small" style="margin-top:4px"><b>Rx:</b><ul class="clean">${r.medicines.map(m => `<li>${esc(m.name)}${m.dose ? ' — ' + esc(m.dose) : ''}${m.when ? ' (' + esc(m.when) + ')' : ''}</li>`).join('')}</ul></div>` : ''}
      ${r.advice ? `<div class="small mute">${esc(r.advice)}</div>` : ''}${r.followup ? `<div class="small mute">Follow-up: ${esc(r.followup)}</div>` : ''}</div>`).join('') : '<p class="empty">No prescriptions yet.</p>'}</div>`;
  },

  async notes() {
    const rows = await bapi('/notes');
    $('#view').innerHTML = `<div class="head"><div><h1>Notes</h1><p>Quick notes for anything — patient history, customer preferences, pending work, staff reminders.</p></div></div>
    <form class="panel" id="notef"><div class="row"><input class="grow" name="customer_name" placeholder="About whom? (optional)"><input class="grow" name="customer_phone" placeholder="Phone (optional)"><input class="grow" name="body" placeholder="Write a note..." required><button class="btn">Add</button></div></form>
    <div class="panel">${rows.length ? rows.map(n => `<div class="item"><div class="row"><div class="grow"><b>${esc(n.customer_name || 'Note')}</b> <span class="mute small">${esc(n.customer_phone || '')} · ${ago(n.created_at)}</span></div>
    <button class="btn sm ghost" data-act="pin" data-id="${n.id}" data-v="${n.pinned ? 0 : 1}">${n.pinned ? '📌 Unpin' : 'Pin'}</button><button class="btn sm danger" data-act="del" data-path="/notes/${n.id}">Delete</button></div><div class="small">${esc(n.body)}</div></div>`).join('') : '<p class="empty">No notes yet.</p>'}</div>`;
  },

  async whatsapp() {
    const d = await bapi('/whatsapp');
    const c = d.connection;
    $('#view').innerHTML = `<div class="head"><div><h1>WhatsApp</h1><p>Connect your business number. Meta WhatsApp Cloud API (official) ya koi bhi third-party WhatsApp API — dono chalte hain.</p></div></div>
    <div class="panel"><div class="row"><div class="grow"><h2>Connection</h2><p class="small mute">${c ? `Provider: <b>${esc(c.provider)}</b> · Status: <b>${esc(c.status)}</b>${c.display_phone ? ' · ' + esc(c.display_phone) : ''}${c.verified_name ? ' (' + esc(c.verified_name) + ')' : ''}${c.last_check_note ? ' · ' + esc(c.last_check_note) : ''}` : 'Not connected yet.'}</p></div>
    ${c ? `<span class="pill ${c.status === 'connected' ? 'ok' : 'warn'}">${esc(c.status)}</span>` : ''}</div></div>
    <form class="panel" id="waf"><h2>Setup</h2>
    <label>Connection type</label><select name="provider"><option value="meta" ${!c || c.provider === 'meta' ? 'selected' : ''}>Meta WhatsApp Cloud API (official — developers.facebook.com)</option><option value="third_party" ${c?.provider === 'third_party' ? 'selected' : ''}>Third-party WhatsApp API (any provider)</option></select>
    <div id="wameta">
    <div class="grid g2" style="margin-top:8px"><div><label>Meta App ID</label><input name="app_id" placeholder="1234567890" value="${esc(c?.app_id || '')}"></div><div><label>Meta App Secret</label><input name="app_secret" type="password" placeholder="${c?.app_secret ? 'Saved — type to replace' : 'From App settings → Basic'}" autocomplete="off"></div>
    <div><label>Phone Number ID</label><input name="phone_number_id" placeholder="From WhatsApp → API setup" value="${esc(c?.phone_number_id || '')}"></div><div><label>Permanent Access Token</label><input name="token" type="password" placeholder="${c?.token ? 'Saved — type to replace' : 'System user token'}" autocomplete="off"></div></div>
    <p class="small mute">Facebook par developers.facebook.com mein app banao → WhatsApp product add karo → number register karo → Phone Number ID + token yahan paste karo. Aapka WhatsApp number apne phone par chalu rahega — Cloud API usi number se business messages bhejta hai.</p></div>
    <div id="wa3p" style="display:none">
    <div class="grid g2" style="margin-top:8px"><div><label>API endpoint URL</label><input name="third_party_url" placeholder="https://your-provider.com/api/send" value="${esc(c?.third_party_url || '')}"></div><div><label>API key (Bearer)</label><input name="third_party_key" type="password" placeholder="${c?.third_party_key ? 'Saved — type to replace' : 'Optional'}" autocomplete="off"></div></div>
    <p class="small mute">Any provider that accepts POST {to, text} with a Bearer key works (AiSensy, Interakt, Wati, self-hosted etc.).</p></div>
    <div class="row" style="margin-top:12px"><button class="btn" data-act="wasave">Save</button><button type="button" class="btn ghost" data-act="waverify">Verify connection</button></div></form>
    <form class="panel" id="wasendf"><h2>Send a test message</h2><div class="row"><input class="grow" name="to" placeholder="Phone (e.g. 9876543210)" required><input class="grow" name="text" placeholder="Message" required><button class="btn">Send</button></div></form>
    <div class="panel"><h2>Message log</h2>${d.messages.length ? d.messages.map(m => `<div class="item"><div class="row"><span class="pill ${m.status === 'sent' ? 'ok' : 'bad'}">${esc(m.status)}</span><b class="small">${esc(m.kind)}</b><span class="mute small">→ ${esc(m.to_phone)} · ${ago(m.created_at)}</span></div><div class="small">${esc(m.body.slice(0, 160))}</div>${m.error ? `<div class="small" style="color:var(--rose)">${esc(m.error)}</div>` : ''}</div>`).join('') : '<p class="empty">No messages yet.</p>'}</div>`;
    const prov = document.querySelector('#waf [name=provider]');
    const sync = () => { document.getElementById('wameta').style.display = prov.value === 'meta' ? 'block' : 'none'; document.getElementById('wa3p').style.display = prov.value === 'third_party' ? 'block' : 'none'; };
    prov.addEventListener('change', sync); sync();
  },

  async instagram() {
    const B = b();
    const [ig, fb] = await Promise.all([bapi('/instagram'), bapi('/facebook')]);
    const c = ig.connection, f = fb.connection;
    const prof = c ? `<div class="igcard"><div class="row"><div>${c.profile_pic ? `<img src="${esc(c.profile_pic)}" alt="" class="igpic">` : `<div class="igpic igpic-ph">📸</div>`}</div>
      <div class="grow"><b>@${esc(c.username)}</b>${c.full_name ? ` <span class="mute small">· ${esc(c.full_name)}</span>` : ''}<br>
      <span class="mute small">${c.account_type ? esc(c.account_type) + ' account · ' : ''}${c.provider === 'oauth' ? 'connected via Instagram login' : 'connected manually'}${c.followers != null ? ' · ' + Number(c.followers).toLocaleString('en-IN') + ' followers' : ''}${c.media_count != null ? ' · ' + c.media_count + ' posts' : ''}</span></div>
      <span class="pill ${c.status === 'connected' ? 'ok' : 'warn'}">${esc(c.status)}</span></div></div>` : '<p class="empty">No Instagram account connected yet.</p>';
    const fprof = f ? `<div class="igcard"><div class="row"><div>${f.profile_pic ? `<img src="${esc(f.profile_pic)}" alt="" class="igpic">` : `<div class="igpic igpic-fb">👍</div>`}</div>
      <div class="grow"><b>${esc(f.page_name || f.username || '')}</b>${f.username ? ` <span class="mute small">· fb.com/${esc(f.username)}</span>` : ''}<br>
      <span class="mute small">${f.category ? esc(f.category) + ' · ' : ''}${f.provider === 'oauth' ? 'connected via Facebook login' : 'connected manually'}${f.followers != null ? ' · ' + Number(f.followers).toLocaleString('en-IN') + ' likes/followers' : ''}</span></div>
      <span class="pill ${f.status === 'connected' ? 'ok' : 'warn'}">${esc(f.status)}</span></div></div>` : '<p class="empty">No Facebook page connected yet.</p>';
    $('#view').innerHTML = `<div class="head"><div><h1>Social media</h1><p>Instagram aur Facebook — dono yahan. Account connect kariye, followers track honge, reels ready-to-post banengi aur growth plan aapke account ke hisaab se banega.</p></div></div>
    <div class="panel"><h2>📸 Instagram</h2>${prof}
    ${c ? `<div class="row" style="margin-top:10px"><a class="btn sm ghost" style="text-decoration:none" href="https://instagram.com/${esc(c.username)}" target="_blank" rel="noopener">Open profile</a><button class="btn sm ghost" data-act="igrefresh">Refresh stats</button><button class="btn sm danger" data-act="igdisconnect">Disconnect</button></div>` : ''}</div>
    <div class="panel"><h2>👍 Facebook page</h2>${fprof}
    ${f ? `<div class="row" style="margin-top:10px">${f.page_url ? `<a class="btn sm ghost" style="text-decoration:none" href="${esc(f.page_url)}" target="_blank" rel="noopener">Open page</a>` : ''}<button class="btn sm ghost" data-act="fbrefresh">Refresh stats</button><button class="btn sm danger" data-act="fbdisconnect">Disconnect</button></div>` : ''}</div>
    <div class="panel"><h2>Connect your accounts</h2>
    <div class="grid g2">
    <div><h3 style="margin-top:0">Instagram</h3>
    <a class="btn" style="display:block;text-align:center;text-decoration:none;margin-bottom:10px" href="${esc(`/api/b/${S.bid}/instagram/connect?token=${encodeURIComponent(S.token || '')}`)}">📸 Login with Instagram</a>
    <form id="igf"><div class="row"><input class="grow" name="username" placeholder="@yourbusiness" value="${esc(c?.username && c.provider === 'manual' ? c.username : '')}" required><button class="btn sm">Connect</button></div>
    <p class="small mute" style="margin-top:8px">Login with Instagram se profile automatic sync hota hai. Manual connect sirf username store karta hai — dono mein sab features milte hain.</p></form></div>
    <div><h3 style="margin-top:0">Facebook</h3>
    <a class="btn" style="display:block;text-align:center;text-decoration:none;margin-bottom:10px" href="${esc(`/api/b/${S.bid}/facebook/connect?token=${encodeURIComponent(S.token || '')}`)}">👍 Login with Facebook</a>
    <form id="fbf"><div class="row"><input class="grow" name="page" placeholder="facebook.com/yourpage ya page name" value="${esc(f?.username && f.provider === 'manual' ? f.username : '')}" required><button class="btn sm">Connect</button></div>
    <p class="small mute" style="margin-top:8px">Login with Facebook se page list, followers aur category automatic sync hote hain. Manual connect sirf page URL store karta hai.</p></form></div></div></div>
    <div class="panel"><h2>Kya milega connect karne ke baad</h2>
    <p class="small">• Reels page par har script ke saath <b>direct Instagram caption + hashtags copy</b> button<br>• Audience tab mein Instagram aur Facebook followers apne aap track (<b>${esc(B.name)}</b> ke liye)<br>• Growth plan aapke handles ke public stats ke hisaab se<br>• Booking page ka link Instagram bio aur Facebook page par daalne ke liye ready</p></div>`;
  },

  async leads() {
    const rows = await bapi('/leads'), B = b();
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(T().vocab.leads)}</h1><p>Capture, score and follow up. AI writes the WhatsApp reply.</p></div></div>    <form class="panel" id="leadf"><div class="row"><input class="grow" name="name" placeholder="Name"><input class="grow" name="phone" placeholder="Phone"><input class="grow" name="email" placeholder="Email"><input class="grow" name="source" placeholder="${esc(T().ph.source)}"></div><div class="row" style="margin-top:10px"><input class="grow" name="notes" placeholder="${esc(T().ph.notes)}"><button class="btn">Add ${esc(T().vocab.lead)}</button></div></form>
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
    ${rows.length ? rows.map(c => { const s = c.script || {}; return `<div class="panel" data-cid="${c.id}"><div class="row"><h3 class="grow">${esc(c.title)}</h3><span class="pill">${esc(c.platform || '')}</span><select data-content="${c.id}" style="width:auto">${['draft', 'ready', 'scheduled', 'posted'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <p><b>Hook:</b> ${esc(s.hook)}</p>${(s.scenes || []).map((x, i) => `<div class="scene"><div><b>Scene ${i + 1} - film</b>${esc(x.visual)}</div><div><b>Voiceover</b>${esc(x.voiceover)}<br><span class="mute small">On screen: ${esc(x.caption)}</span></div></div>`).join('')}
    <p><b>CTA:</b> ${esc(s.cta)}</p><p class="small mute">${esc((s.hashtags || []).join(' '))}</p><p class="small">${esc(s.post_caption)}</p>
    <div class="row"><button class="btn sm ghost" data-act="copy" data-text="${esc([s.post_caption, (s.hashtags || []).join(' ')].filter(Boolean).join('\n\n'))}">Copy caption</button>${S.sys.voice ? `<button class="btn sm ghost" data-act="voice" data-id="${c.id}">Make voiceover</button>` : ''}${S.sys.media ? `<button class="btn sm ghost" data-act="image" data-id="${c.id}">AI cover image</button><button class="btn sm ghost" data-act="video" data-id="${c.id}" ${c.media?.video?.state === 'processing' ? 'disabled' : ''}>${c.media?.video?.state === 'processing' ? 'Video rendering...' : 'AI video clip'}</button>` : ''}<button class="btn sm danger" data-act="del" data-path="/content/${c.id}">Delete</button></div><div class="aud" id="aud${c.id}"></div>${mediaHtml(c)}</div>`; }).join('') : '<div class="panel empty">No videos yet. Generate your first three.</div>'}`;
  },

  async orders() {
    const rows = await bapi('/orders'), B = b(), lab = T().vocab.orders;
    $('#view').innerHTML = `<div class="head"><div><h1>${esc(lab)}</h1><p>Track every order or booking. Create a payment link and send it on WhatsApp.</p></div></div>
    <form class="panel" id="ordf"><div class="row"><input class="grow" name="customer_name" placeholder="Customer name"><input class="grow" name="customer_phone" placeholder="Phone"><input class="grow" name="amount" type="number" min="0" step="1" placeholder="${esc(T().ph.amount)}"></div><div class="row" style="margin-top:10px"><input class="grow" name="items" placeholder="${esc(T().ph.items)}"><button class="btn">Add</button></div></form>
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

  async autopilot() {
    const { settings, runs } = await bapi('/autopilot'), B = b();
    $('#view').innerHTML = `<div class="head"><div><h1>Autopilot</h1><p>One switch. Every connected tool works together for this business.</p></div></div>
    <div class="pulse"><h2>${settings.enabled ? 'Running daily' : 'Paused'}</h2><p>Each run: research the market → write 3 short-video scripts → score new leads and draft replies → create payment links for unpaid orders → (Mondays) plan follower growth.</p>
    <div class="row"><label class="toggle" style="color:#fff;margin:0"><input type="checkbox" id="apon" ${settings.enabled ? 'checked' : ''}> Enabled</label><span>at</span><select id="aphr" style="width:auto;color:#000">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === settings.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select><span>IST</span><button class="btn" data-act="apsave">Save</button><button class="btn" data-act="aprun">Run now</button></div></div>
    <div class="panel"><h3>Your AI team</h3><div class="row" style="margin-top:8px"><span class="pill ${S.sys.ai ? 'ok' : 'warn'}">Writing and analysis ${S.sys.ai ? 'on' : 'offline'}</span><span class="pill ${S.sys.research ? 'ok' : ''}">Research ${S.sys.research ? 'on' : 'off'}</span><span class="pill ${S.sys.voice ? 'ok' : ''}">Voiceover ${S.sys.voice ? 'on' : 'off'}</span><span class="pill ${S.sys.media ? 'ok' : ''}">Images and video ${S.sys.media ? 'on' : 'off'}</span><span class="pill ${S.sys.payments ? 'ok' : ''}">Payment links ${S.sys.payments ? 'on' : 'off'}</span></div><p class="small mute">Tools are managed by the Upness team. Anything switched off is skipped and the rest still runs.</p></div>
    <div class="panel"><h2>Run history</h2>${runs.length ? runs.map(r => `<div class="item"><div class="row"><b>${ago(r.started_at)}</b><span class="pill ${r.status === 'done' ? 'ok' : r.status === 'running' ? '' : 'warn'}">${r.status}</span></div><div class="steps">${(r.steps || []).map(s => `<div class="step"><span class="dot ${s.ok ? '' : 'bad'}"></span><div><b>${esc(s.name)}</b><br><span class="mute">${esc(s.note)}</span></div></div>`).join('')}</div></div>`).join('') : '<p class="empty">No runs yet. Press "Run now" to see it work.</p>'}</div>`;
  },

  async settings() {
    const B = b(), link = `${location.origin}/book/${B.slug}`, link2 = `${location.origin}/capture/${B.slug}`;
    $('#view').innerHTML = `<div class="head"><div><h1>Settings</h1></div></div>
    <form class="panel" id="setf"><h2>Business</h2><div class="grid g2"><div><label>Name</label><input name="name" value="${esc(B.name)}"></div><div><label>City</label><input name="city" value="${esc(B.city)}"></div><div><label>Website</label><input name="website" value="${esc(B.website)}"></div><div><label>Phone</label><input name="phone" value="${esc(B.phone)}"></div></div>
    <label>Content language</label><select name="language">${['Hinglish', 'Hindi', 'English'].map(x => `<option ${B.language === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <label>Description</label><textarea name="description" rows="3">${esc(B.description)}</textarea>
    <div class="row" style="margin-top:12px"><button class="btn">Save</button><button type="button" class="btn ghost" data-act="reanalyze">Re-analyze with AI</button></div></form>
    <form class="panel" id="pwf"><h2>Account</h2><p class="small mute">${esc(S.user.email)}</p><div class="grid g2">${S.user.google ? '' : '<div><label>Current password</label><input name="current" type="password" autocomplete="current-password"></div>'}<div><label>New password (8+ characters)</label><input name="password" type="password" minlength="8" autocomplete="new-password" required></div></div><button class="btn" style="margin-top:12px">Change password</button></form>
    <div class="panel"><h2>Booking page & lead form</h2><p class="small mute">Put these links in your Instagram bio, WhatsApp status or website. Bookings land in Appointments with automatic WhatsApp confirmation; form submissions land in Leads.</p>
    <div class="row" style="margin-top:8px"><input class="grow" readonly value="${esc(link)}"><span class="pill">booking</span><button class="btn ghost" data-act="copy" data-text="${esc(link)}">Copy</button></div>
    <div class="row" style="margin-top:8px"><input class="grow" readonly value="${esc(link2)}"><span class="pill">lead form</span><button class="btn ghost" data-act="copy" data-text="${esc(link2)}">Copy</button></div></div>
    <div class="panel"><h2>Danger zone</h2><button class="btn danger" data-act="delbiz">Delete this business and all its data</button></div>`;
  }
};

function planHtml(d) {
  return `<p><b>Goal:</b> ${esc(d.goal)}</p><div class="grid g2">${(d.days || []).map(x => `<div><h3>${esc(x.day)}</h3>${list(x.tasks)}</div>`).join('')}</div><h3>Engagement rules</h3>${list(d.engagement_rules)}<p class="small"><b>Reviews:</b> ${esc(d.review_plan)}</p>`;
}

// ---------- appointment helpers ----------
const apptStatus = { booked: '', confirmed: 'ok', completed: 'ok', cancelled: 'bad', noshow: 'warn' };
function apptHtml(a, medical) {
  return `<div class="item"><div class="row"><div class="grow"><b>${esc(a.customer_name)}</b> <span class="mute small">${esc(a.customer_phone)} · ${esc(dayIST(a.starts_at))} ${esc(fmtIST(a.starts_at).split(', ').pop() || '')}</span></div>
  ${a.service ? `<span class="pill">${esc(a.service)}</span>` : ''}<span class="pill ${apptStatus[a.status] || ''}">${esc(a.status)}</span><span class="mute small">${esc(a.source)}</span></div>
  <div class="row" style="margin-top:8px"><select data-appt="${a.id}" style="width:auto">${['booked', 'confirmed', 'completed', 'cancelled', 'noshow'].map(s => `<option ${a.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
  <button class="btn sm ghost" data-act="apnotify" data-id="${a.id}">Send WhatsApp</button><button class="btn sm danger" data-act="del" data-path="/appointments/${a.id}">Delete</button></div></div>`;
}
async function loadSlotsInto(sel, date) {
  const el = $(sel); if (!el) return;
  if (!date) date = todayISO();
  try {
    const d = await bapi(`/appointments/slots?date=${encodeURIComponent(date)}`);
    el.innerHTML = d.slots.map(s => `<option value="${s.slot}" ${s.taken ? 'disabled' : ''}>${s.slot}${s.taken ? ' (booked)' : ''}</option>`).join('') || '<option value="">No slots</option>';
  } catch { el.innerHTML = '<option value="">Pick date</option>'; }
}

// ---------- events ----------
const KB = n => Number(n || 0) > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(Number(n || 0) / 1024) + ' KB';
function mediaHtml(c) {
  const m = c.media || {}, v = m.video;
  let html = '';
  // render progress (live): scene images -> voiceover -> video compose
  if (v?.state === 'processing') {
    const total = v.total || (v.scenes || []).length || 1, done = v.done || 0;
    const pct = v.step === 'compose' ? 92 : v.step === 'voice' ? 78 : Math.min(70, Math.round(done / total * 70) + (v.rendered ? 6 : 0));
    const steps = [['images', `Images ${done}/${total}`], ['voice', 'Voiceover'], ['compose', 'Video ban rahi hai']];
    html += `<div class="vrender" id="vprog-${c.id}"><div class="vrow"><b>🎬 Video render ho rahi hai…</b><span class="mute small">${pct}%</span></div>
    <div class="vbar"><div style="width:${pct}%"></div></div>
    <div class="vrow">${steps.map(([k, l]) => `<span class="vstep ${v.step === k ? 'on' : (steps.findIndex(s => s[0] === v.step) > steps.findIndex(s => s[0] === k) ? 'done' : '')}">${l}</span>`).join('')}</div>
    <p class="small mute" style="margin:6px 0 0">Scene images ban rahe hain, phir voiceover judta hai aur ffmpeg se vertical MP4 compile hoti hai. 1-4 minute lag sakte hain — page khula chhod dijiye.</p></div>`;
  }
  // finished video preview + download
  if (v?.state === 'ready' && v.url) {
    html += `<div class="vrender" style="background:var(--tint);border-color:var(--blue)">
    <div class="vrow" style="justify-content:space-between"><b>✅ Video ready</b><span class="mute small">${v.size ? KB(v.size) : ''} · vertical MP4</span></div>
    <video controls playsinline preload="metadata" src="${esc(v.url)}"></video>
    <div class="vrow" style="margin-top:8px"><a class="btn sm" style="text-decoration:none" download="reel-${c.id}.mp4" href="${esc(v.url)}">⬇ Download video</a><button class="btn sm ghost" data-act="copy" data-text="${esc(location.origin + v.url)}">Copy link</button></div></div>`;
  }
  if (v?.state === 'failed') html += `<div class="vrender" style="border-color:var(--rose)"><b>⚠️ Video failed:</b> <span class="small">${esc(v.error)}</span></div>`;
  html += `<div class="media">${(m.images || []).map(i => `<a href="${esc(i.url)}" target="_blank" rel="noopener" title="Scene ${i.scene != null ? i.scene + 1 : ''} image"><img src="${esc(i.url)}" alt="AI image" loading="lazy"></a>`).join('')}</div>`;
  return html;
}
let pollT = null;
function pollVideos(rows) {
  clearTimeout(pollT);
  pollT = setTimeout(async () => {
    if (S.tab !== 'marketing') return;
    let refresh = false;
    for (const c of rows.filter(x => x.media?.video?.state === 'processing')) {
      try {
        const n = await bapi(`/content/${c.id}/video/status`);
        const v = n.media?.video;
        if (v?.state !== 'processing') { refresh = true; continue; } // ready/failed -> rerender view
        // live-progress: patch the progress box in place, no full re-render (keeps scroll position)
        const box = document.getElementById('vprog-' + c.id);
        if (box && n.media) {
          const m2 = { ...c, media: n.media };
          const tmp = document.createElement('div'); tmp.innerHTML = mediaHtml(m2).split('<div class="media"')[0];
          const fresh = tmp.firstElementChild;
          if (fresh && (fresh.querySelector('.vbar>div')?.style.width !== box.querySelector('.vbar>div')?.style.width)) box.replaceWith(fresh);
          // new scene image arrived -> append silently
          const imgs = n.media.images || [], have = document.querySelectorAll(`.panel [data-cid="${c.id}"] .media img`).length;
          if (imgs.length && imgs.length !== have) refresh = true;
        } else if (!box) refresh = true; // progress box missing (submit happened elsewhere) -> rerender
      } catch { }
    }
    if (refresh) views.marketing(); else pollVideos(rows);
  }, 5000);
}
const acts = {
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
  async video(el) { await busy(el, async () => { await bapi(`/content/${el.dataset.id}/video`, { method: 'POST' }); toast('Video render shuru — progress neeche dikhega. 1-4 minute lag sakte hain.'); views.marketing(); }); },
  async igrefresh(el) { await busy(el, async () => { await bapi('/instagram/refresh', { method: 'POST' }); toast('Instagram stats refreshed'); views.instagram(); }); },
  async igdisconnect(el) { if (!confirm('Disconnect this Instagram account?')) return; await busy(el, async () => { await bapi('/instagram', { method: 'DELETE' }); toast('Instagram disconnected'); views.instagram(); }); },
  async fbrefresh(el) { await busy(el, async () => { await bapi('/facebook/refresh', { method: 'POST' }); toast('Facebook stats refreshed'); views.instagram(); }); },
  async fbdisconnect(el) { if (!confirm('Disconnect this Facebook page?')) return; await busy(el, async () => { await bapi('/facebook', { method: 'DELETE' }); toast('Facebook disconnected'); views.instagram(); }); },
  async paylink(el) { await busy(el, async () => { await bapi(`/orders/${el.dataset.id}/paylink`, { method: 'POST' }); toast('Payment link ready'); views.orders(); }); },
  async paid(el) { await busy(el, async () => { await bapi(`/orders/${el.dataset.id}`, { method: 'PATCH', body: { payment_status: 'paid' } }); views.orders(); }); },
  async plan(el) { await busy(el, async () => { await bapi('/audience/plan', { method: 'POST' }); views.audience(); }); },
  async apsave(el) { await busy(el, async () => { const B = await bapi('', { method: 'PUT', body: { autopilot: { enabled: $('#apon').checked, hour: $('#aphr').value } } }); upd(B); toast('Autopilot saved'); views.autopilot(); }); },
  async aprun(el) { await busy(el, async () => { await bapi('/autopilot/run', { method: 'POST' }); toast('Autopilot run finished'); views.autopilot(); }); },
  async apnotify(el) { await busy(el, async () => { await bapi(`/appointments/${el.dataset.id}/notify`, { method: 'POST', body: { kind: 'confirm' } }); toast('WhatsApp message sent'); }); },
  async rxwa(el) { await busy(el, async () => { await bapi(`/prescriptions/${el.dataset.id}/whatsapp`, { method: 'POST' }); toast('Prescription sent on WhatsApp'); }); },
  async pin(el) { await busy(el, async () => { await bapi(`/notes/${el.dataset.id}`, { method: 'PATCH', body: { pinned: el.dataset.v === '1' } }); views.notes(); }); },
  async wasave(el) {
    const f = $('#waf'); if (!f) return;
    await busy(el, async () => {
      const body = { provider: f.provider.value };
      for (const k of ['app_id', 'app_secret', 'phone_number_id', 'token', 'third_party_url', 'third_party_key']) if (f[k]?.value.trim()) body[k] = f[k].value.trim();
      await bapi('/whatsapp', { method: 'PUT', body });
      toast('WhatsApp settings saved'); views.whatsapp();
    });
  },
  async waverify(el) {
    const f = $('#waf'); if (!f) return;
    await busy(el, async () => {
      const body = { provider: f.provider.value };
      for (const k of ['app_id', 'app_secret', 'phone_number_id', 'token', 'third_party_url', 'third_party_key']) if (f[k]?.value.trim()) body[k] = f[k].value.trim();
      await bapi('/whatsapp', { method: 'PUT', body });
      const r = await bapi('/whatsapp/verify', { method: 'POST' });
      toast(r.note || 'Verified'); views.whatsapp();
    });
  },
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
  else if (t.dataset.appt) busy(null, async () => { await bapi(`/appointments/${t.dataset.appt}`, { method: 'PATCH', body: { status: t.value } }); if (S.tab === 'bookings') views.bookings(); });
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, id = f.id;
  if (id === 'igf') { await busy(f.querySelector('button'), async () => { await bapi('/instagram', { method: 'POST', body: { username: f.username.value } }); toast('Instagram connected'); views.instagram(); }); return; }
  if (id === 'fbf') { await busy(f.querySelector('button'), async () => { await bapi('/facebook', { method: 'POST', body: { page: f.page.value } }); toast('Facebook page connected'); views.instagram(); }); return; }
  const btn = f.querySelector('button:not([type=button])');
  await busy(btn, async () => {
    if (id === 'authf') { const r = await api('/auth/' + (S.mode === 'register' ? 'register' : 'login'), { method: 'POST', body: fd(f) }); S.token = r.token; localStorage.setItem('upness_t', r.token); S.user = r.user; S.list = await api('/businesses'); S.bid = S.list[0]?.id || null; S.mode = 'login'; render(); }
    else if (id === 'obf') { if (!S.ob.type) throw new Error('Pick a business type'); btn.textContent = 'AI is analyzing your business...'; const B = await api('/businesses', { method: 'POST', body: { ...fd(f), type: S.ob.type } }); S.list.push(B); S.bid = B.id; S.tab = 'overview'; S.mode = 'login'; render(); }
    else if (id === 'leadf') { await bapi('/leads', { method: 'POST', body: fd(f) }); views.leads(); }
    else if (id === 'resf') { await bapi('/research', { method: 'POST', body: fd(f) }); views.research(); }
    else if (id === 'genf') { const d = fd(f); await bapi('/content/generate', { method: 'POST', body: { idea: d.idea, count: +d.count } }); views.marketing(); }
    else if (id === 'ordf') { await bapi('/orders', { method: 'POST', body: fd(f) }); views.orders(); }
    else if (id === 'apptf') { const d = fd(f); if (!d.slot) throw new Error('Pick a slot first'); const a = await bapi('/appointments', { method: 'POST', body: d }); toast(a.id ? `Booked. WhatsApp confirmation ${'queued'}` : ''); views.bookings(); }
    else if (id === 'rxf') {
      const d = fd(f);
      const medicines = String(d.medicines || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [name, dose, ...rest] = l.split('|').map(x => x.trim()); return { name, dose, when: rest.join(' ') }; });
      await bapi('/prescriptions', { method: 'POST', body: { ...d, medicines } }); toast('Prescription saved'); views.prescriptions();
    }
    else if (id === 'notef') { await bapi('/notes', { method: 'POST', body: fd(f) }); views.notes(); }
    else if (id === 'wasendf') { await bapi('/whatsapp/send', { method: 'POST', body: fd(f) }); toast('Message sent'); views.whatsapp(); }
    else if (id === 'audf') { await bapi('/audience', { method: 'POST', body: fd(f) }); views.audience(); }
    else if (id === 'setf') { upd(await bapi('', { method: 'PUT', body: fd(f) })); toast('Saved'); render(); }
    else if (id === 'pwf') { await api('/auth/password', { method: 'POST', body: fd(f) }); f.reset(); toast('Password changed'); }
  });
});
boot();
