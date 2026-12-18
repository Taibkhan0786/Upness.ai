// WhatsApp Business messaging: Meta WhatsApp Cloud API (official) with a generic
// third-party API fallback. Each business connects its own number from Settings:
// Meta app id + secret + phone number id + access token, or a third-party endpoint.
const S = require('./settings');
const { q } = require('./db');

// ---------- helpers ----------
const cleanPhone = p => {
  const d = String(p || '').replace(/[^\d]/g, '');
  if (!d) return '';
  return (d.length === 10 ? '91' + d : d).replace(/^0+(?=\d{10,})/, '');
};

// ---------- connection state (per business) ----------
async function connection(bid) {
  const { rows } = await q('select * from whatsapp_connections where business_id=$1', [bid]);
  const c = rows[0] || null;
  if (!c) return null;
  const out = { ...c };
  delete out.token; // never expose
  return out;
}

async function saveConnection(bid, patch) {
  const allowed = ['provider', 'phone_number_id', 'waba_id', 'display_phone', 'app_id', 'app_secret', 'token', 'third_party_url', 'third_party_key', 'verified_template', 'status'];
  const cur = (await q('select * from whatsapp_connections where business_id=$1', [bid])).rows[0] || {};
  const next = { ...cur };
  for (const k of allowed) if (patch[k] !== undefined && patch[k] !== '') {
    next[k] = k === 'token' || k === 'app_secret' || k === 'third_party_key' ? String(patch[k]).trim() : String(patch[k]).trim();
  }
  // allow clearing secrets with explicit null
  for (const k of ['token', 'app_secret', 'third_party_key']) if (patch[k] === null) next[k] = null;
  if (!next.provider) next.provider = 'meta';
  await q(`insert into whatsapp_connections(business_id,provider,phone_number_id,waba_id,display_phone,app_id,app_secret,token,third_party_url,third_party_key,status)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict (business_id) do update set provider=$2, phone_number_id=coalesce($3,whatsapp_connections.phone_number_id), waba_id=coalesce($4,whatsapp_connections.waba_id),
      display_phone=coalesce($5,whatsapp_connections.display_phone), app_id=coalesce($6,whatsapp_connections.app_id), app_secret=coalesce($7,whatsapp_connections.app_secret),
      token=coalesce($8,whatsapp_connections.token), third_party_url=coalesce($9,whatsapp_connections.third_party_url), third_party_key=coalesce($10,whatsapp_connections.third_party_key),
      status=$11, updated_at=now()`,
    [bid, next.provider, next.phone_number_id || null, next.waba_id || null, next.display_phone || null, next.app_id || null, next.app_secret || null,
      next.token || null, next.third_party_url || null, next.third_party_key || null, next.status || 'pending']);
  return connection(bid);
}

async function setStatus(bid, status, note) {
  await q('update whatsapp_connections set status=$2, last_check=now(), last_check_note=$3 where business_id=$1', [bid, status, note ? String(note).slice(0, 300) : null]);
}

