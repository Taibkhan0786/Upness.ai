// The AI brain. Every section (analysis, research, scripts, lead scoring,
// growth) is routed to the provider+model the ADMIN configured in the admin
// panel (OpenRouter / Gemini / Anthropic). If the chosen provider has no key,
// it falls back to the other providers automatically. If nothing is
// configured, preset fallbacks keep the product working.
const { getKeys, getRouting } = require('./settings');
const { logAI } = require('./logger');
const P = require('./providers');
const { TYPES } = require('./presets');

const SYS = 'You are Upness, an AI marketing and operations agency for small businesses in India. Be specific, practical and concrete (no generic fluff). Reply with ONLY valid JSON in the exact shape requested. No markdown, no commentary.';

const SECTIONS = ['analyze', 'research', 'scripts', 'leads', 'growth'];
// which provider a section uses when routing says "auto"
const AUTO_PROVIDER = { analyze: 'openrouter', research: 'gemini', scripts: 'openrouter', leads: 'openrouter', growth: 'openrouter' };
// per-provider default model when admin left the model field empty
const DEFAULT_MODEL = {
  openrouter: 'google/gemini-2.5-flash',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-sonnet-4-5'
};

function parseJson(t) {
  try { return JSON.parse(t.replace(/```json|```/g, '').trim()); }
  catch { const m = t.match(/[\{\[][\s\S]*[\}\]]/); return m ? JSON.parse(m[0]) : null; }
}

// section -> provider chain -> first one with a key runs. Logs every call.
async function callAI(section, prompt, max = 3000, ctx = {}) {
  if (!SECTIONS.includes(section)) return null;
  const [keys, routing] = await Promise.all([getKeys(), getRouting()]);
  const conf = routing.sections[section] || {};
  let chosen = conf.provider === 'auto' ? AUTO_PROVIDER[section] : conf.provider;
  const chain = [chosen, ...['openrouter', 'gemini', 'anthropic'].filter(p => p !== chosen)];
  for (const p of chain) {
    const key = p === 'openrouter' ? keys.openrouter_key : p === 'gemini' ? keys.gemini_key : keys.anthropic_key;
    if (!key) continue;
    const model = (p === chosen && conf.model) ? conf.model : (p === 'anthropic' && keys.anthropic_model) ? keys.anthropic_model : DEFAULT_MODEL[p];
    const t0 = Date.now();
    try {
      const fn = p === 'openrouter' ? P.openrouterChat : p === 'gemini' ? P.geminiChat : P.anthropicChat;
      const text = await fn({ key, model, system: SYS, prompt, maxTokens: max });
      logAI({ userId: ctx.userId, businessId: ctx.businessId, section, provider: p, model, ok: true, ms: Date.now() - t0 });
      const parsed = parseJson(text);
      if (parsed == null) throw new Error('Model did not return valid JSON');
      return parsed;
    } catch (e) {
      logAI({ userId: ctx.userId, businessId: ctx.businessId, section, provider: p, model, ok: false, ms: Date.now() - t0, error: e.message });
      if (p === chosen) console.error(`AI [${section}] via ${p}/${model}:`, e.message);
    }
  }
  return null;
}

const ctx = b => `BUSINESS
Name: ${b.name}
Type: ${TYPES[b.type]?.label || b.type}
City: ${b.city || '-'}
Website: ${b.website || '-'}
Content language: ${b.language || 'Hinglish'}
Owner description: ${b.description || '-'}
Known profile: ${JSON.stringify(b.ai_profile || {}).slice(0, 1800)}`;

const preset = b => TYPES[b.type] || TYPES.other;

async function analyze(b, siteText) {
  const p = preset(b);
  const out = await callAI('analyze', `${ctx(b)}

WEBSITE TEXT (may be empty):
${siteText || '(none)'}

Analyze this business and design its automation setup. Return JSON:
{"summary":"2-3 sentences what the business is and sells",
"audience":["3-4 customer segments"],
"services":["main services/products"],
"usp":["3 unique selling points"],
"tone":"brand voice in a few words",
"competitor_angles":["3 things competitors do that we should beat"],
"content_pillars":["4-5 content themes"],
"lead_sources":["4 realistic lead sources"],
"channels":["best social/marketing channels"],
"setup":{"payments":"how payments should be handled","orders":"how orders/bookings should work","followers":"follower growth approach","reviews":"review & reputation approach"},
"kpis":["4 numbers the owner should track"]}`, 2500, { userId: b.user_id, businessId: b.id });
  if (out) return out;
  return {
    summary: `${b.name} is a ${p.label.toLowerCase()}${b.city ? ' in ' + b.city : ''}. ${b.description || ''}`.trim(),
    audience: ['Local customers nearby', 'Repeat customers', 'Social media followers'],
    services: [], usp: ['Quality service', 'Local trust', 'Value for money'], tone: 'Friendly, local, trustworthy',
    competitor_angles: ['Better visuals', 'Faster replies', 'Clearer pricing'],
    content_pillars: p.pillars, lead_sources: p.leadSources, channels: p.channels,
    setup: { payments: p.payments, orders: `${p.orders} tracked in Upness with payment links`, followers: 'Daily short videos + consistent posting', reviews: 'Ask every happy customer for a Google review' },
    kpis: ['New leads / week', `${p.orders} / week`, 'Revenue / week', 'Followers growth'], fallback: true
  };
}

