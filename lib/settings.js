// Admin-managed platform settings, stored in site_settings.
// API keys are encrypted at rest (AES-256-GCM) and are ONLY editable from the
// admin dashboard - never from the user side, and NEVER from .env.
// Legacy env keys are imported once on first boot (importLegacyEnvKeys) and
// after that the environment is ignored for all provider credentials.
const { q } = require('./db');
const { enc, dec } = require('./crypto');

// key -> { env } ; env is the LEGACY environment-variable name, used only by
// the one-time import on first boot. The runtime never reads keys from env.
const KEY_ENV = {
  openrouter_key: 'OPENROUTER_API_KEY',
  gemini_key: 'GEMINI_API_KEY',
  elevenlabs_key: 'ELEVENLABS_API_KEY',
  fal_key: 'FAL_KEY',
  serper_key: 'SERPER_API_KEY',
  razorpay_key_id: 'RAZORPAY_KEY_ID',
  razorpay_key_secret: 'RAZORPAY_KEY_SECRET',
  anthropic_key: 'ANTHROPIC_API_KEY',
  google_client_id: 'GOOGLE_CLIENT_ID',
  google_client_secret: 'GOOGLE_CLIENT_SECRET'
};
// keys that are plain preferences, not secrets (still admin-managed)
const PLAIN_KEYS = ['elevenlabs_voice', 'elevenlabs_model', 'fal_model', 'anthropic_model'];
const ALL_KEYS = [...Object.keys(KEY_ENV), ...PLAIN_KEYS];

const SECTIONS = ['analyze', 'research', 'scripts', 'leads', 'growth'];
const PROVIDERS = ['auto', 'openrouter', 'gemini', 'anthropic'];

const DEFAULT_ROUTING = {
  sections: {
    analyze: { provider: 'auto', model: '' },
    research: { provider: 'auto', model: '' },
    scripts: { provider: 'auto', model: '' },
    leads: { provider: 'auto', model: '' },
    growth: { provider: 'auto', model: '' }
  }
};

