// Appointment booking automation: booking page per business, automatic WhatsApp
// confirmations, morning reminders, no-show follow-ups and doctor dashboard helpers.
const { q } = require('./db');
const wa = require('./whatsapp');
const { TYPES } = require('./presets');

const pad = n => String(n).padStart(2, '0');
// IST helpers (businesses are Indian; store timestamptz, display IST)
const ist = d => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
const istDay = d => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short' });

const SLOTS = {
  clinic: ['09:00', '09:20', '09:40', '10:00', '10:20', '10:40', '11:00', '11:20', '11:40', '16:00', '16:20', '16:40', '17:00', '17:20', '17:40', '18:00', '18:20', '18:40'],
  hospital: ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'],
  salon: ['10:00', '10:45', '11:30', '12:15', '13:00', '14:00', '14:45', '15:30', '16:15', '17:00', '17:45', '18:30', '19:15'],
  cafe: ['09:00', '10:00', '11:00', '12:00', '13:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'],
  restaurant: ['12:00', '12:30', '13:00', '13:30', '14:00', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'],
  gym: ['06:00', '07:00', '08:00', '09:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'],
  default: ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']
};

function slotsFor(type) { return SLOTS[type] || SLOTS.default; }

async function freeSlots(bid, dateStr, type) {
  // dateStr: YYYY-MM-DD in IST
  const { rows } = await q(`select lpad(extract(hour from starts_at at time zone 'Asia/Kolkata')::text,2,'0')||':'||lpad(extract(minute from starts_at at time zone 'Asia/Kolkata')::text,2,'0') hm
    from appointments where business_id=$1 and status in ('booked','confirmed') and (starts_at at time zone 'Asia/Kolkata')::date=$2`, [bid, dateStr]);
  const taken = new Set(rows.map(r => r.hm));
  return slotsFor(type).map(s => ({ slot: s, taken: taken.has(s) }));
}

async function book(b, d) {
  const name = String(d.name || '').trim(), phone = String(d.phone || '').trim();
  if (!name || !phone) throw Object.assign(new Error('Name and phone required'), { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) throw Object.assign(new Error('Date must be YYYY-MM-DD'), { status: 400 });
  const slot = String(d.slot || '').trim();
  if (!/^\d{2}:\d{2}$/.test(slot)) throw Object.assign(new Error('Slot must be HH:MM'), { status: 400 });
  if (slotsFor(b.type).indexOf(slot) < 0) throw Object.assign(new Error('This slot is not offered for this business'), { status: 400 });
  const startsAt = new Date(`${d.date}T${slot}:00+05:30`);
  if (isNaN(startsAt) || startsAt.getTime() < Date.now() - 3600e3) throw Object.assign(new Error('Pick a future date and time'), { status: 400 });
  // collision check: same business, same slot, active status
  const clash = (await q(`select id from appointments where business_id=$1 and status in ('booked','confirmed') and (starts_at at time zone 'Asia/Kolkata')=($2 at time zone 'Asia/Kolkata') limit 1`, [b.id, startsAt.toISOString()])).rows[0];
  if (clash) throw Object.assign(new Error('That slot is already booked — pick another'), { status: 409 });
  const { rows } = await q(`insert into appointments(business_id,customer_name,customer_phone,service,staff,starts_at,notes,source,status)
    values($1,$2,$3,$4,$5,$6,$7,$8,'booked') returning *`,
    [b.id, name.slice(0, 120), phone.slice(0, 30), (d.service || '').slice(0, 200) || null, (d.staff || '').slice(0, 120) || null, startsAt, (d.notes || '').slice(0, 500) || null, d.source || 'dashboard']);
  const a = rows[0];
  // automation: instant WhatsApp confirmation
  notifyAppointment(b, a, 'confirm').catch(() => { });
  return a;
}

const label = (b, a) => `${a.service || (TYPES[b.type]?.orders || 'Appointment')} at ${b.name}`;

async function notifyAppointment(b, a, kind) {
  const when = `${istDay(a.starts_at)}, ${ist(a.starts_at).split(', ')[1]}`;
  let text;
  if (kind === 'confirm') text = `✅ ${label(b, a)} CONFIRMED\n\nNamaste ${a.customer_name}, your booking is fixed.\n📅 ${when}\n${a.service ? '🩺 ' + a.service + '\n' : ''}\nReply CANCEL to cancel, or call us if you need a change.\n— ${b.name}${b.city ? ', ' + b.city : ''}`;
  else if (kind === 'reminder') text = `⏰ Reminder: ${label(b, a)} is tomorrow.\n📅 ${when}\n${a.service ? 'Service: ' + a.service + '\n' : ''}See you soon! — ${b.name}`;
  else if (kind === 'today') text = `👋 Today: ${label(b, a)}.\n📅 ${when}\nOn time aana please. — ${b.name}`;
  else if (kind === 'noshow') text = `Hi ${a.customer_name}, we missed you ${when} at ${b.name}. Kisi wajah se nahi aa paye? Reply here and we will book you again — aapka slot hum 48 hours tak hold kar dete hain. 🙏`;
  else if (kind === 'cancelled') text = `❌ Your booking at ${b.name} (${when}) is cancelled. Reply BOOK to book again.`;
  else throw new Error('bad kind');
  await wa.sendBusiness(b.id, a.customer_phone, text, 'appointment_' + kind, a.id);
}

async function cancel(b, id, byCustomer) {
  const a = (await q('select * from appointments where id=$1 and business_id=$2', [id, b.id])).rows[0];
  if (!a) throw Object.assign(new Error('Appointment not found'), { status: 404 });
  if (a.status === 'cancelled') return a;
  const { rows } = await q("update appointments set status='cancelled' where id=$1 returning *", [id]);
  if (!byCustomer) notifyAppointment(b, rows[0], 'cancelled').catch(() => { });
  else notifyAppointment(b, rows[0], 'cancelled').catch(() => { });
  return rows[0];
}

async function mark(b, id, status) {
  if (!['booked', 'confirmed', 'completed', 'cancelled', 'noshow'].includes(status)) throw Object.assign(new Error('Bad status'), { status: 400 });
  const a = (await q('select * from appointments where id=$1 and business_id=$2', [id, b.id])).rows[0];
  if (!a) throw Object.assign(new Error('Appointment not found'), { status: 404 });
  const { rows } = await q('update appointments set status=$3 where id=$1 and business_id=$2 returning *', [id, b.id, status]);
  if (status === 'noshow') notifyAppointment(b, a, 'noshow').catch(() => { });
  if (status === 'confirmed' && a.status === 'booked') notifyAppointment(b, a, 'confirm').catch(() => { });
  return rows[0];
}

// Dashboard summary: kitne patients/appointments, kitni payment, kitne prescriptions
async function stats(bid) {
  const [ap, today, paid, rx, ns] = await Promise.all([
    q(`select count(*)::int total, count(*) filter (where status in ('booked','confirmed'))::int upcoming from appointments where business_id=$1`, [bid]),
    q(`select count(*)::int n from appointments where business_id=$1 and (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date and status in ('booked','confirmed')`, [bid]),
    q("select coalesce(sum(amount) filter (where payment_status='paid'),0)::float revenue from orders where business_id=$1", [bid]),
    q('select count(*)::int n from prescriptions where business_id=$1', [bid]),
    q("select count(*)::int n from appointments where business_id=$1 and status='noshow' and starts_at>now()-interval '30 days'", [bid])
  ]);
  return { appointments: ap.rows[0].total, upcoming: ap.rows[0].upcoming, today: today.rows[0].n, revenue: paid.rows[0].revenue, prescriptions: rx.rows[0].n, noshow_30d: ns.rows[0].n };
}

// Morning automation: reminders for tomorrow + today + no-show follow-ups
async function morningTick() {
  const out = { reminders: 0, today: 0, noshow: 0, errors: 0 };
  const biz = (await q('select * from businesses')).rows;
  for (const b of biz) {
    try {
      const t = (await q(`select * from appointments where business_id=$1 and status in ('booked','confirmed') and starts_at::date=(now() at time zone 'Asia/Kolkata')::date + 1`, [b.id])).rows;
      for (const a of t) { try { await notifyAppointment(b, a, 'reminder'); out.reminders++; } catch { out.errors++; } }
      const d = (await q(`select * from appointments where business_id=$1 and status in ('booked','confirmed') and (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date and starts_at > now() - interval '4 hours'`, [b.id])).rows;
      for (const a of d) { try { await notifyAppointment(b, a, 'today'); out.today++; } catch { out.errors++; } }
      // no-show help: yesterday's appointments still in confirmed/booked
      const ns = (await q(`select * from appointments where business_id=$1 and status in ('booked','confirmed') and (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date - 1`, [b.id])).rows;
      for (const a of ns) {
        try { await notifyAppointment(b, a, 'noshow'); await q("update appointments set status='noshow' where id=$1", [a.id]); out.noshow++; } catch { out.errors++; }
      }
    } catch (e) { out.errors++; console.error('morningTick', b.id, e.message); }
  }
  return out;
}

module.exports = { slotsFor, freeSlots, book, cancel, mark, stats, notifyAppointment, morningTick, ist, istDay };