// ---------- send ----------
async function sendMeta(c, to, text) {
  if (!c.token || !c.phone_number_id) throw Object.assign(new Error('Meta token or phone number id missing'), { status: 400 });
  const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.phone_number_id)}/messages`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { preview_url: false, body: String(text).slice(0, 4000) } })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = d.error?.message || ('HTTP ' + r.status);
    throw Object.assign(new Error('Meta: ' + msg), { status: 400 });
  }
  return { id: d.messages?.[0]?.id || null, provider: 'meta' };
}

async function sendThirdParty(c, to, text) {
  if (!c.third_party_url) throw Object.assign(new Error('Third-party API URL missing'), { status: 400 });
  let u; try { u = new URL(c.third_party_url); } catch { throw Object.assign(new Error('Third-party API URL is not valid'), { status: 400 }); }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Third-party API URL must be http(s)'), { status: 400 });
  const headers = { 'Content-Type': 'application/json' };
  if (c.third_party_key) headers['Authorization'] = 'Bearer ' + c.third_party_key;
  let r;
  try {
    r = await fetch(c.third_party_url, {
      method: 'POST', signal: AbortSignal.timeout(20000), headers,
      body: JSON.stringify({ to, text: String(text).slice(0, 4000), phone_number_id: c.phone_number_id || undefined })
    });
  } catch (e) { throw Object.assign(new Error('Third-party endpoint unreachable: ' + e.message), { status: 400 }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Third-party: ' + (d.error || 'HTTP ' + r.status)), { status: 400 });
  return { id: d.id || d.message_id || null, provider: 'third-party' };
}

// Send a WhatsApp message for a business. Logs every attempt into whatsapp_messages.
async function sendBusiness(bid, to, text, kind = 'manual', ref = null) {
  const phone = cleanPhone(to);
  if (!phone) throw Object.assign(new Error('No WhatsApp phone number'), { status: 400 });
  const c = (await q('select * from whatsapp_connections where business_id=$1', [bid])).rows[0];
  if (!c) throw Object.assign(new Error('Connect WhatsApp for this business first (Settings → WhatsApp)'), { status: 400 });
  const fn = c.provider === 'third_party' ? sendThirdParty : sendMeta;
  const t = Date.now();
  try {
    const r = await fn(c, phone, text);
    await q('insert into whatsapp_messages(business_id,to_phone,body,kind,status,provider,msg_id,ref_id,error,ms) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [bid, phone, text, kind, 'sent', r.provider, r.id, ref, null, Date.now() - t]);
    if (c.status !== 'connected') await setStatus(bid, 'connected', 'Message sent');
    return r;
  } catch (e) {
    await q('insert into whatsapp_messages(business_id,to_phone,body,kind,status,provider,ref_id,error,ms) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [bid, phone, text, kind, 'failed', c.provider, ref, String(e.message).slice(0, 300), Date.now() - t]);
    throw e;
  }
}

// Verify a connection by asking Meta for the phone number's details.
async function verify(bid) {
  const c = (await q('select * from whatsapp_connections where business_id=$1', [bid])).rows[0];
  if (!c) throw Object.assign(new Error('Nothing saved yet'), { status: 400 });
  if (c.provider === 'third_party') {
    if (!c.third_party_url) throw Object.assign(new Error('Save the API URL first'), { status: 400 });
    await setStatus(bid, 'connected', 'Third-party endpoint saved. First real send will confirm it.');
    return { ok: true, note: 'Endpoint saved. It is checked on the first message.' };
  }
  if (!c.token || !c.phone_number_id) throw Object.assign(new Error('Save app secret + token + phone number id first'), { status: 400 });
  const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.phone_number_id)}`, {
    headers: { Authorization: 'Bearer ' + c.token }, signal: AbortSignal.timeout(20000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    await setStatus(bid, 'error', d.error?.message || 'HTTP ' + r.status);
    throw Object.assign(new Error(d.error?.message || 'Meta rejected this token/number'), { status: 400 });
  }
  await q('update whatsapp_connections set display_phone=coalesce($2,display_phone), waba_id=coalesce($3,waba_id), verified_name=$4 where business_id=$1',
    [bid, d.display_phone_number, d.id ? String(d.id) : null, (d.verified_name || '').slice(0, 120)]);
  await setStatus(bid, 'connected', 'Verified via Meta API');
  return { ok: true, note: `Connected: ${d.verified_name || d.display_phone_number || 'number'} (${d.quality_rating || 'quality n/a'})` };
}

// ---------- webhook (inbound messages + delivery status) ----------
async function webhookUser(token, body) {
  if (!token || !process.env.WHATSAPP_VERIFY_TOKEN || token !== process.env.WHATSAPP_VERIFY_TOKEN) return null;
  const entry = (body.entry || [])[0], ch = (entry?.changes || [])[0];
  const val = ch?.value || {};
  if (val.metadata?.phone_number_id) {
    const c = (await q('select business_id from whatsapp_connections where phone_number_id=$1', [String(val.metadata.phone_number_id)])).rows[0];
    if (c) return c.business_id;
  }
  const from = (val.messages || [])[0]?.from;
  if (from) {
    const { rows } = await q(`select business_id from appointments where customer_phone=$1 and starts_at>now()-interval '2 days' order by id desc limit 1`, [cleanPhone(from)]);
    if (rows[0]) return rows[0].business_id;
  }
  return null;
}

module.exports = { cleanPhone, connection, saveConnection, verify, sendBusiness, webhookUser, setStatus };
