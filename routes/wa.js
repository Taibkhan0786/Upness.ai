const crypto = require('crypto');
const { q } = require('../lib/db');
const S = require('../lib/settings');
const int = require('../lib/integrations');
const E = require('../lib/wa/engine');
const T = require('../lib/wa/transport');
const { effective, BASE_TEMPLATES, T: TYPES } = require('../lib/wa/workflows');

const okSig = (raw, secret, got, prefix = '') => {
  if (!secret || !got) return false;
  const exp = prefix + crypto.createHmac('sha256', secret).update(raw || Buffer.alloc(0)).digest('hex');
  return exp.length === String(got).length && crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(String(got)));
};

async function processWhatsApp(body) {
  for (const en of body.entry || []) for (const ch of en.changes || []) {
    const v = ch.value || {}, names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name]));
    for (const st of v.statuses || []) {
      await q('update wa_messages set status=$2, meta=meta || $3::jsonb where wa_id=$1', [st.id, st.status, JSON.stringify(st.errors ? { error: st.errors[0]?.title } : {})]).catch(() => { });
    }
    for (const m of v.messages || []) {
      try {
        let text = '', button = null;
        if (m.type === 'text') text = m.text?.body || '';
        else if (m.type === 'interactive') { const r = m.interactive?.button_reply || m.interactive?.list_reply; button = r?.id || null; text = r?.title || ''; }
        else if (m.type === 'button') { button = m.button?.payload || null; text = m.button?.text || ''; }
        else { await T.sendRaw(m.from, { type: 'text', text: 'Sorry, I can read text messages only. Please type your message or reply MENU.' }); continue; }
        await E.inbound({ phone: m.from, text, button, name: names[m.from], waId: m.id });
      } catch (e) { console.error('wa inbound', e.message); }
    }
  }
}

