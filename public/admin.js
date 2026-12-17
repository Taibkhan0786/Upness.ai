// Admin panel - loaded after app.js. Exposes window.ADMIN.show() which renders
// into the main #view. Uses the shared helpers (api, esc, toast, busy, $, S)
// defined by app.js. All admin-* actions are prefixed a_ so app.js's generic
// click handler ignores them.
const A = { tab: localStorage.getItem('upness_atab') || 'dash', data: {} };
const ATABS = [['dash', '📊', 'Dashboard'], ['users', '👥', 'Users'], ['clients', '🏢', 'Clients'], ['logs', '📜', 'Logs'], ['home', '🏠', 'Homepage'], ['ai', '🤖', 'AI & APIs']];

const AV = {
  async dash() {
    const d = await api('/admin/stats');
    const max = Math.max(1, ...d.series.map(x => Math.max(+x.users, +x.leads)));
    const bars = d.series.map((x, i) => {
      const bw = 34, gap = 6, x0 = 6 + i * (bw + gap);
      const uh = (+x.users / max) * 120, lh = (+x.leads / max) * 120;
      return `<g><title>${x.day}: ${x.users} signups, ${x.leads} leads</title>
      <rect x="${x0}" y="${140 - uh}" width="${bw / 2 - 1}" height="${Math.max(uh, 1)}" rx="2" fill="#2d5bff"></rect>
      <rect x="${x0 + bw / 2}" y="${140 - lh}" width="${bw / 2 - 1}" height="${Math.max(lh, 1)}" rx="2" fill="#f5a524"></rect></g>`;
    }).join('');
    const st = (n, l, cls = '') => `<div class="stat"><b class="${cls}">${n}</b><span>${l}</span></div>`;
    const p = d.providers;
    $('#aview').innerHTML = `<div class="head"><div><h1>Admin · Site monitoring</h1><p>${esc(S.cfg?.siteName || 'Upness.ai')} ka poora backend ek jagah - users, clients, logs aur AI.</p></div></div>
    <div class="grid g4">
    ${st(d.users.total, `users (${d.users.admins} admin)`)}${st(d.users.new24, 'signups · 24h', 'ok')}${st(d.businesses.total, `businesses (${d.businesses.auto} autopilot)`)}${st(d.leads.total, `leads (${d.leads.d24} today)`)}
    ${st(inr(d.orders.revenue), `paid revenue (${d.orders.total} orders)`)}${st(d.content, 'video scripts')}${st(d.research, 'research reports')}${st(d.ai.d24, `AI calls · 24h (${d.ai.ok24} ok)`)}</div>
    <div class="panel"><h2>Last 14 days</h2>
    <svg viewBox="0 0 560 150" style="width:100%;height:auto" role="img" aria-label="Signups and leads per day">
    ${bars}<line x1="0" y1="140" x2="560" y2="140" stroke="#dde3ea"></line></svg>
    <div class="row small mute"><span>▰</span> new users &nbsp; <span style="color:#f5a524">▰</span> new leads</div></div>
    <div class="grid g2"><div class="panel"><h3>Connected providers</h3><div class="row" style="margin-top:8px">
    <span class="pill ${p.ai ? 'ok' : 'warn'}">AI brain ${p.ai ? 'on' : 'off'}</span><span class="pill ${p.google ? 'ok' : 'warn'}">Google OAuth ${p.google ? 'on' : 'off'}</span><span class="pill ${p.search ? 'ok' : ''}">Search ${p.search ? 'on' : 'off'}</span><span class="pill ${p.voice ? 'ok' : ''}">Voice ${p.voice ? 'on' : 'off'}</span><span class="pill ${p.image ? 'ok' : ''}">Images ${p.image ? 'on' : 'off'}</span><span class="pill ${p.payments ? 'ok' : ''}">Payments ${p.payments ? 'on' : 'off'}</span></div>
    <p class="small mute">Configure keys in <a href="#" data-atab="ai">AI &amp; APIs</a>.</p></div>
    <div class="panel"><h3>System</h3><ul class="clean small">
    <li>Uptime: ${Math.floor(d.system.uptime / 3600)}h ${Math.floor((d.system.uptime % 3600) / 60)}m</li><li>Memory: ${d.system.rss} MB RSS</li><li>Node ${esc(d.system.node)} · DB ${d.system.dbMs} ms</li>
    <li>Autopilot runs 24h: ${d.runs.d24 || 0}${d.runs.last ? ' · last ' + ago(d.runs.last) : ''}</li></ul></div></div>
    <div class="panel"><div class="row"><h2 class="grow">Recent activity</h2><button class="btn sm ghost" data-atab="logs">All logs</button></div>
    ${d.recent.length ? `<table class="tbl"><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>IP</th></tr>${d.recent.map(r => `<tr><td class="small">${ago(r.created_at)}</td><td>${esc(r.email || r.actor || '-')}</td><td><span class="pill">${esc(r.action)}</span></td><td class="small mute">${esc(JSON.stringify(r.details || {}).slice(0, 80))}</td><td class="small mute">${esc(r.ip || '')}</td></tr>`).join('')}</table>` : '<p class="empty">No activity yet.</p>'}</div>`;
  },

  async users() {
    const rows = await api('/admin/users');
    $('#aview').innerHTML = `<div class="head"><div><h1>Users</h1><p>${rows.length} registered accounts. Admins ko promote/demote karein, suspend karein ya delete karein.</p></div></div>
    <div class="panel"><table class="tbl"><tr><th>User</th><th>Role</th><th>Login</th><th>Businesses</th><th>Joined</th><th>Status</th><th>Actions</th></tr>
    ${rows.map(u => `<tr><td><b>${esc(u.email)}</b><br><span class="small mute">${esc(u.name || '')} · ${esc(u.provider)}</span></td>
    <td>${u.role === 'admin' ? '<span class="pill ok">admin</span>' : '<span class="pill">user</span>'}</td>
    <td class="small">${u.last_login ? ago(u.last_login) : '-'}</td><td>${u.businesses}</td><td class="small">${ago(u.created_at)}</td>
    <td>${u.active ? '<span class="pill ok">active</span>' : '<span class="pill bad">suspended</span>'}</td>
    <td class="small"><button class="btn sm ghost" data-act="a_urole" data-id="${u.id}" data-role="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
    <button class="btn sm ghost" data-act="a_uact" data-id="${u.id}" data-active="${u.active ? 'false' : 'true'}">${u.active ? 'Suspend' : 'Activate'}</button>
    <button class="btn sm danger" data-act="a_udel" data-id="${u.id}">Delete</button></td></tr>`).join('')}</table></div>`;
  },

  async clients() {
    const rows = await api('/admin/businesses');
    $('#aview').innerHTML = `<div class="head"><div><h1>Clients &amp; businesses</h1><p>Har client business, uske owner aur activity - admin yahin se backend handle karta hai.</p></div></div>
    <div class="panel"><table class="tbl"><tr><th>Business</th><th>Owner</th><th>Type · City</th><th>Leads</th><th>Orders</th><th>Revenue</th><th>Autopilot</th><th>Actions</th></tr>
    ${rows.map(b => `<tr><td><b>${esc(b.name)}</b><br><span class="small mute">/${esc(b.slug)}</span></td><td class="small">${esc(b.owner)}</td><td class="small">${esc(b.type)}${b.city ? ' · ' + esc(b.city) : ''}</td>
    <td>${b.leads}</td><td>${b.orders}</td><td>${inr(b.revenue)}</td><td>${b.autopilot?.enabled ? '<span class="pill ok">on</span>' : '<span class="pill">off</span>'}</td>
    <td class="small"><button class="btn sm ghost" data-act="a_aprun" data-id="${b.id}">Run agent</button> <button class="btn sm danger" data-act="a_bdel" data-id="${b.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">No businesses yet.</td></tr>'}</table></div>`;
  },

  async logs() {
    const f = A.f || {};
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const rows = await api('/admin/logs' + (qs ? '?' + qs : ''));
    $('#aview').innerHTML = `<div class="head"><div><h1>Activity logs</h1><p>User + client + AI agent ki har important activity.</p></div></div>
    <form class="panel row" id="logf"><select name="action" class="grow" style="max-width:220px">
    <option value="">All actions</option>
    ${['login', 'register', 'google_login', 'business_create', 'business_update', 'business_delete', 'lead_add', 'order_add', 'research_run', 'content_generate', 'cover_generate', 'autopilot_run', 'admin_'].map(a => `<option value="${a}" ${f.action === a ? 'selected' : ''}>${a}</option>`).join('')}</select>
    <input class="grow" name="email" placeholder="Filter by user email" value="${esc(f.email || '')}"><button class="btn">Apply</button><button type="button" class="btn ghost" data-act="a_lclear">Clear</button></form>
    <div class="panel">${rows.length ? `<table class="tbl"><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>IP</th></tr>
    ${rows.map(r => `<tr><td class="small">${ago(r.created_at)}</td><td class="small">${esc(r.email || r.actor || 'system')}</td><td><span class="pill">${esc(r.action)}</span></td><td class="small mute">${esc(JSON.stringify(r.details || {}).slice(0, 120))}</td><td class="small mute">${esc(r.ip || '')}</td></tr>`).join('')}</table>` : '<p class="empty">No logs match.</p>'}</div>`;
  },

  async home() {
    const h = await api('/admin/homepage');
    A.data.home = h;
    const inp = (n, v, ph = '') => `<input name="${n}" value="${esc(v ?? '')}" placeholder="${esc(ph)}">`;
    const fe = (h.features || []).concat(Array(6).fill({})).slice(0, 6);
    const st = (h.stats || []).concat(Array(4).fill({})).slice(0, 4);
    const hw = (h.how || []).concat(Array(3).fill({})).slice(0, 3);
    const pr = (h.pricing || []).concat(Array(3).fill({})).slice(0, 3);
    const tm = (h.testimonials || []).concat(Array(3).fill({})).slice(0, 3);
    const fq = (h.faq || []).concat(Array(5).fill({})).slice(0, 5);
    $('#aview').innerHTML = `<div class="head"><div><h1>Homepage customizer</h1><p>SEO-friendly landing page ka poora content yahan se edit karein - code chhue bina.</p></div>
    <div class="row"><a class="btn ghost sm" href="/" target="_blank" rel="noopener">Open homepage ↗</a></div></div>
    <form id="hpf">
    <div class="panel"><h2>Brand &amp; hero</h2><div class="grid g2">
    <div><label>Site name</label>${inp('siteName', h.siteName)}</div><div><label>Tagline</label>${inp('tagline', h.tagline)}</div>
    <div><label>Logo text (first part)</label>${inp('brand', h.brand, 'upness')}</div><div><label>Logo accent</label>${inp('brandAccent', h.brandAccent, '.ai')}</div></div>
    <label>Hero title (H1)</label>${inp('heroTitle', h.heroTitle)}
    <label>Hero subtitle</label><textarea name="heroSub" rows="2">${esc(h.heroSub)}</textarea>
    <div class="grid g2"><div><label>Primary button text</label>${inp('ctaPrimary', h.ctaPrimary)}</div><div><label>Secondary button text</label>${inp('ctaSecondary', h.ctaSecondary)}</div></div></div>

    <div class="panel"><h2>Stats strip</h2><div class="grid g4">${st.map((s, i) => `<div><label>Stat ${i + 1}</label>${inp(`s${i}_n`, s.n, '15+')}${inp(`s${i}_label`, s.label, 'business types')}</div>`).join('')}</div></div>

    <div class="panel"><h2>Features</h2>${fe.map((f2, i) => `<div class="row" style="margin-bottom:8px"><input style="max-width:60px" name="f${i}_icon" value="${esc(f2.icon || '')}" placeholder="🧠"><input class="grow" name="f${i}_title" value="${esc(f2.title || '')}" placeholder="Feature title"><input class="grow" name="f${i}_text" value="${esc(f2.text || '')}" placeholder="Feature text"></div>`).join('')}</div>

    <div class="panel"><h2>How it works</h2>${hw.map((x, i) => `<div class="row" style="margin-bottom:8px"><input class="grow" name="h${i}_title" value="${esc(x.title || '')}" placeholder="Step title"><input class="grow" name="h${i}_text" value="${esc(x.text || '')}" placeholder="Step text"></div>`).join('')}</div>

    <div class="panel"><h2>Pricing plans</h2>${pr.map((x, i) => `<div style="border-top:1px solid var(--line);padding-top:10px;margin-bottom:10px"><div class="row">
    <input class="grow" name="p${i}_name" value="${esc(x.name || '')}" placeholder="Plan name"><input style="max-width:110px" name="p${i}_price" value="${esc(x.price || '')}" placeholder="₹999"><input style="max-width:110px" name="p${i}_period" value="${esc(x.period || '')}" placeholder="/month"><input style="max-width:110px" name="p${i}_badge" value="${esc(x.badge || '')}" placeholder="badge"></div>
    <label>Features (one per line)</label><textarea name="p${i}_features" rows="2">${esc((x.features || []).join('\n'))}</textarea></div>`).join('')}</div>

    <div class="panel"><h2>Testimonials</h2>${tm.map((x, i) => `<div style="margin-bottom:8px"><div class="row"><input style="max-width:180px" name="t${i}_name" value="${esc(x.name || '')}" placeholder="Name"><input style="max-width:220px" name="t${i}_role" value="${esc(x.role || '')}" placeholder="Business, City"></div><textarea name="t${i}_text" rows="2" placeholder="Quote">${esc(x.text || '')}</textarea></div>`).join('')}</div>

    <div class="panel"><h2>FAQ (SEO rich-results ke liye)</h2>${fq.map((x, i) => `<div style="margin-bottom:8px"><input class="grow" name="q${i}_q" value="${esc(x.q || '')}" placeholder="Question"><textarea name="q${i}_a" rows="2" placeholder="Answer">${esc(x.a || '')}</textarea></div>`).join('')}</div>

    <div class="panel"><h2>SEO</h2><div class="grid g2">
    <div><label>Meta title</label>${inp('seo_title', h.seo?.title)}</div><div><label>Meta description</label>${inp('seo_description', h.seo?.description)}</div>
    <div><label>Keywords</label>${inp('seo_keywords', h.seo?.keywords)}</div><div><label>Canonical URL</label>${inp('seo_canonical', h.seo?.canonical, 'https://yoursite.com')}</div>
    <div><label>OG image URL</label>${inp('seo_ogImage', h.seo?.ogImage)}</div><div><label>Google site verification</label>${inp('seo_verification', h.seo?.verification)}</div></div>
    <label>Footer text</label>${inp('footerText', h.footerText)}</div>
    <div class="row"><button class="btn">Save homepage</button><button type="button" class="btn ghost" data-act="a_hpreset">Reset to default</button></div></form>`;
  },

  async ai() {
    const [keys, routing, usage] = await Promise.all([api('/admin/keys'), api('/admin/routing'), api('/admin/usage')]);
    A.data.keys = keys;
    const kf = (n, label, hint = '', type = 'password') => `<div><label>${label} ${keys[n] ? '<span class="pill ok">set</span>' : ''}</label><input name="${n}" type="${type}" placeholder="${keys[n] ? esc(keys[n]) : esc(hint)}" autocomplete="off"></div>`;
    const sec = { analyze: 'Business analysis', research: 'Market research', scripts: 'Video scripts', leads: 'Lead scoring', growth: 'Growth plan' };
    $('#aview').innerHTML = `<div class="head"><div><h1>AI &amp; API credentials</h1><p>Sabhi keys yahin admin dashboard se manage hoti hain - users ki side se koi key nahi jati. Keys encrypt hokar save hoti hain.</p></div></div>

    <form class="panel" id="keysf"><h2>API keys</h2><div class="grid g2">
    ${kf('openrouter_key', 'OpenRouter API key', 'sk-or-v1-...')}
    ${kf('gemini_key', 'Google Gemini API key (research)', 'AIza...')}
    ${kf('elevenlabs_key', 'ElevenLabs API key (voice)', 'sk_...')}
    <div><label>ElevenLabs voice ID</label><input name="elevenlabs_voice" value="${esc(keys.elevenlabs_voice || '')}" placeholder="21m00Tcm4TlvDq8ikWAM"></div>
    ${kf('fal_key', 'fal.ai API key (images)', 'key_id:key_secret')}
    <div><label>fal.ai model</label><input name="fal_model" value="${esc(keys.fal_model || '')}" placeholder="fal-ai/flux/schnell"></div>
    ${kf('serper_key', 'Serper.dev key (Google search)')}
    ${kf('razorpay_key_id', 'Razorpay key id', '', 'text')}
    ${kf('razorpay_key_secret', 'Razorpay key secret')}
    ${kf('google_client_id', 'Google OAuth 2.0 client id', '1234-abc.apps.googleusercontent.com', 'text')}
    ${kf('google_client_secret', 'Google OAuth 2.0 client secret')}
    ${kf('anthropic_key', 'Anthropic API key (optional)', 'sk-ant-...')}
    <div><label>Anthropic model (optional)</label><input name="anthropic_model" value="${esc(keys.anthropic_model || '')}" placeholder="claude-sonnet-4-5"></div></div>
    <p class="small mute">Empty field = purani key waise hi rahegi. Naya value daalne par replace ho jayega.</p>
    <button class="btn">Save keys</button></form>

    <div class="panel"><h2>Test connections</h2><div class="row" style="margin-top:8px">
    ${['openrouter', 'gemini', 'elevenlabs', 'fal', 'serper', 'razorpay', 'google'].map(p => `<button class="btn sm ghost" data-act="a_test" data-p="${p}">Test ${p}</button>`).join('')}</div>
    <div id="testout" class="small" style="margin-top:8px"></div></div>

    <form class="panel" id="routf"><h2>AI model routing</h2><p class="small mute">Har section ka apna provider + model. OpenRouter par aap koi bhi model laga sakte hain (e.g. anthropic/claude-sonnet-4.5, google/gemini-2.5-flash, openai/gpt-4o-mini, meta-llama/llama-3.3-70b-instruct). "auto" = system khud best provider chunta hai.</p>
    <table class="tbl"><tr><th>Section</th><th>Provider</th><th>Model (blank = default)</th></tr>
    ${Object.entries(sec).map(([k, label]) => `<tr><td>${label}</td>
    <td><select name="r_${k}" style="width:auto">${['auto', 'openrouter', 'gemini', 'anthropic'].map(p => `<option value="${p}" ${routing.sections[k]?.provider === p ? 'selected' : ''}>${p}</option>`).join('')}</select></td>
    <td><input name="m_${k}" value="${esc(routing.sections[k]?.model || '')}" placeholder="${k === 'analyze' ? 'anthropic/claude-sonnet-4.5' : k === 'research' ? 'gemini-2.5-flash' : 'google/gemini-2.5-flash'}"></td></tr>`).join('')}</table>
    <button class="btn" style="margin-top:12px">Save routing</button></form>

    <div class="panel"><h2>AI usage</h2>${usage.bySection.length ? `<table class="tbl"><tr><th>Section</th><th>Provider</th><th>Calls</th><th>OK</th><th>Avg ms</th></tr>
    ${usage.bySection.map(u => `<tr><td>${esc(u.section)}</td><td>${esc(u.provider)}</td><td>${u.calls}</td><td>${u.ok}</td><td>${u.avg_ms}</td></tr>`).join('')}</table>` : '<p class="empty">No AI calls yet.</p>'}
    ${usage.recent.length ? `<h3 style="margin-top:14px">Recent calls</h3><table class="tbl"><tr><th>When</th><th>User</th><th>Section</th><th>Provider · Model</th><th>Result</th></tr>
    ${usage.recent.slice(0, 15).map(u => `<tr><td class="small">${ago(u.created_at)}</td><td class="small">${esc(u.email || '-')}</td><td>${esc(u.section)}</td><td class="small">${esc(u.provider)} · ${esc(u.model || '')}</td><td>${u.ok ? '<span class="pill ok">' + u.ms + 'ms</span>' : '<span class="pill bad" title="' + esc(u.error || '') + '">fail</span>'}</td></tr>`).join('')}</table>` : ''}</div>`;
  }
};