const DEFAULT_HOMEPAGE = {
  siteName: 'Upness.ai',
  tagline: 'AI marketing & operations autopilot',
  brand: 'upness',
  brandAccent: '.ai',
  heroTitle: 'Apna business, AI ke hatho me - autopilot par',
  heroSub: 'Upness.ai aapke business ko research karta hai, leads score karta hai, Reels scripts likhta hai, voiceover banata hai, payment links bhejta hai - sab kuch automatic, har din.',
  ctaPrimary: 'Free me shuru karein',
  ctaSecondary: 'Dashboard dekhein',
  stats: [
    { n: '15+', label: 'business types supported' },
    { n: '24/7', label: 'AI agent on duty' },
    { n: '5 min', label: 'se setup, AI sab sambhalega' },
    { n: '100%', label: 'Hinglish friendly' }
  ],
  features: [
    { icon: '🧠', title: 'AI Business Analyst', text: 'Aapka website aur details padh kar AI aapke business ka poora setup banata hai - audience, offers, payments, orders.' },
    { icon: '🔎', title: 'Live Market Research', text: 'Google search ke saath weekly trends, keywords aur competitor gaps - taaki content hamesha fresh rahe.' },
    { icon: '🎬', title: 'Reels & Shorts Scripts', text: 'Phone se film ho sakte wahi 20-40 sec ke video scripts - hook, scenes, voiceover aur hashtags ke saath.' },
    { icon: '🎙️', title: 'AI Voiceover', text: 'ElevenLabs ke natural voices me aapki script ka ready voiceover - bas film karo aur post karo.' },
    { icon: '🎨', title: 'AI Cover Images', text: 'fal.ai ke advanced image models se har video ke liye scroll-stopping cover images, automatic.' },
    { icon: '🚀', title: 'Daily Autopilot', text: 'Ek switch on karo - research, scripts, lead scoring, follow-up replies aur payment links har din khud hote rahenge.' }
  ],
  how: [
    { title: '1. Apna business chuno', text: 'Salon, restaurant, clinic, gym, shop, property, coaching - 15+ business types, bas details bharo.' },
    { title: '2. AI setup banata hai', text: 'Upness aapka business samajh kar payments, orders, followers aur content ka plan khud bana deta hai.' },
    { title: '3. Autopilot ON', text: 'Roz AI research karta hai, scripts likhta hai, leads ko score karke WhatsApp reply draft karta hai.' }
  ],
  pricing: [
    { name: 'Starter', price: 'Free', period: 'forever', badge: '', features: ['1 business', 'AI analysis & setup', 'Leads + orders tracking', '3 AI video scripts / day'] },
    { name: 'Growth', price: '₹999', period: '/month', badge: 'Popular', features: ['3 businesses', 'Daily autopilot runs', 'AI voiceovers', 'Payment links + follow-ups'] },
    { name: 'Agency', price: '₹2,999', period: '/month', badge: '', features: ['Unlimited businesses', 'Priority AI models', 'AI cover images', 'Dedicated support'] }
  ],
  testimonials: [
    { name: 'Priya Sharma', role: 'Glow Salon, Jaipur', text: 'Reels scripts + voiceover ready milta hai roz subah. Followers 2x ho gaye 2 mahine me.' },
    { name: 'Rahul Verma', role: 'Verma Clinic, Lucknow', text: 'Lead scoring se pata chalta hai kis customer ko pehle call karna hai. Time bachta hai kaafi.' },
    { name: 'Amit Patel', role: 'AP Fitness, Ahmedabad', text: 'Payment link khud ban jaata hai aur WhatsApp par chala jaata hai. Membership renewals badh gaye.' }
  ],
  faq: [
    { q: 'Upness.ai kaise kaam karta hai?', a: 'Aap apna business type aur details dete hain. AI aapka business analyze karke marketing setup, content plan aur operations workflow bana deta hai - phir daily autopilot sab sambhalta hai.' },
    { q: 'Kya mujhe technical knowledge chahiye?', a: 'Nahi. Sab kuch simple Hinglish me hai. Bas apna business chuno, details daalo, aur AI ko kaam karne do.' },
    { q: 'Kaunse business types support hain?', a: 'Salon, restaurant, clinic, gym, shop/D2C, real estate, coaching, local services - aur koi bhi business. AI khud adjust ho jaata hai.' },
    { q: 'Mera data kahan save hota hai?', a: 'Aapka data safe Postgres database me encrypted keys ke saath save hota hai. API keys sirf admin dashboard se manage hote hain, users ke paas koi keys nahi jaati.' },
    { q: 'Kya main Google se signup kar sakta hoon?', a: 'Haan! Google account se one-click signup/login - koi password yaad rakhne ki zaroorat nahi.' }
  ],
  footerText: 'Upness.ai - AI marketing & operations autopilot for every Indian business.',
  seo: {
    title: 'Upness.ai - AI Marketing & Operations Autopilot for Indian Businesses',
    description: 'Upness.ai aapke business ko autopilot par le aata hai - AI research, Reels scripts, voiceovers, lead scoring, payment links aur daily automation. Free me shuru karein.',
    keywords: 'AI marketing, business autopilot, reels script generator, AI voiceover, lead management, small business India, AI automation agent',
    canonical: '',
    ogImage: '',
    verification: ''
  }
};

const cache = new Map();

async function getRaw(key) {
  if (cache.has(key)) return cache.get(key);
  const { rows } = await q('select value from site_settings where key=$1', [key]);
  const v = rows[0] ? rows[0].value : null;
  cache.set(key, v);
  return v;
}
async function setRaw(key, value) {
  await q(`insert into site_settings(key,value,updated_at) values($1,$2,now())
    on conflict(key) do update set value=$2, updated_at=now()`, [key, JSON.stringify(value)]);
  cache.set(key, value);
}

// ---------- API keys (admin only, DB only - .env is never a source) ----------
async function getKeys() {
  const row = (await getRaw('api_keys')) || {};
  const out = {};
  for (const k of Object.keys(KEY_ENV)) out[k] = row[k] ? dec(row[k]) : '';
  for (const k of PLAIN_KEYS) out[k] = row[k] || '';
  return out;
}

