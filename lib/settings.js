// Platform settings + credentials. Everything an admin can change lives in the DB (credentials are encrypted),
// with environment variables as a fallback so existing deployments keep working.
const { q } = require('./db');
const { enc, dec } = require('./crypto');

// key -> { label, env fallback, group }
const CRED_DEFS = {
  google_client_id:     { label: 'Google OAuth Client ID', env: 'GOOGLE_CLIENT_ID', group: 'Google sign-in', secret: false },
  google_client_secret: { label: 'Google OAuth Client Secret', env: 'GOOGLE_CLIENT_SECRET', group: 'Google sign-in' },
  gemini_key:           { label: 'Google Gemini API key', env: 'GEMINI_API_KEY', group: 'Research (Gemini)' },
  openrouter_key:       { label: 'OpenRouter API key', env: 'OPENROUTER_API_KEY', group: 'AI models (OpenRouter)' },
  anthropic_key:        { label: 'Anthropic API key (optional fallback)', env: 'ANTHROPIC_API_KEY', group: 'AI models (OpenRouter)' },
  elevenlabs_key:       { label: 'ElevenLabs API key', env: 'ELEVENLABS_API_KEY', group: 'Voice (ElevenLabs)' },
  fal_key:              { label: 'fal.ai API key', env: 'FAL_KEY', group: 'Images & video (fal.ai)' },
  serper_key:           { label: 'Serper (Google search) key', env: 'SERPER_API_KEY', group: 'Research (Gemini)' },
  razorpay_key_id:      { label: 'Razorpay key id', env: 'RAZORPAY_KEY_ID', group: 'Payments (Razorpay)', secret: false },
  razorpay_key_secret:  { label: 'Razorpay key secret', env: 'RAZORPAY_KEY_SECRET', group: 'Payments (Razorpay)' }
};

let credCache = null, siteCache = {}, at = 0;
const TTL = 20000;
async function loadCreds() {
  if (credCache && Date.now() - at < TTL) return credCache;
  const { rows } = await q('select key,value from credentials');
  credCache = Object.fromEntries(rows.map(r => [r.key, dec(r.value)]));
  at = Date.now(); return credCache;
}
const cred = async key => (await loadCreds())[key] || process.env[CRED_DEFS[key]?.env] || '';

async function credStatus() {
  const c = await loadCreds(), out = {};
  for (const [k, d] of Object.entries(CRED_DEFS)) {
    const v = c[k] || process.env[d.env] || '';
    out[k] = { label: d.label, group: d.group, set: !!v, source: c[k] ? 'admin' : v ? 'env' : null,
      // plain ids may be shown in full, secrets only as a hint
      value: d.secret === false ? v : undefined, hint: v && d.secret !== false ? '••••' + v.slice(-4) : '' };
  }
  return out;
}
async function setCreds(obj, adminId) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (!CRED_DEFS[k] || typeof v !== 'string') continue;
    if (v === '__clear__') await q('delete from credentials where key=$1', [k]);
    else if (v.trim()) await q(`insert into credentials(key,value,updated_by) values($1,$2,$3)
      on conflict(key) do update set value=$2, updated_by=$3, updated_at=now()`, [k, enc(v.trim()), adminId || null]);
  }
  credCache = null;
}