window.ADMIN = {
  show() {
    const main = document.querySelector('main');
    if (!main) return;
    $('#view').innerHTML = `<div class="atabs">${ATABS.map(([k, i, l]) => `<button data-atab="${k}" class="${A.tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</div><div id="aview"><p class="empty">Loading…</p></div>`;
    AV[A.tab]?.().catch(e => { $('#aview').innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
  }
};

// ---------- admin-only delegated events ----------
const aActs = {
  async a_urole(el) {
    await busy(el, async () => {
      await api(`/admin/users/${el.dataset.id}`, { method: 'PATCH', body: { role: el.dataset.role } });
      toast('Role updated'); AV.users();
    });
  },
  async a_uact(el) {
    await busy(el, async () => {
      await api(`/admin/users/${el.dataset.id}`, { method: 'PATCH', body: { active: el.dataset.active === 'true' } });
      toast('Status updated'); AV.users();
    });
  },
  async a_udel(el) {
    if (!confirm('Delete this user AND all their businesses?')) return;
    await busy(el, async () => {
      await api(`/admin/users/${el.dataset.id}`, { method: 'DELETE' });
      toast('User deleted'); AV.users();
    });
  },
  async a_aprun(el) {
    await busy(el, async () => {
      const r = await api(`/admin/businesses/${el.dataset.id}/autopilot`, { method: 'POST' });
      const ok = (r.steps || []).filter(s => s.ok).length;
      toast(`Agent run: ${r.status} (${ok}/${(r.steps || []).length} steps)`);
    });
  },
  async a_bdel(el) {
    if (!confirm('Delete this business and ALL its data?')) return;
    await busy(el, async () => {
      await api(`/admin/businesses/${el.dataset.id}`, { method: 'DELETE' });
      toast('Business deleted'); AV.clients();
    });
  },
  a_lclear() { A.f = {}; AV.logs(); },
  async a_test(el) {
    const out = $('#testout');
    out.innerHTML = 'Testing ' + el.dataset.p + '…';
    await busy(el, async () => {
      const r = await api(`/admin/test/${el.dataset.p}`, { method: 'POST' });
      out.innerHTML = `<span class="pill ${r.ok ? 'ok' : 'bad'}">${r.ok ? 'OK' : 'FAIL'}</span> ${esc(r.detail)}`;
    });
  },
  async a_hpreset(el) {
    if (!confirm('Reset homepage to defaults? Custom content will be lost.')) return;
    await busy(el, async () => {
      await api('/admin/homepage/reset', { method: 'POST' });
      toast('Homepage reset'); AV.home();
    });
  }
};

document.addEventListener('click', e => {
  const tb = e.target.closest('[data-atab]');
  if (tb) { A.tab = tb.dataset.atab; localStorage.setItem('upness_atab', A.tab); window.ADMIN.show(); return; }
  const a = e.target.closest('[data-act^="a_"]');
  if (a) { const fn = aActs[a.dataset.act]; if (fn) { e.stopPropagation(); fn(a, e); } }
});

document.addEventListener('submit', async e => {
  const f = e.target;
  if (!['logf', 'hpf', 'keysf', 'routf'].includes(f.id)) return; // let app.js handle its own forms
  e.preventDefault();
  const btn = f.querySelector('button:not([type=button])');
  await busy(btn, async () => {
    const d = fd(f);
    if (f.id === 'logf') {
      A.f = { action: d.action || '', email: d.email || '' };
      AV.logs();
    } else if (f.id === 'hpf') {
      const features = [0, 1, 2, 3, 4, 5].map(i => ({ icon: d[`f${i}_icon`] || '', title: d[`f${i}_title`] || '', text: d[`f${i}_text`] || '' })).filter(x => x.title || x.text);
      const stats = [0, 1, 2, 3].map(i => ({ n: d[`s${i}_n`] || '', label: d[`s${i}_label`] || '' })).filter(x => x.n);
      const how = [0, 1, 2].map(i => ({ title: d[`h${i}_title`] || '', text: d[`h${i}_text`] || '' })).filter(x => x.title || x.text);
      const pricing = [0, 1, 2].map(i => ({ name: d[`p${i}_name`] || '', price: d[`p${i}_price`] || '', period: d[`p${i}_period`] || '', badge: d[`p${i}_badge`] || '', features: (d[`p${i}_features`] || '').split('\n').map(s => s.trim()).filter(Boolean) })).filter(x => x.name);
      const testimonials = [0, 1, 2].map(i => ({ name: d[`t${i}_name`] || '', role: d[`t${i}_role`] || '', text: d[`t${i}_text`] || '' })).filter(x => x.text);
      const faq = [0, 1, 2, 3, 4].map(i => ({ q: d[`q${i}_q`] || '', a: d[`q${i}_a`] || '' })).filter(x => x.q && x.a);
      await api('/admin/homepage', { method: 'PUT', body: { siteName: d.siteName, tagline: d.tagline, brand: d.brand, brandAccent: d.brandAccent, heroTitle: d.heroTitle, heroSub: d.heroSub, ctaPrimary: d.ctaPrimary, ctaSecondary: d.ctaSecondary, footerText: d.footerText, features, stats, how, pricing, testimonials, faq, seo: { title: d.seo_title, description: d.seo_description, keywords: d.seo_keywords, canonical: d.seo_canonical, ogImage: d.seo_ogImage, verification: d.seo_verification } } });
      toast('Homepage saved');
    } else if (f.id === 'keysf') {
      const patch = {};
      for (const [k, v] of Object.entries(d)) if (String(v).trim()) patch[k] = v.trim();
      await api('/admin/keys', { method: 'PUT', body: patch });
      S.cfg = await api('/config').catch(() => S.cfg);
      toast('Keys saved (encrypted)');
      AV.ai();
    } else if (f.id === 'routf') {
      const sections = {};
      for (const k of ['analyze', 'research', 'scripts', 'leads', 'growth']) sections[k] = { provider: d['r_' + k], model: d['m_' + k] || '' };
      await api('/admin/routing', { method: 'PUT', body: { sections } });
      toast('AI routing saved');
    }
  });
});

document.dispatchEvent(new Event('adminready'));
