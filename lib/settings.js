// Admin-controlled settings: encrypted API credentials, model routing, features, homepage CMS.
const { q } = require('./db');
const { enc, dec } = require('./crypto');

const ENV = {
  openrouter_api_key: 'OPENROUTER_API_KEY', gemini_api_key: 'GEMINI_API_KEY', anthropic_api_key: 'ANTHROPIC_API_KEY',
  openai_api_key: 'OPENAI_API_KEY',
  elevenlabs_api_key: 'ELEVENLABS_API_KEY', fal_api_key: 'FAL_KEY', serper_api_key: 'SERPER_API_KEY',
  razorpay_key_id: 'RAZORPAY_KEY_ID', razorpay_key_secret: 'RAZORPAY_KEY_SECRET',
  google_client_id: 'GOOGLE_CLIENT_ID', google_client_secret: 'GOOGLE_CLIENT_SECRET',
  instagram_client_id: 'INSTAGRAM_CLIENT_ID', instagram_client_secret: 'INSTAGRAM_CLIENT_SECRET',
  facebook_client_id: 'FACEBOOK_CLIENT_ID', facebook_client_secret: 'FACEBOOK_CLIENT_SECRET'
};
const SECRET_NAMES = Object.keys(ENV);

const DEFAULTS = {
  routes: {
    analysis: { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' },
    research: { provider: 'gemini', model: 'gemini-3.5-flash-lite', grounding: true },
    content: { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' },
    leads: { provider: 'openrouter', model: 'openai/gpt-4o-mini' },
    growth: { provider: 'openrouter', model: 'openai/gpt-4o-mini' }
  },
  backups: [{ provider: 'openrouter', model: 'openai/gpt-4o-mini' }, { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5' }, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }],
  media: {
    image_provider: 'openai', image_model: 'gpt-image-2.5-sunburst', image_size: '1024x1536',
    video_mode: 'gpt',                              // 'gpt' = GPT scene images + voiceover composed with ffmpeg; 'fal' = fal.ai text-to-video
    video_model: 'fal-ai/veo3/fast', fal_image_size: 'portrait_16_9',
    openai_video_style: 'cinematic, bright, natural, realistic, vertical phone-shot look',
    elevenlabs_voice: '21m00Tcm4TlvDq8ikWAM', elevenlabs_model: 'eleven_multilingual_v2'
  },
  features: { signup_enabled: true, google_signup: true, maintenance: false, announcement: '' },
  limits: { ai_calls_per_user_per_day: 300, max_businesses_per_user: 5 }
};

const HOME_DEFAULT = {
  brand: 'Upness.ai', tagline: 'AI marketing team for every local business',
  hero_title: 'Your business, on autopilot.',
  hero_sub: 'Upness.ai studies your business, finds and follows up leads, researches what works, makes short videos with voiceover, and keeps orders, payments and followers moving. One dashboard, a team of AI agents.',
  cta_text: 'Get started free', cta2_text: 'See how it works', accent: '#2d5bff',
  seo_title: 'Upness.ai - AI marketing and operations autopilot for businesses',
  seo_description: 'Parlour, restaurant, clinic, gym or shop: Upness.ai runs your leads, research, short-video content, payments and follower growth on autopilot.',
  features: [
    { icon: '🎯', title: 'Lead agent', text: 'Captures leads, scores them and writes the WhatsApp follow-up for you.' },
    { icon: '🔎', title: 'Research agent', text: 'Google-grounded research on trends, keywords, offers and competitor gaps.' },
    { icon: '🎬', title: 'Content studio', text: 'Short-video scripts, AI cover images and video clips for Reels and Shorts.' },
    { icon: '🎙️', title: 'Voice agent', text: 'Natural Hindi, Hinglish and English voiceovers for every script.' },
    { icon: '🧾', title: 'Orders and payments', text: 'Track bookings and orders, send payment links on WhatsApp.' },
    { icon: '🚀', title: 'Autopilot', text: 'One switch runs every agent daily and logs exactly what it did.' }
  ],
  steps_title: 'Live in three steps',
  steps: [
    { title: 'Choose your business type', text: 'Parlour, restaurant, clinic, gym, shop, real estate, coaching and more.' },
    { title: 'Add your details and website', text: 'AI reads your business and builds the right setup for it.' },
    { title: 'Switch on autopilot', text: 'Agents research, create content and follow up leads every day.' }
  ],
  types_title: 'Built for every kind of business',
  types: ['Salon and parlour', 'Restaurant and cafe', 'Clinic', 'Gym', 'Shop and D2C', 'Real estate', 'Coaching', 'Local services'],
  pricing_show: true, pricing_title: 'Simple pricing',
  pricing: [
    { name: 'Starter', price: 'Free', note: 'To try it out', highlight: false, features: ['1 business', 'Lead tracking', 'Weekly research'] },
    { name: 'Growth', price: '₹999 / month', note: 'Most popular', highlight: true, features: ['3 businesses', 'Daily autopilot', 'AI videos and voiceovers', 'Payment links'] },
    { name: 'Agency', price: 'Talk to us', note: 'For many clients', highlight: false, features: ['Unlimited businesses', 'Priority models', 'Custom setup'] }
  ],
  faq_title: 'Questions',
  faq: [
    { q: 'Do I need to be technical?', a: 'No. Pick your business type, add details, and the agents do the setup.' },
    { q: 'Which businesses can use it?', a: 'Any business: salons, restaurants, clinics, gyms, shops, coaching and local services.' },
    { q: 'Can I sign up with Google?', a: 'Yes. Use Continue with Google, or sign up with email.' }
  ],
  footer: '© Upness.ai. All rights reserved.', contact_email: ''
};

let cache = null, ts = 0;
async function load() {
  if (cache && Date.now() - ts < 15000) return cache;
  const { rows } = await q('select key,value from settings');
  const m = {}; rows.forEach(r => { m[r.key] = r.value; });
  cache = m; ts = Date.now(); return m;
}
const invalidate = () => { cache = null; };
async function put(key, val) {
  await q('insert into settings(key,value,updated_at) values($1,$2,now()) on conflict(key) do update set value=$2, updated_at=now()', [key, JSON.stringify(val)]);
  invalidate();
}
async function del(key) { await q('delete from settings where key=$1', [key]); invalidate(); }

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(a, b) {
  const o = { ...a };
  for (const [k, v] of Object.entries(b || {})) o[k] = isObj(v) && isObj(a?.[k]) ? merge(a[k], v) : v;
  return o;
}

async function secret(name) {
  if (!ENV[name]) return '';
  const m = await load(), v = m['secret.' + name];
  return (v ? dec(v) : '') || process.env[ENV[name]] || '';
}
async function secretsStatus() {
  const m = await load(), out = {};
  for (const n of SECRET_NAMES) {
    const adm = m['secret.' + n] ? dec(m['secret.' + n]) : '', env = process.env[ENV[n]] || '', val = adm || env;
    out[n] = { set: !!val, source: adm ? 'admin' : env ? 'env' : null, hint: val ? '••••' + val.slice(-4) : '' };
  }
  return out;
}
async function setSecret(name, val) {
  if (!ENV[name]) throw Object.assign(new Error('Unknown credential ' + name), { status: 400 });
  if (val === null || val === '') return del('secret.' + name);
  await put('secret.' + name, enc(String(val).trim()));
}
async function config() { const m = await load(); return merge(DEFAULTS, m.config || {}); }
async function saveConfig(patch) { const cur = (await load()).config || {}; await put('config', merge(cur, patch)); }
async function home() { const m = await load(); return { ...HOME_DEFAULT, ...(m.home || {}) }; }

module.exports = { SECRET_NAMES, DEFAULTS, HOME_DEFAULT, secret, secretsStatus, setSecret, config, saveConfig, home, put, del, invalidate };
