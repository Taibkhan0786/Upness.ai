// WhatsApp Cloud API transport. With capture[] it records instead of sending (simulator / tests).
const { q } = require('../db');
const S = require('../settings');

const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const norm = p => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 11 && d.startsWith('0')) d = d.slice(1); if (d.length === 10) d = '91' + d; return d; };

function summarize(m) {
  if (m.type === 'text') return m.text;
  if (m.type === 'buttons') return `${m.text} [${m.buttons.map(b => b[1]).join(' | ')}]`;
  if (m.type === 'list') return `${m.text} [${m.rows.map(r => r[1]).join(' | ')}]`;
  if (m.type === 'document') return `📎 ${m.caption || m.filename || 'document'} ${m.url}`;
  return '';
}
function payload(to, m) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  if (m.type === 'text') return { ...base, type: 'text', text: { body: clip(m.text, 4000), preview_url: true } };
  if (m.type === 'buttons') return { ...base, type: 'interactive', interactive: { type: 'button', body: { text: clip(m.text, 1000) }, action: { buttons: m.buttons.slice(0, 3).map(([id, title]) => ({ type: 'reply', reply: { id: clip(id, 200), title: clip(title, 20) } })) } } };
  if (m.type === 'list') return { ...base, type: 'interactive', interactive: { type: 'list', body: { text: clip(m.text, 1000) }, action: { button: clip(m.button || 'Choose', 20), sections: [{ title: clip(m.title || 'Options', 24), rows: m.rows.slice(0, 10).map(([id, title, desc]) => ({ id: clip(id, 200), title: clip(title, 24), ...(desc ? { description: clip(desc, 72) } : {}) })) }] } } };
  if (m.type === 'document') return { ...base, type: 'document', document: { link: m.url, filename: clip(m.filename || 'document.pdf', 100), caption: clip(m.caption || '', 900) } };
  throw new Error('bad message type');
}
async function meta(body) {
  const token = await S.secret('whatsapp_access_token'), pid = await S.secret('whatsapp_phone_number_id');
  if (!token || !pid) return { ok: false, error: 'WhatsApp credentials not set in admin' };
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pid)}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: d.error?.message || 'HTTP ' + r.status, code: d.error?.code };
    return { ok: true, id: d.messages?.[0]?.id };
  } catch (e) { return { ok: false, error: e.message }; }
}
async function log(b, phone, dir, kind, body, waId, status, metaObj) {
  await q('insert into wa_messages(business_id,phone,direction,kind,body,wa_id,status,meta) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing',
    [b.id, phone, dir, kind, clip(body, 3000), waId || null, status || null, JSON.stringify(metaObj || {})]).catch(e => console.error('wa log', e.message));
}
async function send(b, phone, m, { capture } = {}) {
  const text = summarize(m);
  if (capture) { capture.push(m); await log(b, phone, 'out', m.type, text, null, 'sim'); return true; }
  let r = await meta(payload(phone, m));
  if (!r.ok && r.code === 131047) { // outside the 24h window: Meta only allows approved templates
    const w = (await S.config()).whatsapp || {};
    if (w.template_name) r = await meta({ messaging_product: 'whatsapp', to: phone, type: 'template', template: { name: w.template_name, language: { code: w.template_lang || 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: clip(text.replace(/\s*\n+\s*/g, ' | '), 900) }] }] } });
  }
  await log(b, phone, 'out', m.type, text, r.id, r.ok ? 'sent' : 'not_sent', r.ok ? {} : { error: r.error });
  return r.ok;
}
async function sendRaw(phone, m) { return (await meta(payload(phone, m))).ok; }
module.exports = { send, sendRaw, log, norm, summarize, meta, clip };
