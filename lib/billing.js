// Client billing for the platform owner (admin): plans with setup + monthly charge,
// per-user plan assignment, monthly invoices and payment status tracking.
const { q } = require('./db');

const DEFAULT_PLANS = [
  { name: 'Trial', setup_charge: 0, monthly_charge: 0, note: 'Free trial to try it out', features: ['1 business', 'Lead tracking', 'Booking page'] },
  { name: 'Starter', setup_charge: 2000, monthly_charge: 999, note: 'Single business', features: ['1 business', 'WhatsApp automation', 'Appointments + reminders'] },
  { name: 'Growth', setup_charge: 5000, monthly_charge: 2499, note: 'Most popular', features: ['3 businesses', 'WhatsApp automation', 'Prescriptions + notes', 'Daily autopilot'] },
  { name: 'Agency', setup_charge: 15000, monthly_charge: 6999, note: 'Unlimited businesses', features: ['Unlimited businesses', 'Priority AI models', 'Custom setup'] }
];

async function ensureDefaults() {
  const { rows } = await q('select count(*)::int n from plans');
  if (!rows[0].n) {
    for (const p of DEFAULT_PLANS) await createPlan(p);
  }
  return listPlans();
}

async function createPlan(p) {
  const { rows } = await q(`insert into plans(name,setup_charge,monthly_charge,note,features) values($1,$2,$3,$4,$5) returning *`,
    [String(p.name).slice(0, 60), Math.max(0, Number(p.setup_charge) || 0), Math.max(0, Number(p.monthly_charge) || 0), (p.note || '').slice(0, 200), JSON.stringify((p.features || []).slice(0, 10).map(f => String(f).slice(0, 80)))]);
  return rows[0];
}

const planOut = p => ({ ...p, features: p.features || [] });

async function listPlans() {
  const { rows } = await q('select * from plans order by monthly_charge asc, id asc');
  return rows.map(planOut);
}

async function updatePlan(id, patch) {
  const cur = (await q('select * from plans where id=$1', [id])).rows[0];
  if (!cur) throw Object.assign(new Error('Plan not found'), { status: 404 });
  const { rows } = await q(`update plans set name=$2, setup_charge=$3, monthly_charge=$4, note=$5, features=$6, active=$7 where id=$1 returning *`,
    [id, (patch.name ?? cur.name).slice(0, 60), Math.max(0, Number(patch.setup_charge ?? cur.setup_charge) || 0),
      Math.max(0, Number(patch.monthly_charge ?? cur.monthly_charge) || 0), String(patch.note ?? (cur.note || '')).slice(0, 200),
      JSON.stringify(((patch.features ?? (cur.features || []))).slice(0, 10).map(f => String(f).slice(0, 80))), patch.active ?? cur.active]);
  return planOut(rows[0]);
}

async function deletePlan(id) {
  // never orphan users: move them to null plan
  await q('update users set plan_id=null where plan_id=$1', [id]);
  await q('delete from plans where id=$1', [id]);
}

// Assign a plan to a user + create the one-time setup invoice immediately.
async function assignPlan(userId, planId, customSetup, customMonthly, note) {
  const u = (await q('select id from users where id=$1', [userId])).rows[0];
  if (!u) throw Object.assign(new Error('User not found'), { status: 404 });
  let plan = null;
  if (planId) {
    plan = (await q('select * from plans where id=$1', [planId])).rows[0];
    if (!plan) throw Object.assign(new Error('Plan not found'), { status: 404 });
  }
  const setup = plan ? Math.max(0, Number(customSetup ?? plan.setup_charge) || 0) : 0;
  const monthly = plan ? Math.max(0, Number(customMonthly ?? plan.monthly_charge) || 0) : 0;
  await q('update users set plan_id=$2, custom_setup_charge=$3, custom_monthly_charge=$4, plan_note=$5, plan_since=now() where id=$1',
    [userId, planId, plan ? setup : null, plan ? monthly : null, note ? String(note).slice(0, 300) : null]);
  if (plan && setup > 0) {
    const exists = (await q("select id from invoices where user_id=$1 and kind='setup' and status<>'cancelled'", [userId])).rows[0];
    if (!exists) await q(`insert into invoices(user_id,plan_id,kind,amount,due_date,note) values($1,$2,'setup',$3, now()::date, $4)`,
      [userId, planId, setup, note ? String(note).slice(0, 300) : null]);
  }
  return userPlan(userId);
}

async function userPlan(userId) {
  const { rows } = await q(`select u.plan_id, u.custom_setup_charge, u.custom_monthly_charge, u.plan_note, u.plan_since, p.name plan_name, p.setup_charge, p.monthly_charge, p.features
    from users u left join plans p on p.id=u.plan_id where u.id=$1`, [userId]);
  const r = rows[0] || {};
  return {
    plan_id: r.plan_id, plan_name: r.plan_name || null, features: r.features || [],
    setup_charge: r.custom_setup_charge ?? r.setup_charge ?? 0, monthly_charge: r.custom_monthly_charge ?? r.monthly_charge ?? 0,
    note: r.plan_note, since: r.plan_since
  };
}

// Generate the current month's invoices for every user on a paid plan.
async function generateMonthly() {
  const { rows } = await q(`select u.id, u.plan_id, coalesce(u.custom_monthly_charge, p.monthly_charge) amount, p.name
    from users u join plans p on p.id=u.plan_id
    where coalesce(u.custom_monthly_charge, p.monthly_charge) > 0`);
  let created = 0;
  for (const u of rows) {
    const exists = (await q(`select id from invoices where user_id=$1 and kind='monthly' and period=to_char(now(),'YYYY-MM')`, [u.id])).rows[0];
    if (!exists) {
      await q(`insert into invoices(user_id,plan_id,kind,amount,period,due_date) values($1,$2,'monthly',$3,to_char(now(),'YYYY-MM'), (now()::date + 7))`, [u.id, u.plan_id, u.amount]);
      created++;
    }
  }
  return created;
}

async function listInvoices(userId) {
  const { rows } = await q(`select i.*, u.email owner, u.name owner_name, p.name plan_name from invoices i
    join users u on u.id=i.user_id left join plans p on p.id=i.plan_id
    ${userId ? 'where i.user_id=$1' : ''} order by i.id desc limit 200`, userId ? [userId] : []);
  return rows;
}

module.exports = { ensureDefaults, createPlan, listPlans, updatePlan, deletePlan, assignPlan, userPlan, generateMonthly, listInvoices };