// One-time migration for existing installs: if the admin has never saved keys
// (api_keys row absent) and legacy env vars carry keys, import them into the
// encrypted DB store. After this runs (or if there is nothing to import) the
// environment is completely ignored - the admin panel is the only source.
async function importLegacyEnvKeys() {
  const { rows } = await q("select 1 from site_settings where key='api_keys' limit 1");
  if (rows.length) return false; // panel already owns the keys - env is ignored
  const patch = {};
  for (const [k, env] of Object.entries(KEY_ENV)) if (process.env[env]) patch[k] = process.env[env];
  if (process.env.ELEVENLABS_VOICE_ID) patch.elevenlabs_voice = process.env.ELEVENLABS_VOICE_ID;
  if (!Object.keys(patch).length) return false;
  await setKeys(patch);
  console.log('Imported ' + Object.keys(patch).length + ' legacy env key(s) into the admin panel store. Remove them from .env / Render env - they are no longer read.');
  return true;
}

// patch: {key: value}; empty string removes the stored key (no env fallback exists)
async function setKeys(patch) {
  const row = (await getRaw('api_keys')) || {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!ALL_KEYS.includes(k) || typeof v !== 'string') continue;
    if (PLAIN_KEYS.includes(k)) { row[k] = v.trim(); continue; }
    if (v.trim()) row[k] = enc(v.trim());
    else delete row[k];
  }
  await setRaw('api_keys', row);
}

// masked view for the admin UI: "sk-or...f4a2"
const mask = v => !v ? '' : (v.length > 10 ? v.slice(0, 6) + '…' + v.slice(-4) : '••••');
async function getKeysMasked() {
  const keys = await getKeys();
  const out = {};
  for (const k of Object.keys(keys)) out[k] = PLAIN_KEYS.includes(k) ? keys[k] : mask(keys[k]);
  return out;
}

// ---------- AI routing (per-section provider + model) ----------
async function getRouting() {
  const row = (await getRaw('routing')) || {};
  const sections = {};
  for (const s of SECTIONS) {
    const r = (row.sections || {})[s] || {};
    sections[s] = {
      provider: PROVIDERS.includes(r.provider) ? r.provider : 'auto',
      model: typeof r.model === 'string' ? r.model.trim() : ''
    };
  }
  return { sections };
}
async function setRouting(input) {
  const cur = await getRouting();
  const sections = cur.sections;
  for (const s of SECTIONS) {
    const r = (input.sections || {})[s] || {};
    if (PROVIDERS.includes(r.provider)) sections[s].provider = r.provider;
    if (typeof r.model === 'string') sections[s].model = r.model.trim().slice(0, 100);
  }
  await setRaw('routing', { sections });
}

// ---------- homepage + SEO content ----------
async function getHomepage() {
  const row = (await getRaw('homepage')) || {};
  const merge = (def, over) => {
    const out = Array.isArray(def) ? [] : { ...def };
    for (const [k, v] of Object.entries(over || {})) {
      if (v == null) continue;
      if (Array.isArray(def[k])) {
        out[k] = (Array.isArray(v) ? v : []).map(x => (x && typeof x === 'object' ? { ...x } : x)).filter(Boolean);
      } else if (def[k] && typeof def[k] === 'object' && typeof v === 'object') {
        out[k] = merge(def[k], v);
      } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      }
    }
    return out;
  };
  return merge(DEFAULT_HOMEPAGE, row);
}
async function setHomepage(patch) {
  const row = (await getRaw('homepage')) || {};
  const merged = { ...row, ...patch };
  if (row.seo || patch.seo) merged.seo = { ...(row.seo || {}), ...(patch.seo || {}) };
  await setRaw('homepage', merged);
}
async function resetHomepage() { await setRaw('homepage', {}); }

// ---------- provider status (for user UI: what is connected) ----------
async function getStatus() {
  const k = await getKeys();
  return {
    ai: !!(k.openrouter_key || k.gemini_key || k.anthropic_key),
    search: !!k.serper_key,
    voice: !!k.elevenlabs_key,
    image: !!k.fal_key,
    payments: !!(k.razorpay_key_id && k.razorpay_key_secret),
    google: !!(k.google_client_id && k.google_client_secret)
  };
}

module.exports = {
  getKeys, setKeys, getKeysMasked, getRouting, setRouting,
  getHomepage, setHomepage, resetHomepage, getStatus, importLegacyEnvKeys,
  DEFAULT_HOMEPAGE, SECTIONS, PROVIDERS, KEY_ENV, PLAIN_KEYS
};
