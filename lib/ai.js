const { TYPES } = require('./presets');

const SYS = 'You are Upness, an AI marketing and operations agency for small businesses in India. Be specific, practical and concrete (no generic fluff). Reply with ONLY valid JSON in the exact shape requested. No markdown, no commentary.';

async function claude(user, max = 3000) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: max, system: SYS, messages: [{ role: 'user', content: user }] }),
      signal: AbortSignal.timeout(90000)
    });
    const d = await r.json();
    if (!r.ok) { console.error('Anthropic error', d.error?.message); return null; }
    const t = (d.content || []).map(c => c.text || '').join('');
    try { return JSON.parse(t.replace(/```json|```/g, '').trim()); }
    catch { const m = t.match(/[\{\[][\s\S]*[\}\]]/); return m ? JSON.parse(m[0]) : null; }
  } catch (e) { console.error('AI call failed', e.message); return null; }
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
  const out = await claude(`${ctx(b)}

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
"kpis":["4 numbers the owner should track"]}`, 2500);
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
  const out = await claude(`${ctx(b)}

FOCUS: ${topic || 'what content and offers will attract customers this week'}
LIVE GOOGLE RESULTS (may be empty): ${JSON.stringify(serp || []).slice(0, 3500)}

Do content research for this business. Return JSON:
{"trends":[{"title":"","why":""}],"ideas":[{"title":"","angle":"","format":"short video|carousel|story|post"}],"keywords":["8 search keywords customers use"],"competitor_angles":["3 gaps to exploit"],"best_times":["posting times"],"offers":["3 offer ideas"]}
Give 4 trends, 6 ideas.`, 2500);
  if (out) return out;
  return {
    trends: p.pillars.map(t => ({ title: t, why: 'Evergreen theme that performs for this business type.' })),
    ideas: p.pillars.flatMap(t => [{ title: `${t}: ${b.name}`, angle: 'Show real results, end with a booking CTA', format: 'short video' }]).slice(0, 6),
    keywords: [`${p.label} near me`, `best ${p.label.toLowerCase()} ${b.city || ''}`.trim()],
    competitor_angles: ['Faster replies', 'Transparent pricing'], best_times: ['12-2 pm', '7-9 pm'],
    offers: ['First-visit discount', 'Refer a friend', 'Combo offer'], fallback: true
  };
}

async function scripts(b, idea, count, research) {
  const p = preset(b);
  const out = await claude(`${ctx(b)}

LATEST RESEARCH: ${JSON.stringify(research || {}).slice(0, 2500)}
IDEA TO USE: ${idea || 'pick the best ideas from research'}

Write ${count} short-form vertical video scripts (Reels / Shorts, 20-40 sec) in ${b.language || 'Hinglish'}. Return JSON array:
[{"title":"","platform":"Instagram Reels|YouTube Shorts","duration_sec":30,"hook":"first 2 seconds line","scenes":[{"visual":"what to film","voiceover":"line spoken","caption":"on-screen text"}],"cta":"","hashtags":["8 tags"],"post_caption":""}]
4-6 scenes each. Filmable with just a phone.`, 4000);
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
  const out = await claude(`${ctx(b)}

LEAD: ${JSON.stringify({ name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, notes: lead.notes, status: lead.status })}

Score this lead 0-100 for likelihood to buy and write a short WhatsApp follow-up in ${b.language || 'Hinglish'} (max 60 words, friendly, one clear next step). Return JSON: {"score":0,"reason":"one line","followup":""}`, 700);
  if (out && typeof out.score === 'number') return out;
  const s = (lead.phone ? 40 : 10) + (lead.email ? 15 : 0) + (lead.notes ? 15 : 0);
  return { score: Math.min(s, 90), reason: 'Scored by contact completeness (AI key not set).', followup: `Namaste ${lead.name || ''}! ${b.name} se baat kar rahe hain. Aapko kis cheez mein help chahiye? Hum aaj hi slot/booking confirm kar sakte hain.` };
}

async function growthPlan(b) {
  const p = preset(b);
  const out = await claude(`${ctx(b)}

Create a 7-day follower & engagement growth plan. Return JSON: {"goal":"","days":[{"day":"Mon","tasks":["3 specific tasks"]}],"engagement_rules":["5 rules"],"review_plan":"how to get Google reviews this week"}`, 2000);
  if (out) return out;
  return { goal: 'Grow followers with consistent value posts', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => ({ day: d, tasks: [`Post a ${p.pillars[i % p.pillars.length]} reel`, 'Reply to every comment within 2 hours', 'Share a story with a poll'] })),
    engagement_rules: ['Reply to all DMs same day', 'Collab with 1 local page/week'], review_plan: 'Send review link to every customer after service.', fallback: true };
}

module.exports = { analyze, research, scripts, scoreLead, growthPlan };
