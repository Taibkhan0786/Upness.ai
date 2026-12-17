// SEO-friendly, server-rendered marketing homepage. All content comes from
// admin-managed site_settings (lib/settings.js getHomepage), so the admin can
// customize every section without touching code.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const j = o => esc(JSON.stringify(o));

function renderHome(hp, origin) {
  const seo = hp.seo || {};
  const canonical = seo.canonical || origin;
  const ogImage = seo.ogImage || '';
  const orgName = hp.siteName || 'Upness.ai';

  const ld = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: orgName, url: canonical, description: seo.description || '', logo: `${canonical}/favicon.svg` },
    { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: orgName, applicationCategory: 'BusinessApplication', operatingSystem: 'Web', url: canonical, description: seo.description || '', offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' }, featureList: (hp.features || []).map(f => f.title) },
    ...(Array.isArray(hp.faq) && hp.faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: hp.faq.filter(x => x && x.q && x.a).map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) }] : [])
  ];

  const feats = (hp.features || []).filter(x => x && (x.title || x.text));
  const stats = (hp.stats || []).filter(x => x && x.n);
  const how = (hp.how || []).filter(x => x && x.title);
  const pricing = (hp.pricing || []).filter(x => x && x.name);
  const tsm = (hp.testimonials || []).filter(x => x && x.text);
  const faq = (hp.faq || []).filter(x => x && x.q && x.a);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(seo.title || orgName)}</title>
