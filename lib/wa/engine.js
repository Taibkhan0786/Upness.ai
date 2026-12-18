// WhatsApp conversation + lifecycle engine. Same engine for every business type; behaviour comes from workflows.js.
const { q } = require('../db');
const int = require('../integrations');
const llm = require('../llm');
const { effective, fill } = require('./workflows');
const T = require('./transport');

const IST = 330 * 60000, pad = n => String(n).padStart(2, '0');
const parts = d => { const x = new Date(d.getTime() + IST); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), H: x.getUTCHours(), M: x.getUTCMinutes(), dow: x.getUTCDay() }; };
const fromIST = (ds, ts) => { const [y, m, d] = ds.split('-').map(Number), [H, M] = ts.split(':').map(Number); return new Date(Date.UTC(y, m - 1, d, H, M) - IST); };
const fmtDate = d => new Date(d.getTime() + IST).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtTime = d => { const p = parts(d), h = p.H % 12 || 12; return `${h}:${pad(p.M)} ${p.H < 12 ? 'AM' : 'PM'}`; };
const hhmm12 = t => { const [H, M] = t.split(':').map(Number), h = H % 12 || 12; return `${h}:${pad(M)} ${H < 12 ? 'AM' : 'PM'}`; };
const toMin = t => { const [h, m] = String(t || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const text = t => ({ type: 'text', text: t });
const btns = (t, b) => ({ type: 'buttons', text: t, buttons: b });
const first = n => String(n || '').trim().split(/\s+/)[0] || '';
const MENU_WORDS = new Set(['menu', 'hi', 'hello', 'hii', 'hey', 'start', 'namaste', 'restart']);

// ---------- availability ----------
async function freeSlots(b, wf, ds) {
  const [y, m, d] = ds.split('-').map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), dn = dow === 0 ? 7 : dow;
  if (!wf.days.includes(dn)) return [];
  const start = toMin(wf.hours.start), end = toMin(wf.hours.end), step = Math.max(5, wf.slot_minutes | 0 || 30);
  const bs = toMin(wf.break?.start), be = toMin(wf.break?.end), dayStart = fromIST(ds, '00:00');
  const rows = (await q("select scheduled_at from orders where business_id=$1 and scheduled_at>=$2 and scheduled_at<$3 and status in ('pending','confirmed')", [b.id, dayStart, new Date(dayStart.getTime() + 864e5)])).rows;
  const taken = {}; rows.forEach(r => { const p = parts(r.scheduled_at), k = `${pad(p.H)}:${pad(p.M)}`; taken[k] = (taken[k] || 0) + 1; });
  const out = [], minStart = Date.now() + (wf.lead_minutes || 0) * 60000;
  for (let t = start; t + step <= end; t += step) {
    if (bs != null && be != null && bs !== be && t < be && t + step > bs) continue;
    const k = `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
    if (fromIST(ds, k).getTime() < minStart || (taken[k] || 0) >= (wf.capacity || 1)) continue;
    out.push(k);
  }
  return out;
}
async function openDates(b, wf, n = 7) {
  const now = parts(new Date()), base = Date.UTC(now.y, now.m - 1, now.d), out = [];
  for (let i = 0; i < 21 && out.length < n; i++) {
    const dt = new Date(base + i * 864e5), ds = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`, s = await freeSlots(b, wf, ds);
    if (s.length) out.push({ ds, count: s.length, label: fmtDate(fromIST(ds, '12:00')) });
  }
  return out;
}

// ---------- helpers ----------
async function detectBusiness(t) {
  const c = (String(t || '').toLowerCase().match(/[a-z0-9][a-z0-9-]{2,40}-[a-z0-9]{4}\b/g) || []);
  if (!c.length) return null;
  return (await q('select * from businesses where slug = any($1) limit 1', [c])).rows[0] || null;
}
async function upsertLead(b, phone, name) {
  const l = (await q('select id from leads where business_id=$1 and phone=$2 limit 1', [b.id, phone])).rows[0];
  if (l) return l.id;
  return (await q("insert into leads(business_id,name,phone,source,status) values($1,$2,$3,'whatsapp','new') returning id", [b.id, name || null, phone])).rows[0].id;
}
const setLead = (b, phone, status) => q("update leads set status=$3 where business_id=$1 and phone=$2 and status not in ('won')", [b.id, phone, status]).catch(() => { });
const vars = (b, wf, o = {}) => {
  const when = o.scheduled_at ? new Date(o.scheduled_at) : null, n = first(o.customer_name);
  return { business: b.name, name_part: n ? ' ' + n : '', name: n, address: wf.address ? `📍 ${wf.address}\n` : '', label: wf.label, rx_label: wf.rx_label, id: o.id, items: o.items || '', service: o.items || '', amount: Number(o.amount || 0), prescription: o.prescription || '', date: when ? fmtDate(when) : '', time: when ? fmtTime(when) : '' };
};
async function payLink(b, o, amount) {
  try { const url = await int.paymentLink(b, { ...o, amount }); if (url) { await q('update orders set payment_link=$2 where id=$1', [o.id, url]); } return url; } catch (e) { console.error('paylink', e.message); return null; }
}
async function paymentsOn() { return (await int.status()).payments; }

// ---------- status -> customer messages ----------
async function statusMessages(b, o, prev) {
  const wf = effective(b), tpl = wf.templates, v = vars(b, wf, o), appt = !!o.scheduled_at, msgs = [];
  if (o.status === 'confirmed' && prev !== 'confirmed') msgs.push(text(fill(appt ? tpl.confirm : tpl.order_confirmed, v)));
  else if (o.status === 'preparing' && !appt) msgs.push(text(fill(tpl.order_preparing, v)));
  else if (o.status === 'ready' && !appt) msgs.push(text(fill(tpl.order_ready, v)));
  else if (o.status === 'cancelled') msgs.push(text(fill(appt ? tpl.cancelled : 'Your order #{id} has been cancelled. Reply MENU to order again.', v)));
  else if (o.status === 'no_show') msgs.push(btns(fill(tpl.noshow, v), [['menu', 'Book again']]));
  else if (o.status === 'completed' && prev !== 'completed') {
    msgs.push(text(fill(appt ? tpl.completed : tpl.order_completed, v)));
    msgs.push(...rxMessages(b, wf, o));
    const due = Number(o.amount || 0) - Number(o.paid_amount || 0);
    if (due > 0 && o.payment_status !== 'paid') {
      const link = await payLink(b, o, due);
      msgs.push(text(link ? fill(tpl.pay_request, { ...v, amount: due, purpose: 'for your visit', link }) : `Total due: ₹${due}. Please pay at the counter. Thank you!`));
    }
  }
  return msgs;
}
function rxMessages(b, wf, o) {
  const v = vars(b, wf, o), m = [];
  if (o.prescription) m.push(text(fill(wf.templates.rx, v)));
  if (o.prescription_url) m.push({ type: 'document', url: o.prescription_url, filename: decodeURIComponent((o.prescription_url.split('?')[0].split('/').pop() || '')) || `${wf.rx_label}.pdf`, caption: `${b.name} - ${wf.rx_label}` });
  return m;
}
async function deliver(b, phone, msgs, opts) { for (const m of msgs) await T.send(b, phone, m, opts); }
async function notifyStatus(b, o, prev, opts) {
  if (!o.customer_phone || !effective(b).enabled) return [];
  const msgs = await statusMessages(b, o, prev);
  await deliver(b, T.norm(o.customer_phone), msgs, opts);
  return msgs;
}
async function markPaid(b, o, amount, opts) {
  const paid = Math.min(Number(o.amount || amount), Number(o.paid_amount || 0) + amount), full = paid >= Number(o.amount || 0) - 0.5;
  const status = o.status === 'pending' ? 'confirmed' : o.status;
  const n = (await q('update orders set paid_amount=$2, payment_status=$3, status=$4 where id=$1 returning *', [o.id, paid, full ? 'paid' : 'partial', status])).rows[0];
  if (o.customer_phone && effective(b).enabled) {
    const v = vars(b, effective(b), n), msgs = [text(fill(effective(b).templates.paid, { ...v, amount }))];
    if (o.status === 'pending') msgs.push(...await statusMessages(b, n, 'pending'));
    await deliver(b, T.norm(o.customer_phone), msgs, opts);
  }
  return n;
}

// ---------- AI helpers ----------
async function faq(b, wf, q0) {
  const p = b.ai_profile || {};
  const r = await llm.json('chat', `BUSINESS: ${b.name} (${b.type}) in ${b.city || 'India'}. ${p.summary || ''}
Hours: ${wf.hours.start}-${wf.hours.end}. Services/prices: ${JSON.stringify((wf.services.length ? wf.services : wf.catalog).slice(0, 12))}. Address: ${wf.address || 'not set'}.
CUSTOMER MESSAGE: "${q0.slice(0, 400)}"
Reply as the business's WhatsApp assistant in the customer's language (Hinglish/English/Hindi), max 50 words, friendly. Use only the facts above, never invent prices or timings. NEVER give medical advice or diagnosis: for health questions say the doctor will help and suggest booking. If you cannot answer or the customer wants a person, set needs_human true.
Return JSON {"reply":"","needs_human":false}`, { b, max: 400 });
  return r?.data && typeof r.data.reply === 'string' ? r.data : null;
}
function matchCatalog(t, cat) {
  const low = t.toLowerCase(), items = [];
  for (const c of cat) {
    const n = c.name.toLowerCase(), i = low.indexOf(n); if (i < 0) continue;
    const b4 = low.slice(Math.max(0, i - 8), i).match(/(\d+)\s*(?:x|×|nos?|pcs?)?\s*$/), af = low.slice(i + n.length, i + n.length + 8).match(/^\s*(?:x|×)\s*(\d+)/);
    items.push({ name: c.name, price: Number(c.price) || 0, qty: Math.min(50, Math.max(1, +(b4?.[1] || af?.[1] || 1))) });
  }
  return items;
}
async function parseOrder(b, wf, t) {
  let items = matchCatalog(t, wf.catalog);
  if (items.length) return items;
  const r = await llm.json('chat', `MENU: ${JSON.stringify(wf.catalog.map(c => c.name))}\nCUSTOMER ORDER: "${t.slice(0, 300)}"\nMap the order to menu items only. Return JSON {"items":[{"name":"exact menu name","qty":1}]}. Empty list if nothing matches.`, { b, max: 300 });
  for (const it of r?.data?.items || []) {
    const c = wf.catalog.find(c => c.name.toLowerCase() === String(it.name).toLowerCase()) || wf.catalog.find(c => String(it.name).toLowerCase().includes(c.name.toLowerCase()));
    if (c) items.push({ name: c.name, price: Number(c.price) || 0, qty: Math.min(50, Math.max(1, +it.qty || 1)) });
  }
  return items;
}

// ---------- main inbound handler ----------
async function inbound(ev, { capture } = {}) {
  const phone = T.norm(ev.phone), msg = String(ev.text || '').trim().slice(0, 1000), btn = ev.button || null, low = msg.toLowerCase();
  if (ev.waId && (await q('select 1 from wa_messages where wa_id=$1', [ev.waId])).rowCount) return { out: [], dup: true };
  let sess = (await q('select * from wa_sessions where phone=$1', [phone])).rows[0];
  if (!sess) sess = (await q('insert into wa_sessions(phone,name) values($1,$2) returning *', [phone, ev.name || null])).rows[0];
  else if (ev.name && ev.name !== sess.name) { await q('update wa_sessions set name=$2 where phone=$1', [phone, ev.name]); sess.name = ev.name; }
  let b = ev.businessId ? (await q('select * from businesses where id=$1', [ev.businessId])).rows[0] : await detectBusiness(msg); const hinted = !!(b && !ev.businessId) || false;
  if (!b && sess.business_id) b = (await q('select * from businesses where id=$1', [sess.business_id])).rows[0];
  if (!b) { const en = (await q("select * from businesses where (workflow->>'enabled')='true' order by id limit 2")).rows; if (en.length === 1) b = en[0]; }
  if (!b) { if (!capture) await T.sendRaw(phone, text('Namaste! 👋 Please open the booking link shared by the business to start.')); return { out: [], unrouted: true }; }
  const wf = effective(b); if (ev.force) wf.enabled = true;
  await T.log(b, phone, 'in', btn ? 'button' : 'text', btn ? `[button] ${btn} ${msg}` : msg, ev.waId, 'received');
  if (!wf.enabled) return { out: [], disabled: true };
  await upsertLead(b, phone, sess.name);
  const wantsMenu = hinted || MENU_WORDS.has(low) || btn === 'menu';
  if (sess.paused_until && new Date(sess.paused_until) > new Date()) {
    if (!wantsMenu) return { out: [], paused: true };
    await q('update wa_sessions set paused_until=null where phone=$1', [phone]);
  }
  const out = [], say = m => out.push(m), name = sess.name || '';
  let st = wantsMenu || !sess.state?.step ? { step: 'menu' } : sess.state;
  const hasAppt = wf.kinds.includes('appointment'), hasOrder = wf.kinds.includes('order');

  const menu = () => {
    const b3 = []; if (hasOrder) b3.push(['order', wf.menu_order]); if (hasAppt) b3.push(['book', wf.menu_book]);
    b3.push(['my', 'My bookings']); if (b3.length < 3) b3.push(['talk', 'Talk to us']);
    say(btns(fill(wf.templates.greeting, vars(b, wf, { customer_name: name })), b3.slice(0, 3))); st = { step: 'menu' };
  };
  const askService = () => {
    st = { ...st, step: 'svc' };
    say({ type: 'list', text: wf.service_prompt, button: 'Choose', title: 'Options', rows: wf.services.slice(0, 10).map((s, i) => ['svc:' + i, s.name, [s.price ? '₹' + s.price : '', s.minutes ? s.minutes + ' min' : ''].filter(Boolean).join(' · ')]) });
  };
  const askDate = async () => {
    const ds = await openDates(b, wf);
    if (!ds.length) { say(text('Sorry, no slots are open right now. Reply TALK to chat with our team, or try again tomorrow.')); st = { step: 'menu' }; return; }
    st = { ...st, step: 'date' };
    say({ type: 'list', text: 'Pick a date 📅', button: 'Choose date', title: 'Dates', rows: ds.map(d => ['date:' + d.ds, d.label, d.count + ' slots open']) });
  };
  const askTime = async (ds, page = 0) => {
    const all = await freeSlots(b, wf, ds);
    if (!all.length) { say(text('That day just filled up. Please pick another date.')); return askDate(); }
    const slice = all.slice(page * 9, page * 9 + 9), rows = slice.map(t => ['time:' + t, hhmm12(t)]);
    if (all.length > (page + 1) * 9) rows.push(['more:' + (page + 1), 'More times ➡️']);
    st = { ...st, step: 'time', date: ds };
    say({ type: 'list', text: `Pick a time on ${fmtDate(fromIST(ds, '12:00'))} 🕒`, button: 'Choose time', title: 'Times', rows });
  };
  const askConfirm = () => {
    const svc = wf.services[st.svc || 0], when = fromIST(st.date, st.time), price = Number(svc?.price) || 0;
    st.step = 'confirm';
    say(btns(`Please confirm:\n${svc ? '• ' + svc.name + '\n' : ''}• 📅 ${fmtDate(when)} at ${fmtTime(when)}${price ? `\n• Fee: ₹${price}` : ''}${wf.address ? `\n• 📍 ${wf.address}` : ''}`, [['ok', 'Confirm ✅'], ['change', 'Change']]));
  };
  const createAppt = async () => {
    const when = fromIST(st.date, st.time), svc = wf.services[st.svc || 0] || { name: wf.label }, price = Number(svc.price) || 0;
    if (!(await freeSlots(b, wf, st.date)).includes(st.time) && !st.resched) { say(text('Sorry, that slot was just taken. Let us pick another time.')); return askTime(st.date); }
    if (st.resched) {
      const o = (await q('update orders set scheduled_at=$2, reminders=$3 where id=$1 and business_id=$4 returning *', [st.resched, when, '{}', b.id])).rows[0];
      if (o) { say(text(fill('🔁 Rescheduled!\n📅 {date} at {time}\n{address}', vars(b, wf, o)))); st = { step: 'menu' }; return; }
    }
    const advance = wf.pay_timing === 'before' ? Math.round(price * (wf.advance_pct || 0) / 100) : 0, needPay = advance > 0 && await paymentsOn();
    const o = (await q(`insert into orders(business_id,customer_name,customer_phone,items,amount,status,source,scheduled_at) values($1,$2,$3,$4,$5,$6,'whatsapp',$7) returning *`,
      [b.id, name || null, phone, svc.name, price, needPay ? 'pending' : (wf.auto_confirm ? 'confirmed' : 'pending'), when])).rows[0];
    await setLead(b, phone, 'qualified');
    if (needPay) {
      const link = await payLink(b, o, advance);
      if (link) say(text(fill(wf.templates.pay_request, { ...vars(b, wf, o), amount: advance, purpose: `to confirm your slot (held for ${wf.hold_minutes} min)`, link })));
      else { await q("update orders set status='confirmed' where id=$1", [o.id]); o.status = 'confirmed'; say(...await statusMessages(b, o, 'pending')); }
    } else if (o.status === 'confirmed') for (const m of await statusMessages(b, o, 'pending')) say(m);
    else say(text('✅ Request received! We will confirm your slot shortly.'));
    if (o.status === 'confirmed' && wf.pay_timing === 'after' && price > 0) say(text(`Fee ₹${price} - you can pay after the visit.`));
    st = { step: 'menu' };
  };
  const showMine = async () => {
    const rows = (await q("select * from orders where business_id=$1 and customer_phone=$2 and status in ('pending','confirmed','preparing','ready') order by id desc limit 3", [b.id, phone])).rows;
    if (!rows.length) { say(btns('You have no active bookings.', hasAppt ? [['book', wf.menu_book], ['menu', 'Menu']] : [['order', wf.menu_order], ['menu', 'Menu']])); return; }
    const lines = rows.map(o => o.scheduled_at ? `• #${o.id} ${o.items} - ${fmtDate(new Date(o.scheduled_at))} ${fmtTime(new Date(o.scheduled_at))} (${o.status})` : `• #${o.id} ${o.items} - ₹${Number(o.amount)} (${o.status})`);
    const f = rows[0];
    say(btns('Your bookings:\n' + lines.join('\n'), f.scheduled_at ? [['resched:' + f.id, 'Reschedule'], ['cancel:' + f.id, 'Cancel'], ['menu', 'Menu']] : [['cancel:' + f.id, 'Cancel order'], ['menu', 'Menu']]));
  };
  const createOrder = async (mode, addr) => {
    const total = st.items.reduce((s, i) => s + i.qty * i.price, 0), desc = st.items.map(i => `${i.qty} x ${i.name}`).join(', ') || st.free;
    const online = wf.order_pay === 'online' && total > 0 && await paymentsOn();
    const o = (await q(`insert into orders(business_id,customer_name,customer_phone,items,amount,status,source,notes) values($1,$2,$3,$4,$5,$6,'whatsapp',$7) returning *`,
      [b.id, name || null, phone, desc, total, online || total === 0 ? 'pending' : 'confirmed', [mode, addr].filter(Boolean).join(': ')])).rows[0];
    await setLead(b, phone, 'qualified');
    if (online) { const link = await payLink(b, o, total); say(text(link ? fill(wf.templates.pay_request, { ...vars(b, wf, o), amount: total, purpose: `to confirm order #${o.id} (${desc})`, link }) : 'Order received. We will share the payment link shortly.')); }
    else if (total === 0) say(text(`📝 Order #${o.id} received: ${desc}\nOur team will confirm the total shortly.`));
    else for (const m of await statusMessages(b, o, 'pending')) say(m);
    st = { step: 'menu' };
  };
  const startOrder = () => {
    st = { step: 'items' };
    say(text(wf.catalog.length ? `🍽️ Our menu:\n${wf.catalog.map(c => `• ${c.name} - ₹${c.price}`).join('\n')}\n\nType your order, e.g. "2 ${wf.catalog[0].name}${wf.catalog[1] ? ', 1 ' + wf.catalog[1].name : ''}"` : 'What would you like to order? Type the items and quantity.'));
  };
  const handoff = async () => { await q("update wa_sessions set paused_until=now()+interval '2 hours' where phone=$1", [phone]); say(text('👍 Our team will reply here shortly. Type MENU anytime to return to the assistant.')); st = { step: 'menu', handoff: true }; };

  // ---- dispatch ----
  const id = btn || '';
  if (st.step === 'menu' && wantsMenu) menu();
  else if (id === 'book' || (st.step === 'menu' && hasAppt && /\b(book|appointment|slot|visit|trial|demo|table)\b/.test(low))) {
    if (wf.services.length > 1) askService(); else { st = { step: 'date', svc: 0 }; await askDate(); }
  }
  else if (id === 'order' || (st.step === 'menu' && hasOrder && /\b(order|menu|food|buy|delivery)\b/.test(low))) startOrder();
  else if (id === 'my' || (st.step === 'menu' && /\b(my booking|my appointment|status|reschedule|cancel)\b/.test(low))) await showMine();
  else if (id === 'talk' || /^(talk|human|agent|call me)\b/.test(low)) await handoff();
  else if (id.startsWith('resched:')) { st = { step: 'date', svc: 0, resched: +id.split(':')[1] }; await askDate(); }
  else if (id.startsWith('cancel:')) say(btns('Do you want to cancel this booking?', [['cancelok:' + id.split(':')[1], 'Yes, cancel'], ['menu', 'No, keep it']]));
  else if (id.startsWith('cancelok:')) {
    const o = (await q("update orders set status='cancelled' where id=$1 and business_id=$2 and customer_phone=$3 and status in ('pending','confirmed') returning *", [id.split(':')[1], b.id, phone])).rows[0];
    if (o) for (const m of await statusMessages(b, o, 'confirmed')) say(m); else say(text('That booking can no longer be cancelled.'));
    st = { step: 'menu' };
  }
  else if (st.step === 'svc' && id.startsWith('svc:')) { st = { ...st, svc: +id.split(':')[1], step: 'date' }; await askDate(); }
  else if (st.step === 'date' && id.startsWith('date:')) await askTime(id.slice(5));
  else if (st.step === 'time' && id.startsWith('more:')) await askTime(st.date, +id.slice(5));
  else if (st.step === 'time' && id.startsWith('time:')) { st.time = id.slice(5); askConfirm(); }
  else if (st.step === 'confirm' && id === 'ok') await createAppt();
  else if (st.step === 'confirm' && id === 'change') await askDate();
  else if (st.step === 'items' && msg) {
    if (!wf.catalog.length) { st = { step: 'oconfirm', items: [], free: msg }; say(btns(`Your order: ${msg}`, [['ook', 'Confirm ✅'], ['oedit', 'Change']])); }
    else {
      const items = await parseOrder(b, wf, msg);
      if (!items.length) say(text('Sorry, I could not match that to our menu. Please type items from the menu with quantity, e.g. "2 ' + wf.catalog[0].name + '".'));
      else { st = { step: 'oconfirm', items }; const total = items.reduce((s, i) => s + i.qty * i.price, 0); say(btns(`Your order:\n${items.map(i => `• ${i.qty} x ${i.name} - ₹${i.qty * i.price}`).join('\n')}\nTotal: ₹${total}`, [['ook', 'Confirm ✅'], ['oedit', 'Change']])); }
    }
  }
  else if (st.step === 'oconfirm' && id === 'oedit') startOrder();
  else if (st.step === 'oconfirm' && id === 'ook') { st.step = 'mode'; say(btns('How would you like to receive it?', hasAppt && b.type === 'restaurant' ? [['mode:delivery', 'Delivery'], ['mode:pickup', 'Pickup'], ['mode:dine', 'Dine-in']] : [['mode:delivery', 'Delivery'], ['mode:pickup', 'Pickup']])); }
  else if (st.step === 'mode' && id.startsWith('mode:')) { const mode = id.slice(5); if (mode === 'delivery') { st.mode = mode; st.step = 'addr'; say(text('📍 Please type your full delivery address.')); } else await createOrder(mode, ''); }
  else if (st.step === 'addr' && msg) await createOrder('delivery', msg.slice(0, 300));
  else if (st.step === 'menu' || !st.step) {
    const a = msg ? await faq(b, wf, msg) : null;
    if (a?.needs_human) { say(text(a.reply || '')); await handoff(); }
    else if (a?.reply) { say(text(a.reply)); say(btns('Anything else?', [...(hasAppt ? [['book', wf.menu_book]] : []), ...(hasOrder ? [['order', wf.menu_order]] : []), ['menu', 'Menu']].slice(0, 3))); }
    else menu();
  }
  else { say(text('Please choose one of the options above, or type MENU to start again.')); }

  await q('update wa_sessions set state=$2, business_id=$3, updated_at=now() where phone=$1', [phone, JSON.stringify(st), b.id]);
  await deliver(b, phone, out, { capture });
  return { out, business: b.id };
}

module.exports = { inbound, notifyStatus, statusMessages, markPaid, rxMessages, deliver, freeSlots, openDates, fromIST, parts, fmtDate, fmtTime, vars };
