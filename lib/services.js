const { q } = require('./db');
const ai = require('./ai');
const int = require('./integrations');

async function analyzeBusiness(b) {
  const text = await int.siteText(b.website);
  const profile = await ai.analyze(b, text);
  const { rows } = await q('update businesses set ai_profile=$2 where id=$1 returning *', [b.id, JSON.stringify(profile)]);
  return rows[0];
}

async function generateResearch(b, topic) {
  const serp = await int.search(topic ? `${topic} ${b.city || ''}` : `${b.name} ${b.type} ${b.city || ''} trends offers`);
  const data = await ai.research(b, topic, serp);
  if (serp.length) data.sources = [...(data.sources || []), ...serp];
  const { rows } = await q('insert into research(business_id,kind,title,body) values($1,$2,$3,$4) returning *',
    [b.id, 'content_research', topic || 'Weekly research', JSON.stringify(data)]);
  return rows[0];
}

async function generateContent(b, idea, count = 3) {
  const last = (await q("select body from research where business_id=$1 and kind='content_research' order by id desc limit 1", [b.id])).rows[0];
  const list = await ai.scripts(b, idea, Math.min(Math.max(count, 1), 5), last?.body);
  const out = [];
  for (const s of list) {
    const { rows } = await q('insert into content(business_id,title,script,platform,status) values($1,$2,$3,$4,$5) returning *',
      [b.id, s.title || idea || 'Short video', JSON.stringify(s), s.platform || 'Instagram Reels', 'draft']);
    out.push(rows[0]);
  }
  return out;
}

async function scoreLead(b, lead) {
  const r = await ai.scoreLead(b, lead);
  const { rows } = await q('update leads set score=$2,score_reason=$3,followup=$4 where id=$1 returning *',
    [lead.id, Math.round(r.score), r.reason || '', r.followup || '']);
  return rows[0];
}

async function ensurePayLink(b, order) {
  const link = await int.paymentLink(b, order);
  if (!link) throw Object.assign(new Error('Add Razorpay keys in Settings to create payment links'), { status: 400 });
  const { rows } = await q('update orders set payment_link=$2 where id=$1 returning *', [order.id, link]);
  return rows[0];
}

async function growthPlan(b) {
  const plan = await ai.growthPlan(b);
  const { rows } = await q('insert into research(business_id,kind,title,body) values($1,$2,$3,$4) returning *',
    [b.id, 'growth_plan', 'Follower growth plan', JSON.stringify(plan)]);
  return rows[0];
}

module.exports = { analyzeBusiness, generateResearch, generateContent, scoreLead, ensurePayLink, growthPlan };
