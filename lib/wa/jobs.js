// Time-based automation: reminders, payment nudges, hold expiry, no-shows, follow-ups. Run every 5 minutes.
const { q } = require('../db');
const { effective, fill } = require('./workflows');
const E = require('./engine');
const T = require('./transport');

const text = t => ({ type: 'text', text: t });
async function runJobs({ capture, now = new Date() } = {}) {
  const res = { reminders: 0, pay_nudges: 0, expired: 0, no_shows: 0, followups: 0 };
  const bs = (await q("select * from businesses where (workflow->>'enabled')='true'")).rows;
  for (const b of bs) {
    const wf = effective(b), send = (o, msgs) => E.deliver(b, T.norm(o.customer_phone), msgs, { capture });
    const save = (o, rem) => q('update orders set reminders=$2 where id=$1', [o.id, JSON.stringify(rem)]);

    // 1. appointment reminders (send only the nearest due one; skip ones that would predate the booking)
    for (const o of (await q("select * from orders where business_id=$1 and scheduled_at>$2 and status='confirmed' and customer_phone is not null", [b.id, now])).rows) {
      const rem = o.reminders || {}, sched = new Date(o.scheduled_at).getTime(), created = new Date(o.created_at).getTime();
      const due = wf.reminders.filter(m => !rem['r' + m] && now.getTime() >= sched - m * 60000);
      if (!due.length) continue;
      due.forEach(m => { rem['r' + m] = now.toISOString(); });
      const m = Math.min(...due.filter(m => created <= sched - m * 60000));
      if (Number.isFinite(m)) {
        const hrs = Math.round((sched - now.getTime()) / 36e5), v = E.vars(b, wf, o);
        await send(o, [{ type: 'buttons', text: fill(wf.templates.reminder, { ...v, when: hrs >= 20 ? 'tomorrow' : hrs >= 2 ? `in about ${hrs} hours` : 'in about an hour' }), buttons: [['resched:' + o.id, 'Reschedule'], ['cancel:' + o.id, 'Cancel'], ['menu', 'Menu']] }]);
        res.reminders++;
      }
      await save(o, rem);
    }
    // 2. unpaid holds: nudge at half time, release the slot at hold_minutes
    for (const o of (await q("select * from orders where business_id=$1 and status='pending' and source='whatsapp' and payment_link is not null and customer_phone is not null", [b.id])).rows) {
      const rem = o.reminders || {}, age = (now.getTime() - new Date(o.created_at).getTime()) / 60000, hold = wf.hold_minutes || 120;
      if (age >= hold) {
        const n = (await q("update orders set status='cancelled' where id=$1 returning *", [o.id])).rows[0];
        await send(o, [text(`Your ${o.scheduled_at ? 'slot' : 'order'} was released because the payment was not completed. Reply MENU to book again.`)]); res.expired++; void n;
      } else if (age >= hold / 2 && !rem.pay) {
        rem.pay = now.toISOString(); await save(o, rem);
        await send(o, [text(`⏳ Reminder: complete your payment to confirm your ${o.scheduled_at ? 'slot' : 'order'}:\n${o.payment_link}`)]); res.pay_nudges++;
      }
    }
    // 3. no-shows
    for (const o of (await q("select * from orders where business_id=$1 and status='confirmed' and scheduled_at is not null and scheduled_at < $2 and customer_phone is not null", [b.id, new Date(now.getTime() - 45 * 60000)])).rows) {
      const n = (await q("update orders set status='no_show' where id=$1 returning *", [o.id])).rows[0];
      await send(o, await E.statusMessages(b, n, 'confirmed')); res.no_shows++;
    }
    // 4. follow-ups after completed visits / orders
    for (const o of (await q("select * from orders where business_id=$1 and status='completed' and completed_at is not null and customer_phone is not null and completed_at < $2 and coalesce(reminders->>'followup','')=''", [b.id, new Date(now.getTime() - (wf.followup_hours || 48) * 3600000)])).rows) {
      const rem = o.reminders || {}; rem.followup = now.toISOString(); await save(o, rem);
      await send(o, [{ type: 'buttons', text: fill(wf.templates.followup, E.vars(b, wf, o)), buttons: [['menu', 'Book again'], ['talk', 'Talk to us']] }]); res.followups++;
    }
  }
  return res;
}
module.exports = { runJobs };