// ---- site settings (homepage, seo, general, models) ----
const DEFAULTS = {
  general: { siteName: 'Upness.ai', tagline: 'Your business on autopilot', signupEnabled: true, maintenance: false,
    supportEmail: '', gaId: '', gtmId: '', metaPixelId: '', accent: '#2d5bff' },
  seo: { title: 'Upness.ai - AI marketing & operations autopilot for small businesses',
    description: 'Upness.ai researches your market, writes short-video scripts, scores leads, creates payment links and plans follower growth - every day, automatically.',
    keywords: 'AI marketing automation, business automation India, short video scripts, lead follow-up, WhatsApp marketing',
    ogImage: '', canonical: '', robots: 'index,follow' },
  home: {
    heroBadge: 'AI automation for local businesses',
    heroTitle: 'Your marketing, leads and orders on autopilot.',
    heroSub: 'Tell Upness what you run. It researches your market, writes Reels scripts, scores leads, drafts WhatsApp replies and creates payment links - every day, without you lifting a finger.',
    ctaPrimary: 'Start free', ctaSecondary: 'See how it works',
    stats: [{ v: '8+', l: 'business types supported' }, { v: '3', l: 'languages: Hinglish, Hindi, English' }, { v: '1 switch', l: 'runs the whole daily routine' }],
    features: [
      { icon: '🔎', t: 'Live market research', d: 'Gemini with Google Search finds trends, keywords and competitor gaps for your city.' },
      { icon: '🎬', t: 'Short videos, scripted', d: 'Reels and Shorts scripts in Hinglish, with AI voiceover and cover images.' },
      { icon: '🎯', t: 'Lead scoring + replies', d: 'Every lead is scored and gets a ready WhatsApp follow-up.' },
      { icon: '🧾', t: 'Orders & payment links', d: 'Track bookings and collect payments with one-tap links.' },
      { icon: '🤖', t: 'An agent that does the work', d: 'Ask in plain words. The agent adds leads, runs research and creates content.' },
      { icon: '🚀', t: 'Daily autopilot', d: 'One switch runs the whole routine every morning.' }
    ],
    steps: [{ t: 'Tell us your business', d: 'Pick your type, add your website or Instagram.' }, { t: 'AI builds your setup', d: 'Audience, offers, content themes and KPIs - in seconds.' }, { t: 'Autopilot runs daily', d: 'Research, videos, follow-ups and payment links, done.' }],
    faqs: [
      { q: 'Who is Upness.ai for?', a: 'Salons, restaurants, clinics, gyms, shops, real-estate agents, coaching centres and any local service business.' },
      { q: 'Do I need technical skills?', a: 'No. Sign in with Google, pick your business type and the setup is automatic.' },
      { q: 'Which languages does it write in?', a: 'Hinglish, Hindi and English.' },
      { q: 'Is my data safe?', a: 'Your data stays in your account. API keys are managed by the platform and encrypted at rest.' }
    ],
    finalTitle: 'Ready to put your business on autopilot?', finalSub: 'Create your account in under a minute.',
    footer: 'Made in India for local businesses.', customCss: ''
  },
  // which model handles which section. provider: openrouter | gemini | anthropic
  models: {
    analyze:  { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' },
    research: { provider: 'gemini', model: 'gemini-2.5-flash', grounding: true },
    content:  { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' },
    leads:    { provider: 'openrouter', model: 'google/gemini-2.5-flash' },
    growth:   { provider: 'openrouter', model: 'google/gemini-2.5-flash' },
    agent:    { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' },
    fallback: { provider: 'openrouter', model: 'google/gemini-2.5-flash' },
    image:    { provider: 'fal', model: 'fal-ai/flux/schnell' },
    video:    { provider: 'fal', model: 'fal-ai/ltx-video' },
    voice:    { provider: 'elevenlabs', model: 'eleven_multilingual_v2' }
  }
};
const merge = (a, b) => {
  if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
  const o = { ...a };
  for (const k of Object.keys(b || {})) o[k] = k in a ? merge(a[k], b[k]) : b[k];
  return o;
};
async function site(key) {
  const c = siteCache[key];
  if (c && Date.now() - c.at < TTL) return c.v;
  const { rows } = await q('select value from site_settings where key=$1', [key]);
  const v = merge(DEFAULTS[key], rows[0]?.value || {});
  siteCache[key] = { v, at: Date.now() }; return v;
}
async function setSite(key, value) {
  if (!DEFAULTS[key]) throw Object.assign(new Error('Unknown settings group'), { status: 400 });
  await q(`insert into site_settings(key,value) values($1,$2) on conflict(key) do update set value=$2, updated_at=now()`, [key, JSON.stringify(value)]);
  delete siteCache[key];
  return site(key);
}
module.exports = { CRED_DEFS, cred, credStatus, setCreds, site, setSite, DEFAULTS };
