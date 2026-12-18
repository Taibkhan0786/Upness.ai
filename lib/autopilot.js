const cron = require('node-cron');
const { q } = require('./db');
const S = require('./services');
const { log } = require('./log');

async function runAutopilot(b) {
  const run = (await q("insert into autopilot_runs(business_id,status,steps) values($1,'running','[]') returning id", [b.id])).rows[0];
  const steps = [];
  const step = async (name, fn) => {
    const t = Date.now();
    try { steps.push({ name, ok: true, note: await fn(), ms: Date.now() - t }); }
    catch (e) { steps.push({ name, ok: false, note: e.message, ms: Date.now() - t }); }
    await q('update autopilot_runs set steps=$2 where id=$1', [run.id, JSON.stringify(steps)]);
  };

  await step('Research', async () => { const r = await S.generateResearch(b); return `Saved "${r.title}"`; });
  await step('Short videos', async () => { const c = await S.generateContent(b, null, 3); return `${c.length} video scripts ready`; });
  await step('Lead follow-ups', async () => {
    const { rows } = await q("select * from leads where business_id=$1 and score is null and status='new' order by id desc limit 10", [b.id]);
    for (const l of rows) await S.scoreLead(b, l);
    return `${rows.length} new leads scored + replies drafted`;
  });
  await step('Payment links', async () => {
    const { rows } = await q("select * from orders where business_id=$1 and payment_status='unpaid' and payment_link is null and amount>0 order by id desc limit 10", [b.id]);
    let n = 0;
    for (const o of rows) { try { await S.ensurePayLink(b, o); n++; } catch (e) { if (n === 0 && /Razorpay/.test(e.message)) return 'Skipped - Razorpay not connected'; } }
    return `${n} payment links created`;
  });
  if (new Date().getDay() === 1) await step('Growth plan', async () => { await S.growthPlan(b); return 'Weekly follower plan saved'; });

  const status = steps.every(s => s.ok) ? 'done' : 'partial';
  await q('update autopilot_runs set status=$2, finished_at=now() where id=$1', [run.id, status]);
  log('autopilot_finished', { userId: b.user_id, businessId: b.id, actor: 'system', detail: { status, failed: steps.filter(s => !s.ok).map(s => s.name) } });
  return { id: run.id, status, steps };
}

async function tick() {
  const hr = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
  const { rows } = await q(`select b.* from businesses b join users u on u.id=b.user_id
    where u.status='active' and (b.autopilot->>'enabled')='true' and coalesce((b.autopilot->>'hour')::int,9)<=$1
    and not exists (select 1 from autopilot_runs r where r.business_id=b.id and r.started_at>now()-interval '20 hours')`, [hr]);
  for (const b of rows) await runAutopilot(b).catch(e => console.error('autopilot', b.id, e.message));
  return rows.length;
}

function startScheduler() {
  cron.schedule('0 * * * *', () => tick().catch(console.error), { timezone: 'Asia/Kolkata' });
}
module.exports = { runAutopilot, tick, startScheduler };
