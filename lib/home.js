// Server-rendered, SEO-friendly homepage. All copy/SEO/analytics come from the admin panel (Site settings).
const S = require('./settings');
const { esc, baseUrl } = require('./web');

const ld = o => JSON.stringify(o).replace(/</g, '\\u003c');
const origin = (req, seo) => (seo.canonical ? new URL(seo.canonical).origin : baseUrl(req));

async function renderHome(req) {
  const [g, seo, home] = await Promise.all([S.site('general'), S.site('seo'), S.site('home')]);
  const base = origin(req, seo), url = seo.canonical || base + '/';
  const title = seo.title || g.siteName;
  const jsonld = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: g.siteName, url: base, ...(seo.ogImage ? { logo: seo.ogImage } : {}), ...(g.supportEmail ? { email: g.supportEmail } : {}) },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: g.siteName, url: base },
    { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: g.siteName, applicationCategory: 'BusinessApplication', operatingSystem: 'Web', description: seo.description, url: base },
    ...(home.faqs.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: home.faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }] : [])
  ];
  const analytics = [
    g.gtmId && `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f)})(window,document,'script','dataLayer','${g.gtmId}')</script>`,
    g.gaId && `<script async src="https://www.googletagmanager.com/gtag/js?id=${g.gaId}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${g.gaId}')</script>`,
    g.metaPixelId && `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src='https://connect.facebook.net/en_US/fbevents.js';s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script');fbq('init','${g.metaPixelId}');fbq('track','PageView')</script>`
  ].filter(Boolean).join('\n');
  const gtmNoscript = g.gtmId ? `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${g.gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>` : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(seo.description)}">
