// Public homepage, rendered from admin-editable content (settings.home).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(c, pub = {}) {
  const accent = /^#[0-9a-fA-F]{6}$/.test(c.accent) ? c.accent : '#2d5bff';
  const banner = pub.announcement ? `<div class="ann">${esc(pub.announcement)}</div>` : '';
  const sec = (id, title, body) => body ? `<section id="${id}"><h2>${esc(title)}</h2>${body}</section>` : '';
  const feats = (c.features || []).map(f => `<div class="card"><div class="ic">${esc(f.icon)}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div>`).join('');
  const steps = (c.steps || []).map((s, i) => `<div class="step"><b>${i + 1}</b><div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div></div>`).join('');
  const types = (c.types || []).map(t => `<span class="chip">${esc(t)}</span>`).join('');
  const price = c.pricing_show ? (c.pricing || []).map(p => `<div class="card plan ${p.highlight ? 'hi' : ''}"><h3>${esc(p.name)}</h3><div class="pr">${esc(p.price)}</div><p class="mu">${esc(p.note)}</p><ul>${(p.features || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul><a class="btn ${p.highlight ? '' : 'ghost'}" href="/app">${esc(c.cta_text)}</a></div>`).join('') : '';
  const faq = (c.faq || []).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.seo_title)}</title><meta name="description" content="${esc(c.seo_description)}">
<meta property="og:title" content="${esc(c.seo_title)}"><meta property="og:description" content="${esc(c.seo_description)}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;700;800&family=Instrument+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--a:${accent};--ink:#0f1b2d;--mu:#5c6b7e;--line:#dde3ea;--paper:#f4f6f8;--h:'Bricolage Grotesque',system-ui,sans-serif;--b:'Instrument Sans',system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 var(--b);color:var(--ink);background:#fff}
h1,h2,h3{font-family:var(--h);margin:0;letter-spacing:-.02em}a{color:inherit}
.ann{background:var(--ink);color:#fff;text-align:center;padding:8px 14px;font-size:14px}
nav{display:flex;align-items:center;justify-content:space-between;padding:16px clamp(16px,5vw,56px);position:sticky;top:0;background:#fffe;backdrop-filter:blur(8px);z-index:5;border-bottom:1px solid var(--line)}
.logo{font:800 22px var(--h);letter-spacing:-.02em;text-decoration:none}.logo b{color:var(--a)}
nav .r{display:flex;gap:10px;align-items:center}nav .l{display:flex;gap:22px;font-size:15px}nav .l a{text-decoration:none;color:var(--mu)}
.btn{display:inline-block;background:var(--a);color:#fff;padding:11px 20px;border-radius:9px;font-weight:600;text-decoration:none;border:1.5px solid var(--a)}
.btn.ghost{background:transparent;color:var(--ink);border-color:var(--line)}
.hero{padding:clamp(48px,9vw,110px) clamp(16px,5vw,56px) 56px;max-width:1100px;margin:0 auto}
.hero h1{font-size:clamp(38px,7vw,76px);line-height:1.02;max-width:14ch}
.hero p{font-size:clamp(17px,2vw,20px);color:var(--mu);max-width:58ch;margin:20px 0 28px}
.hero .row{display:flex;gap:12px;flex-wrap:wrap}
section{padding:56px clamp(16px,5vw,56px);max-width:1100px;margin:0 auto}
section h2{font-size:clamp(26px,4vw,38px);margin-bottom:26px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(250px,1fr))}
.card{border:1px solid var(--line);border-radius:14px;padding:22px;background:#fff}
.card h3{font-size:18px;margin:6px 0}.card p{margin:0;color:var(--mu);font-size:15px}.ic{font-size:28px}
.step{display:flex;gap:16px;padding:16px 0;border-top:1px solid var(--line)}.step b{font:800 28px var(--h);color:var(--a);min-width:34px}
.step p{margin:4px 0 0;color:var(--mu)}
.chips{display:flex;flex-wrap:wrap;gap:10px}.chip{padding:9px 16px;border-radius:99px;background:var(--paper);font-weight:500}
.plan.hi{border:2px solid var(--a)}.plan ul{padding-left:18px;margin:12px 0 18px;color:var(--mu)}.pr{font:700 30px var(--h);margin-top:6px}.mu{color:var(--mu)}
details{border-top:1px solid var(--line);padding:14px 0}summary{cursor:pointer;font-weight:600}details p{color:var(--mu);margin:8px 0 0}
.cta{background:var(--ink);color:#fff;border-radius:20px;margin:30px auto;max-width:1100px;padding:44px clamp(20px,5vw,56px);text-align:center}
.cta h2{margin-bottom:14px}.cta p{color:#c9d6ee;margin:0 auto 22px;max-width:50ch}
footer{padding:30px clamp(16px,5vw,56px);color:var(--mu);font-size:14px;text-align:center}
@media(max-width:700px){nav .l{display:none}}
</style></head><body>${banner}
<nav><a class="logo" href="/">${esc(c.brand).replace(/\.ai$/i, '')}${/\.ai$/i.test(c.brand) ? '<b>.ai</b>' : ''}</a>
<div class="l"><a href="#features">Features</a><a href="#how">How it works</a>${c.pricing_show ? '<a href="#pricing">Pricing</a>' : ''}<a href="#faq">FAQ</a></div>
<div class="r"><a class="btn ghost" href="/app">Log in</a><a class="btn" href="/app?signup=1">${esc(c.cta_text)}</a></div></nav>
<div class="hero"><h1>${esc(c.hero_title)}</h1><p>${esc(c.hero_sub)}</p><div class="row"><a class="btn" href="/app?signup=1">${esc(c.cta_text)}</a><a class="btn ghost" href="#how">${esc(c.cta2_text)}</a></div></div>
${sec('features', 'What your AI team does', `<div class="grid">${feats}</div>`)}
${sec('how', c.steps_title, steps)}
${sec('types', c.types_title, `<div class="chips">${types}</div>`)}
${c.pricing_show ? sec('pricing', c.pricing_title, `<div class="grid">${price}</div>`) : ''}
${sec('faq', c.faq_title, faq)}
<div class="cta"><h2>${esc(c.tagline)}</h2><p>${esc(c.hero_sub.split('.')[0])}.</p><a class="btn" href="/app?signup=1">${esc(c.cta_text)}</a></div>
<footer>${esc(c.footer)}${c.contact_email ? ` · <a href="mailto:${esc(c.contact_email)}">${esc(c.contact_email)}</a>` : ''}</footer></body></html>`;
}
module.exports = { render, esc };