module.exports = function (app, { auth, biz, h, httpErr, limit }) {
  // ---- Meta webhook ----
  app.get('/api/webhooks/whatsapp', h(async (req, res) => {
    const t = await S.secret('whatsapp_verify_token');
    if (req.query['hub.mode'] === 'subscribe' && t && req.query['hub.verify_token'] === t) return res.status(200).send(String(req.query['hub.challenge']));
    res.sendStatus(403);
  }));
  app.post('/api/webhooks/whatsapp', async (req, res) => {
    const secret = await S.secret('whatsapp_app_secret').catch(() => '');
    if (!okSig(req.rawBody, secret, req.headers['x-hub-signature-256'], 'sha256=')) return res.sendStatus(403);
    res.sendStatus(200);
    processWhatsApp(req.body || {}).catch(e => console.error('wa webhook', e.message));
  });

  // ---- Razorpay webhook: payment link paid -> confirm booking + receipt on WhatsApp ----
  app.post('/api/webhooks/razorpay', async (req, res) => {
    const secret = await S.secret('razorpay_webhook_secret').catch(() => '');
    if (!okSig(req.rawBody, secret, req.headers['x-razorpay-signature'])) return res.sendStatus(403);
    res.sendStatus(200);
    try {
      const ev = req.body || {}; if (ev.event !== 'payment_link.paid') return;
      const pl = ev.payload?.payment_link?.entity || {}, m = /^up_(\d+)_/.exec(pl.reference_id || '');
      if (!m) return;
      const o = (await q('select * from orders where id=$1', [m[1]])).rows[0]; if (!o) return;
      const rem = o.reminders || {}, seen = rem.paid_links || [];
      if (seen.includes(pl.id)) return;
      await q('update orders set reminders=$2 where id=$1', [o.id, JSON.stringify({ ...rem, paid_links: [...seen, pl.id] })]);
      const b = (await q('select * from businesses where id=$1', [o.business_id])).rows[0];
      await E.markPaid(b, o, Number(pl.amount_paid || pl.amount || 0) / 100);
    } catch (e) { console.error('razorpay webhook', e.message); }
  });

  // ---- owner: workflow settings ----
  app.get('/api/b/:bid/wa', auth, biz, h(async (req, res) => {
    const [st, cfg] = await Promise.all([int.status(), S.config()]);
    const disp = String(cfg.whatsapp?.display_number || '').replace(/\D/g, '');
    res.json({ wf: effective(req.biz), saved: req.biz.workflow || {}, defaults: BASE_TEMPLATES, kinds: (TYPES[req.biz.type] || TYPES.other).kinds, platform: st.whatsapp, link: disp ? `https://wa.me/${disp}?text=${encodeURIComponent('Hi ' + req.biz.slug)}` : null, slug: req.biz.slug });
  }));
  app.put('/api/b/:bid/wa', auth, biz, h(async (req, res) => {
    const d = req.body || {}, w = {}, num = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo)), hm = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (d.enabled !== undefined) w.enabled = !!d.enabled;
    if (d.hours) { if (!hm(d.hours.start) || !hm(d.hours.end) || d.hours.start >= d.hours.end) throw httpErr(400, 'Working hours: start must be before end (HH:MM)'); w.hours = { start: d.hours.start, end: d.hours.end }; }
    if (d.break) { const e = !d.break.start && !d.break.end; if (!e && (!hm(d.break.start) || !hm(d.break.end))) throw httpErr(400, 'Break time must be HH:MM'); w.break = e ? { start: '', end: '' } : { start: d.break.start, end: d.break.end }; }
    if (Array.isArray(d.days)) w.days = d.days.map(Number).filter(x => x >= 1 && x <= 7);
    if (d.slot_minutes !== undefined) w.slot_minutes = num(d.slot_minutes, 5, 240);
    if (d.capacity !== undefined) w.capacity = num(d.capacity, 1, 50);
    if (d.lead_minutes !== undefined) w.lead_minutes = num(d.lead_minutes, 0, 1440);
    if (d.hold_minutes !== undefined) w.hold_minutes = num(d.hold_minutes, 15, 1440);
    if (d.followup_hours !== undefined) w.followup_hours = num(d.followup_hours, 1, 2160);
    if (d.advance_pct !== undefined) w.advance_pct = num(d.advance_pct, 0, 100);
    if (['none', 'before', 'after'].includes(d.pay_timing)) w.pay_timing = d.pay_timing;
    if (['online', 'cod'].includes(d.order_pay)) w.order_pay = d.order_pay;
    if (d.auto_confirm !== undefined) w.auto_confirm = !!d.auto_confirm;
    if (d.address !== undefined) w.address = String(d.address).slice(0, 200);
    if (Array.isArray(d.reminders)) w.reminders = d.reminders.map(Number).filter(n => n > 0 && n <= 10080).slice(0, 4);
    const item = x => ({ name: String(x.name || '').trim().slice(0, 60), price: Math.max(0, Number(x.price) || 0), ...(x.minutes ? { minutes: num(x.minutes, 1, 600) } : {}) });
    if (Array.isArray(d.services)) w.services = d.services.map(item).filter(x => x.name).slice(0, 10);
    if (Array.isArray(d.catalog)) w.catalog = d.catalog.map(item).filter(x => x.name).slice(0, 60).map(({ name, price }) => ({ name, price }));
    if (d.templates && typeof d.templates === 'object') { w.templates = {}; for (const k of Object.keys(BASE_TEMPLATES)) if (typeof d.templates[k] === 'string' && d.templates[k].trim()) w.templates[k] = d.templates[k].slice(0, 700); }
    const next = { ...(req.biz.workflow || {}), ...w };
    if (w.templates) next.templates = { ...(req.biz.workflow?.templates || {}), ...w.templates };
    const { rows } = await q('update businesses set workflow=$2 where id=$1 returning *', [req.biz.id, JSON.stringify(next)]);
    res.json({ ok: true, wf: effective(rows[0]) });
  }));

  // ---- owner: inbox, manual reply, test chat ----
  app.get('/api/b/:bid/wa/conversations', auth, biz, h(async (req, res) => {
    res.json((await q(`select m.phone, m.direction, m.body, m.created_at, m.status, s.name, (s.paused_until>now()) human
      from (select distinct on (phone) * from wa_messages where business_id=$1 order by phone, id desc) m
      left join wa_sessions s on s.phone=m.phone order by m.id desc limit 50`, [req.biz.id])).rows);
  }));
  app.get('/api/b/:bid/wa/messages', auth, biz, h(async (req, res) => {
    res.json((await q('select id,direction,kind,body,status,created_at from (select * from wa_messages where business_id=$1 and phone=$2 order by id desc limit 100) x order by id', [req.biz.id, T.norm(req.query.phone)])).rows);
  }));
  app.post('/api/b/:bid/wa/send', auth, biz, limit('wasend', 120, 3600e3), h(async (req, res) => {
    const phone = T.norm(req.body?.phone), t = String(req.body?.text || '').trim().slice(0, 1500);
    if (phone.length < 11 || !t) throw httpErr(400, 'Phone and message required');
    const sent = await T.send(req.biz, phone, { type: 'text', text: t });
    await q(`insert into wa_sessions(phone,business_id,paused_until) values($1,$2,now()+interval '2 hours') on conflict(phone) do update set paused_until=now()+interval '2 hours', business_id=$2`, [phone, req.biz.id]);
    res.json({ ok: true, sent });
  }));
  app.post('/api/b/:bid/wa/simulate', auth, biz, limit('wasim', 300, 3600e3), h(async (req, res) => {
    const d = req.body || {}, phone = d.phone ? T.norm(d.phone) : '919000000001';
    const capture = [], r = await E.inbound({ phone, text: String(d.text || ''), button: d.button || null, name: d.name || 'Test Patient', businessId: req.biz.id, force: true }, { capture });
    res.json({ out: capture, phone, paused: !!r.paused });
  }));
  app.post('/api/b/:bid/orders/:id/prescription', auth, biz, h(async (req, res) => {
    const o0 = (await q('select * from orders where id=$1 and business_id=$2', [req.params.id, req.biz.id])).rows[0];
    if (!o0) throw httpErr(404, 'Not found');
    const url = String(req.body?.url || '').trim();
    if (url && !/^https:\/\//i.test(url)) throw httpErr(400, 'Link must start with https://');
    const o = (await q('update orders set prescription=$2, prescription_url=$3 where id=$1 returning *', [o0.id, String(req.body?.text || '').slice(0, 3000) || null, url || null])).rows[0];
    let sent = false;
    if (req.body?.send && o.customer_phone) { const msgs = E.rxMessages(req.biz, effective(req.biz), o); if (!msgs.length) throw httpErr(400, 'Add the prescription text or a file link first'); await E.deliver(req.biz, T.norm(o.customer_phone), msgs); sent = true; }
    res.json({ order: o, sent });
  }));
};