async function research(b, topic, serp) {
  const p = preset(b);
  const out = await callAI('research', `${ctx(b)}

FOCUS: ${topic || 'what content and offers will attract customers this week'}
LIVE GOOGLE RESULTS (may be empty): ${JSON.stringify(serp || []).slice(0, 3500)}

Do content research for this business. Return JSON:
{"trends":[{"title":"","why":""}],"ideas":[{"title":"","angle":"","format":"short video|carousel|story|post"}],"keywords":["8 search keywords customers use"],"competitor_angles":["3 gaps to exploit"],"best_times":["posting times"],"offers":["3 offer ideas"]}
Give 4 trends, 6 ideas.`, 2500, { userId: b.user_id, businessId: b.id });
  if (out) return out;
  return {
    trends: p.pillars.map(t => ({ title: t, why: 'Evergreen theme that performs for this business type.' })),
    ideas: p.pillars.flatMap(t => [{ title: `${t}: ${b.name}`, angle: 'Show real results, end with a booking CTA', format: 'short video' }]).slice(0, 6),
    keywords: [`${p.label} near me`, `best ${p.label.toLowerCase()} ${b.city || ''}`.trim()],
    competitor_angles: ['Faster replies', 'Transparent pricing'], best_times: ['12-2 pm', '7-9 pm'],
    offers: ['First-visit discount', 'Refer a friend', 'Combo offer'], fallback: true
  };
}

async function scripts(b, idea, count, researchData) {
  const p = preset(b);
  const out = await callAI('scripts', `${ctx(b)}

LATEST RESEARCH: ${JSON.stringify(researchData || {}).slice(0, 2500)}
IDEA TO USE: ${idea || 'pick the best ideas from research'}

Write ${count} short-form vertical video scripts (Reels / Shorts, 20-40 sec) in ${b.language || 'Hinglish'}. Return JSON array:
[{"title":"","platform":"Instagram Reels|YouTube Shorts","duration_sec":30,"hook":"first 2 seconds line","scenes":[{"visual":"what to film","voiceover":"line spoken","caption":"on-screen text"}],"cta":"","hashtags":["8 tags"],"post_caption":""}]
4-6 scenes each. Filmable with just a phone.`, 4000, { userId: b.user_id, businessId: b.id });
  if (Array.isArray(out) && out.length) return out;
  return Array.from({ length: count }, (_, i) => ({
    title: idea || p.pillars[i % p.pillars.length], platform: 'Instagram Reels', duration_sec: 30,
    hook: `Ye dekh ke aap ${b.name} aana chahoge!`,
    scenes: [{ visual: 'Close-up of your best work', voiceover: `${b.name} mein aapka swagat hai`, caption: b.name },
    { visual: 'Process / behind the scenes', voiceover: 'Dekhiye kaise hota hai ye sab', caption: 'Behind the scenes' },
    { visual: 'Final result + happy customer', voiceover: 'Result aapke saamne', caption: 'Result' }],
    cta: 'Book now on WhatsApp', hashtags: ['#' + (b.city || 'india').replace(/\s/g, ''), '#local', '#reels'], post_caption: `${b.name} - book today!`, fallback: true
  }));
}

async function scoreLead(b, lead) {
  const out = await callAI('leads', `${ctx(b)}

LEAD: ${JSON.stringify({ name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, notes: lead.notes, status: lead.status })}

Score this lead 0-100 for likelihood to buy and write a short WhatsApp follow-up in ${b.language || 'Hinglish'} (max 60 words, friendly, one clear next step). Return JSON: {"score":0,"reason":"one line","followup":""}`, 700, { userId: b.user_id, businessId: b.id });
  if (out && typeof out.score === 'number') return out;
  const s = (lead.phone ? 40 : 10) + (lead.email ? 15 : 0) + (lead.notes ? 15 : 0);
  return { score: Math.min(s, 90), reason: 'Scored by contact completeness (AI not configured by admin yet).', followup: `Namaste ${lead.name || ''}! ${b.name} se baat kar rahe hain. Aapko kis cheez mein help chahiye? Hum aaj hi slot/booking confirm kar sakte hain.` };
}

async function growthPlan(b) {
  const p = preset(b);
  const out = await callAI('growth', `${ctx(b)}

Create a 7-day follower & engagement growth plan. Return JSON: {"goal":"","days":[{"day":"Mon","tasks":["3 specific tasks"]}],"engagement_rules":["5 rules"],"review_plan":"how to get Google reviews this week"}`, 2000, { userId: b.user_id, businessId: b.id });
  if (out) return out;
  return { goal: 'Grow followers with consistent value posts', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => ({ day: d, tasks: [`Post a ${p.pillars[i % p.pillars.length]} reel`, 'Reply to every comment within 2 hours', 'Share a story with a poll'] })),
    engagement_rules: ['Reply to all DMs same day', 'Collab with 1 local page/week'], review_plan: 'Send review link to every customer after service.', fallback: true };
}

module.exports = { analyze, research, scripts, scoreLead, growthPlan };