<meta name="description" content="${esc(seo.description || '')}">
${seo.keywords ? `<meta name="keywords" content="${esc(seo.keywords)}">` : ''}
<link rel="canonical" href="${esc(canonical)}">
<meta name="robots" content="index,follow">
<meta name="theme-color" content="#0f1b2d">
${seo.verification ? `<meta name="google-site-verification" content="${esc(seo.verification)}">` : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(orgName)}">
<meta property="og:title" content="${esc(seo.title || orgName)}">
<meta property="og:description" content="${esc(seo.description || '')}">
<meta property="og:url" content="${esc(canonical)}">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(seo.title || orgName)}">
<meta name="twitter:description" content="${esc(seo.description || '')}">
${ogImage ? `<meta name="twitter:image" content="${esc(ogImage)}">` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script type="application/ld+json">${j(ld)}</script>
<style>
:root{--paper:#f4f6f8;--ink:#0f1b2d;--mute:#5c6b7e;--line:#dde3ea;--blue:#2d5bff;--blue-d:#1f45d6;--gold:#f5a524}
*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;font:16px/1.6 'Instrument Sans',system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--paper)}
h1,h2,h3{font-family:'Bricolage Grotesque','Instrument Sans',system-ui,sans-serif;letter-spacing:-.01em;margin:0 0 10px;line-height:1.15}
h1{font-size:clamp(1.9rem,5vw,3.1rem)}h2{font-size:clamp(1.4rem,3.5vw,2rem)}h3{font-size:1.1rem}
p{margin:0 0 12px}a{color:var(--blue)}
.wrap{max-width:1100px;margin:0 auto;padding:0 clamp(16px,4vw,32px)}
header.site{position:sticky;top:0;background:#0f1b2de6;backdrop-filter:blur(8px);z-index:30}
header.site .wrap{display:flex;align-items:center;gap:14px;padding-top:14px;padding-bottom:14px}
.logo{font:800 22px 'Bricolage Grotesque',sans-serif;color:#fff;text-decoration:none;letter-spacing:-.02em}
.logo b{color:#7d9bff}
nav.top{display:flex;gap:18px;margin-left:auto;align-items:center}
nav.top a{color:#cfd8e6;text-decoration:none;font-size:15px}
nav.top a:hover{color:#fff}
.btn{display:inline-block;border:0;background:var(--blue);color:#fff;padding:11px 20px;border-radius:9px;font-weight:600;font-size:15px;text-decoration:none;cursor:pointer}
.btn:hover{background:var(--blue-d)}
.btn.ghost{background:transparent;color:#fff;border:1px solid #3a4d6e}
.btn.sm{padding:8px 14px;font-size:14px}
section{padding:clamp(40px,7vw,72px) 0}
.hero{background:linear-gradient(160deg,#0f1b2d 0%,#14264a 60%,#1b3a8a 100%);color:#fff}
.hero .wrap{display:grid;gap:28px;padding-top:clamp(48px,8vw,88px);padding-bottom:clamp(48px,8vw,88px)}
.hero p.sub{color:#c9d6ee;font-size:clamp(1rem,2.2vw,1.2rem);max-width:62ch}
.hero .ctas{display:flex;gap:12px;flex-wrap:wrap;margin-top:6px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:34px}
.stats div{background:#ffffff12;border:1px solid #ffffff22;border-radius:12px;padding:14px}
.stats b{font:700 24px 'Bricolage Grotesque',sans-serif;display:block}
.stats span{color:#c9d6ee;font-size:13px}
.sect-head{text-align:center;max-width:640px;margin:0 auto clamp(24px,4vw,40px)}
.sect-head p{color:var(--mute)}
.grid{display:grid;gap:16px}
.g3{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.g2{grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:22px}
.card .ico{font-size:30px;display:block;margin-bottom:8px}
.how .card{text-align:center}.how .card{border-top:3px solid var(--blue)}
.pricing .card.pop{border-color:var(--blue);box-shadow:0 10px 30px #2d5bff22;position:relative}
.badge{position:absolute;top:-12px;left:50%;transform:translateX(-50%);background:var(--gold);color:#3d2b00;font-size:12px;font-weight:700;padding:3px 12px;border-radius:99px}
.price{font:700 34px 'Bricolage Grotesque',sans-serif}
.price small{font:500 14px 'Instrument Sans',sans-serif;color:var(--mute)}
.pl{list-style:none;padding:0;margin:14px 0 0}.pl li{padding:6px 0;border-top:1px solid var(--line);font-size:15px}
.pl li::before{content:"✓";color:#12a566;font-weight:700;margin-right:8px}
.tsm .card{font-size:15px}.tsm .who{display:flex;gap:10px;align-items:center;margin-top:10px}
.avatar{width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#2d5bff,#7d9bff);display:grid;place-items:center;color:#fff;font-weight:700}
details.faq{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin-bottom:10px}
details.faq summary{font-weight:600;cursor:pointer}
details.faq p{color:var(--mute);margin:8px 0 0}
.cta-band{background:linear-gradient(120deg,#0f1b2d,#1b3a8a);color:#fff;border-radius:18px;padding:clamp(28px,5vw,48px);text-align:center}
.cta-band .btn{margin:8px 6px 0}
footer.site{background:#0f1b2d;color:#9fb0c8;padding:28px 0;font-size:14px}
footer.site .wrap{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap}
footer.site a{color:#cfd8e6}
@media(max-width:640px){nav.top a.hide-m{display:none}}
</style>
</head>
<body>
<header class="site"><div class="wrap">
<a class="logo" href="/">${esc(hp.brand || 'upness')}<b>${esc(hp.brandAccent || '.ai')}</b></a>
<nav class="top">
<a class="hide-m" href="#features">Features</a>
<a class="hide-m" href="#pricing">Pricing</a>
<a class="hide-m" href="#faq">FAQ</a>
<a class="btn ghost sm" href="/app">Log in</a>
<a class="btn sm" href="/app">${esc(hp.ctaPrimary || 'Get started')}</a>
</nav></div></header>

<main>
<section class="hero"><div class="wrap">
<h1>${esc(hp.heroTitle)}</h1>
<p class="sub">${esc(hp.heroSub)}</p>
<div class="ctas">
<a class="btn" href="/app">${esc(hp.ctaPrimary)}</a>
<a class="btn ghost" href="#how">${esc(hp.ctaSecondary)}</a>
</div>
${stats.length ? `<div class="stats">${stats.map(s => `<div><b>${esc(s.n)}</b><span>${esc(s.label || '')}</span></div>`).join('')}</div>` : ''}
</div></section>

${how.length ? `<section id="how"><div class="wrap">
<div class="sect-head"><h2>How it works</h2></div>
<div class="grid g3 how">${how.map(x => `<div class="card"><h3>${esc(x.title)}</h3><p>${esc(x.text || '')}</p></div>`).join('')}</div>
</div></section>` : ''}

${feats.length ? `<section id="features" style="background:#fff"><div class="wrap">
<div class="sect-head"><h2>Everything your business needs, on autopilot</h2><p>Ek hi dashboard - ${esc(hp.siteName)} ka AI agent roz aapke business ke liye kaam karta hai.</p></div>
<div class="grid g3">${feats.map(f => `<div class="card"><span class="ico">${esc(f.icon || '✨')}</span><h3>${esc(f.title)}</h3><p>${esc(f.text || '')}</p></div>`).join('')}</div>
</div></section>` : ''}

${pricing.length ? `<section id="pricing"><div class="wrap">
<div class="sect-head"><h2>Simple pricing</h2><p>Koi hidden charges nahi. Jitna use, utna pay.</p></div>
<div class="grid g3 pricing">${pricing.map(p => `<div class="card${p.badge ? ' pop' : ''}">${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}
<h3>${esc(p.name)}</h3><div class="price">${esc(p.price || '')} <small>${esc(p.period || '')}</small></div>
<ul class="pl">${(p.features || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
</div>`).join('')}</div>
</div></section>` : ''}

${tsm.length ? `<section style="background:#fff"><div class="wrap">
<div class="sect-head"><h2>Business owners ki Zubani</h2></div>
<div class="grid g3 tsm">${tsm.map(t => `<div class="card">“${esc(t.text)}”<div class="who"><span class="avatar">${esc((t.name || '?').slice(0, 1))}</span><div><b>${esc(t.name || '')}</b><br><span class="small" style="color:var(--mute)">${esc(t.role || '')}</span></div></div></div>`).join('')}</div>
</div></section>` : ''}

${faq.length ? `<section id="faq"><div class="wrap" style="max-width:760px">
<div class="sect-head"><h2>Frequently asked questions</h2></div>
${faq.map(x => `<details class="faq"><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('')}
</div></section>` : ''}

<section><div class="wrap"><div class="cta-band">
<h2 style="color:#fff">Ready to put your business on autopilot?</h2>
<p style="color:#c9d6ee">2 minute me setup. Google account se signup karein aur AI agent turant kaam shuru karega.</p>
<a class="btn" href="/app">${esc(hp.ctaPrimary)}</a>
<a class="btn ghost" href="/app">Open dashboard</a>
</div></div></section>
</main>

<footer class="site"><div class="wrap">
<div>© ${new Date().getFullYear()} ${esc(orgName)} · ${esc(hp.footerText || '')}</div>
<div><a href="/app">Dashboard</a> · <a href="/healthz">Status</a> · <a href="/admin/login">Admin</a></div>
</div></footer>
</body></html>`;
}

module.exports = { renderHome };
