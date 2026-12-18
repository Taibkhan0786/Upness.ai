const { q } = require('./db');
const ai = require('./ai');
const int = require('./integrations');
const media = require('./media');

async function analyzeBusiness(b) {
  const text = await int.siteText(b.website);
  const profile = await ai.analyze(b, text);
  const { rows } = await q('update businesses set ai_profile=$2 where id=$1 returning *', [b.id, JSON.stringify(profile)]);
  return rows[0];
}

async function generateResearch(b, topic) {
  const serp = await int.search(topic ? `${topic} ${b.city || ''}` : `${b.name} ${b.type} ${b.city || ''} trends offers`);
  const data = await ai.research(b, topic, serp);
  if (serp.length && !data.sources) data.sources = serp;
  const { rows } = await q('insert into research(business_id,kind,title,body) values($1,$2,$3,$4) returning *',
    [b.id, 'content_research', topic || 'Weekly research', JSON.stringify(data)]);
  return rows[0];
}

const KINDS = ['short_video', 'post', 'blog'];
async function generateContent(b, idea, count = 3, kind = 'short_video') {
  if (!KINDS.includes(kind)) kind = 'short_video';
  const last = (await q("select body from research where business_id=$1 and kind='content_research' order by id desc limit 1", [b.id])).rows[0];
  const n = Math.min(Math.max(count, 1), 5);
  const list = kind === 'short_video' ? await ai.scripts(b, idea, n, last?.body) : await ai.writings(b, kind, idea, kind === 'blog' ? 1 : n, last?.body);
  const out = [];
  for (const s of list) {
    const { rows } = await q('insert into content(business_id,kind,title,script,platform,status) values($1,$2,$3,$4,$5,$6) returning *',
      [b.id, kind, String(s.title || idea || 'Untitled').slice(0, 200), JSON.stringify(s), s.platform || (kind === 'blog' ? 'Blog' : 'Instagram Reels'), 'draft']);
    out.push(rows[0]);
  }
  return out;
}

async function addAsset(b, contentId, asset) {
  const { rows } = await q(`update content set assets = coalesce(assets,'[]'::jsonb) || $3::jsonb where id=$1 and business_id=$2 returning *`,
    [contentId, b.id, JSON.stringify([asset])]);
  return rows[0];
}
async function contentImage(b, c, prompt) {
  const s = c.script || {};
  const p = String(prompt || s.cover_image_prompt || s.image_prompt || `${c.title} - ${b.name}, ${b.type}`).slice(0, 600);
  const img = await media.image(p, c.kind === 'blog' ? 'landscape_16_9' : 'portrait_16_9');
  return addAsset(b, c.id, { type: 'image', url: img.url, prompt: p, model: img.model, at: new Date().toISOString() });
}
async function contentVideoStart(b, c, prompt) {
  const s = c.script || {};
  const p = String(prompt || (s.scenes || []).map(x => x.visual).filter(Boolean).slice(0, 2).join('. ') || c.title).slice(0, 600);
  const job = await media.videoSubmit(p);
  return addAsset(b, c.id, { type: 'video', status: 'pending', ...job, prompt: p, at: new Date().toISOString() });
}
async function contentVideoPoll(b, c, requestId) {
  const a = (c.assets || []).find(x => x.type === 'video' && x.request_id === requestId);
  if (!a) { const e = new Error('Job not found'); e.status = 404; throw e; }
  if (a.status === 'done') return c;
  const r = await media.videoPoll(a);
  if (!r.done) return c;
  const assets = c.assets.map(x => x === a ? { type: 'video', status: 'done', url: r.url, prompt: a.prompt, model: a.model, request_id: a.request_id, at: a.at } : x);
  return (await q('update content set assets=$3 where id=$1 and business_id=$2 returning *', [c.id, b.id, JSON.stringify(assets)])).rows[0];
}

async function scoreLead(b, lead) {
  const r = await ai.scoreLead(b, lead);
  const { rows } = await q('update leads set score=$2,score_reason=$3,followup=$4 where id=$1 returning *',
    [lead.id, Math.round(r.score), r.reason || '', r.followup || '']);
  return rows[0];
}

async function ensurePayLink(b, order) {
  const link = await int.paymentLink(b, order);
  if (!link) throw Object.assign(new Error('Payment links are not set up yet (admin: add Razorpay keys).'), { status: 400 });
  const { rows } = await q('update orders set payment_link=$2 where id=$1 returning *', [order.id, link]);
  return rows[0];
}

async function growthPlan(b) {
  const plan = await ai.growthPlan(b);
  const { rows } = await q('insert into research(business_id,kind,title,body) values($1,$2,$3,$4) returning *',
    [b.id, 'growth_plan', 'Follower growth plan', JSON.stringify(plan)]);
  return rows[0];
}

module.exports = { analyzeBusiness, generateResearch, generateContent, contentImage, contentVideoStart, contentVideoPoll, scoreLead, ensurePayLink, growthPlan, KINDS };