${seo.keywords ? `<meta name="keywords" content="${esc(seo.keywords)}">` : ''}
<meta name="robots" content="${esc(seo.robots || 'index,follow')}">
<link rel="canonical" href="${esc(url)}">
<meta name="theme-color" content="${esc(g.accent)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(g.siteName)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(seo.description)}"><meta property="og:url" content="${esc(url)}">
${seo.ogImage ? `<meta property="og:image" content="${esc(seo.ogImage)}">` : ''}
<meta name="twitter:card" content="${seo.ogImage ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(seo.description)}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;700;800&family=Instrument+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<script type="application/ld+json">${ld(jsonld)}</script>
${analytics}
<style>
:root{--ink:#0f1b2d;--mute:#52627a;--line:#dfe5ee;--paper:#f6f8fb;--accent:${esc(g.accent)};--gold:#f5a524;--mint:#12a566;--h:'Bricolage Grotesque',system-ui,sans-serif;--b:'Instrument Sans',system-ui,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:17px/1.6 var(--b);color:var(--ink);background:#fff}
h1,h2,h3{font-family:var(--h);letter-spacing:-.02em;line-height:1.08;margin:0}
a{color:inherit}.wrap{width:min(1120px,100% - 40px);margin:0 auto}
.nav{position:sticky;top:0;z-index:20;background:#ffffffeb;backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.nav .wrap{display:flex;align-items:center;gap:22px;height:64px}
.logo{font:800 23px var(--h);letter-spacing:-.03em;text-decoration:none}.logo b{color:var(--accent)}
.nav nav{display:flex;gap:22px;margin-left:auto;font-size:15px}.nav nav a{text-decoration:none;color:var(--mute)}.nav nav a:hover{color:var(--ink)}
.btn{display:inline-block;background:var(--accent);color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;border:0;font-size:16px}
.btn:hover{filter:brightness(.92)}.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}.btn.ghost:hover{background:var(--paper);filter:none}.btn.sm{padding:8px 16px;font-size:14px}
.hero{background:linear-gradient(180deg,#0f1b2d 0%,#14284a 100%);color:#fff;padding:72px 0 84px;overflow:hidden}
.hero .wrap{display:grid;grid-template-columns:1.05fr .95fr;gap:48px;align-items:center}
.badge{display:inline-block;font-size:13px;font-weight:600;color:#cfe0ff;border:1px solid #ffffff33;border-radius:99px;padding:4px 14px;margin-bottom:20px}
.hero h1{font-size:clamp(36px,5.2vw,62px);font-weight:800}
.hero p.sub{color:#c3d1ea;font-size:19px;max-width:54ch;margin:20px 0 30px}
.hero .row{display:flex;gap:12px;flex-wrap:wrap}.hero .btn.ghost{color:#fff;border-color:#ffffff40}.hero .btn.ghost:hover{background:#ffffff14}
.stats{display:flex;gap:36px;margin-top:44px;flex-wrap:wrap}.stats b{display:block;font:800 28px var(--h);color:var(--gold)}.stats span{font-size:14px;color:#a9bad6}
.run{background:#fff;color:var(--ink);border-radius:18px;padding:22px;box-shadow:0 30px 60px #00000040}
.run header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}.run header b{font:700 16px var(--h)}
.pill{font-size:12px;font-weight:600;background:#dcf5ea;color:#0b7a4b;border-radius:99px;padding:3px 10px}
.run ul{list-style:none;margin:0;padding:0}.run li{display:flex;gap:12px;padding:11px 0;border-top:1px solid var(--line);font-size:15px}
.run li i{flex:none;width:22px;height:22px;border-radius:50%;background:var(--mint);color:#fff;font:700 13px/22px var(--b);text-align:center;font-style:normal}
.run li span{display:block;color:var(--mute);font-size:13.5px}.run small{display:block;margin-top:12px;color:var(--mute);font-size:12.5px}
section{padding:84px 0}section.alt{background:var(--paper)}
.eyebrow{color:var(--accent);font-weight:600;font-size:14px;letter-spacing:.04em;text-transform:uppercase;margin-bottom:10px}
section h2{font-size:clamp(28px,3.6vw,42px);font-weight:800;max-width:20ch}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:40px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:24px}
.card .ic{font-size:28px;display:block;margin-bottom:12px}.card h3{font-size:20px;margin-bottom:8px}.card p{margin:0;color:var(--mute);font-size:15.5px}
.steps{counter-reset:s;display:grid;grid-template-columns:repeat(3,1fr);gap:28px;margin-top:40px}
.steps div{position:relative;padding-top:56px}.steps div:before{counter-increment:s;content:counter(s);position:absolute;top:0;left:0;width:42px;height:42px;border-radius:12px;background:var(--ink);color:#fff;font:800 20px/42px var(--h);text-align:center}
.steps h3{font-size:21px;margin-bottom:6px}.steps p{margin:0;color:var(--mute)}
.faq{max-width:780px;margin-top:36px}details{border-top:1px solid var(--line);padding:18px 0}details:last-child{border-bottom:1px solid var(--line)}
summary{font:700 18px var(--h);cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:16px}summary::after{content:'+';color:var(--accent);font-size:24px;line-height:1}
details[open] summary::after{content:'−'}details p{margin:10px 0 0;color:var(--mute)}
.cta{background:var(--accent);color:#fff;text-align:center;padding:80px 0}.cta h2{margin:0 auto;font-size:clamp(28px,4vw,44px);font-weight:800;max-width:22ch}
.cta p{color:#ffffffd0;margin:14px 0 28px}.cta .btn{background:#fff;color:var(--ink)}
footer{padding:36px 0;color:var(--mute);font-size:14.5px}footer .wrap{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
a:focus-visible,summary:focus-visible{outline:3px solid var(--gold);outline-offset:3px;border-radius:6px}
@media(max-width:860px){.hero .wrap{grid-template-columns:1fr}.grid,.steps{grid-template-columns:1fr}.nav nav{display:none}.nav .btn.ghost{margin-left:auto}section{padding:60px 0}.hero{padding:48px 0 56px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
${home.customCss || ''}
</style>
</head>
<body>
${gtmNoscript}
${g.maintenance ? '<div style="background:#f5a524;color:#0f1b2d;text-align:center;padding:8px;font-size:14px;font-weight:600">We are doing maintenance. The app will be back shortly.</div>' : ''}
<header class="nav"><div class="wrap"><a class="logo" href="/" aria-label="${esc(g.siteName)} home">${esc(g.siteName.replace(/\.ai$/i, ''))}${/\.ai$/i.test(g.siteName) ? '<b>.ai</b>' : ''}</a>
<nav aria-label="Main"><a href="#features">Features</a><a href="#how">How it works</a><a href="#faq">FAQ</a></nav>
<a class="btn ghost sm" href="/app">Log in</a>${g.signupEnabled ? '<a class="btn sm" href="/app#signup">' + esc(home.ctaPrimary) + '</a>' : ''}</div></header>
<main>
<section class="hero"><div class="wrap"><div>
${home.heroBadge ? `<span class="badge">${esc(home.heroBadge)}</span>` : ''}
<h1>${esc(home.heroTitle)}</h1><p class="sub">${esc(home.heroSub)}</p>
<div class="row">${g.signupEnabled ? `<a class="btn" href="/app#signup">${esc(home.ctaPrimary)}</a>` : ''}<a class="btn ghost" href="#how">${esc(home.ctaSecondary)}</a></div>
<div class="stats">${home.stats.map(s => `<div><b>${esc(s.v)}</b><span>${esc(s.l)}</span></div>`).join('')}</div></div>
<aside class="run" aria-label="Example of a daily autopilot run"><header><b>Today's autopilot run</b><span class="pill">example</span></header><ul>
<li><i>✓</i><div>Research<span>Trends, keywords and competitor gaps for your city</span></div></li>
<li><i>✓</i><div>Short videos<span>3 Reels scripts with hooks, scenes and captions</span></div></li>
<li><i>✓</i><div>Lead follow-ups<span>New leads scored, WhatsApp replies drafted</span></div></li>
<li><i>✓</i><div>Payment links<span>Created for every unpaid order</span></div></li></ul>
<small>Illustration of what a run does.</small></aside></div></section>
<section id="features"><div class="wrap"><div class="eyebrow">Features</div><h2>Everything a small business needs, done for you</h2>
<div class="grid">${home.features.map(f => `<article class="card"><span class="ic" aria-hidden="true">${esc(f.icon)}</span><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></article>`).join('')}</div></div></section>
<section id="how" class="alt"><div class="wrap"><div class="eyebrow">How it works</div><h2>Set up once. It runs every day.</h2>
<div class="steps">${home.steps.map(s => `<div><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></div>`).join('')}</div></div></section>
${home.faqs.length ? `<section id="faq"><div class="wrap"><div class="eyebrow">FAQ</div><h2>Questions, answered</h2><div class="faq">${home.faqs.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div></div></section>` : ''}
<section class="cta"><div class="wrap"><h2>${esc(home.finalTitle)}</h2><p>${esc(home.finalSub)}</p><a class="btn" href="${g.signupEnabled ? '/app#signup' : '/app'}">${esc(g.signupEnabled ? home.ctaPrimary : 'Log in')}</a></div></section>
</main>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} ${esc(g.siteName)}. ${esc(home.footer)}</span>${g.supportEmail ? `<a href="mailto:${esc(g.supportEmail)}">${esc(g.supportEmail)}</a>` : ''}</div></footer>
</body></html>`;
}

async function sitemap(req) {
  const seo = await S.site('seo'), base = origin(req, seo);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(seo.canonical || base + '/')}</loc><changefreq>weekly</changefreq><priority>1.0</priority></url></urlset>`;
}
async function robots(req) {
  const seo = await S.site('seo'), base = origin(req, seo);
  return `User-agent: *\n${seo.robots && /noindex/.test(seo.robots) ? 'Disallow: /' : 'Allow: /\nDisallow: /admin\nDisallow: /app\nDisallow: /api/\nDisallow: /capture/'}\n\nSitemap: ${base}/sitemap.xml\n`;
}
module.exports = { renderHome, sitemap, robots };
