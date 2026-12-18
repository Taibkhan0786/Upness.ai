// Third-party tools. Every credential comes from the admin settings (never from end users).
const S = require('./settings');

function isPrivateHost(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '::1' || h === '[::1]' ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
}

async function siteText(url) {
  if (!url) return '';
  try {
    let u = new URL(/^https?:/i.test(url) ? url : 'https://' + url);
    for (let hop = 0; hop < 4; hop++) {
      if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) return '';
      const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'UpnessBot/1.0' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
      const t = await r.text();
      return t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 6000);
    }
  } catch { }
  return '';
}

async function search(query) {
  const key = await S.secret('serper_api_key');
  if (!key) return [];
  try {
    const r = await fetch('https://google.serper.dev/search', {
      method: 'POST', headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl: 'in', num: 8 }), signal: AbortSignal.timeout(15000)
    });
    const d = await r.json();
    return (d.organic || []).slice(0, 8).map(x => ({ title: x.title, snippet: x.snippet, link: x.link }));
  } catch { return []; }
}

async function paymentLink(b, order) {
  const id = await S.secret('razorpay_key_id'), sec = await S.secret('razorpay_key_secret');
  if (!id || !sec) return null;
  const r = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + sec).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: Math.round(Number(order.amount) * 100), currency: 'INR',
      description: `${b.name} - #${order.id}`.slice(0, 250),
      customer: { name: order.customer_name || undefined, contact: order.customer_phone || undefined },
      reference_id: `up_${order.id}_${Date.now()}`
    }),
    signal: AbortSignal.timeout(15000)
  });
  const d = await r.json();
  if (!d.short_url) throw new Error(d.error?.description || 'Razorpay error');
  return d.short_url;
}

async function voice(text) {
  const key = await S.secret('elevenlabs_api_key');
  if (!key) throw Object.assign(new Error('Voiceover is not enabled yet. Please contact support.'), { status: 400 });
  const m = (await S.config()).media;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(m.elevenlabs_voice)}`, {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: text.slice(0, 2500), model_id: m.elevenlabs_model }), signal: AbortSignal.timeout(60000)
  });
  if (!r.ok) throw Object.assign(new Error('Voiceover failed (' + r.status + ')'), { status: 502 });
  return Buffer.from(await r.arrayBuffer());
}

// ---- fal.ai (images + video) ----
const falHost = u => { try { const h = new URL(u).hostname; return h === 'fal.run' || h.endsWith('.fal.run') || h.endsWith('.fal.ai'); } catch { return false; } };
async function falKey() {
  const k = await S.secret('fal_api_key');
  if (!k) throw Object.assign(new Error('AI media is not enabled yet. Please contact support.'), { status: 400 });
  return k;
}
const falUrlOf = o => o?.video?.url || o?.images?.[0]?.url || o?.image?.url || o?.output?.url || null;

async function image(prompt) {
  const key = await falKey(), m = (await S.config()).media;
  const input = { prompt: prompt.slice(0, 900) };
  if (m.image_size) input.image_size = m.image_size;
  const r = await fetch('https://fal.run/' + m.image_model, {
    method: 'POST', headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(90000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Image generation failed: ' + (d.detail?.[0]?.msg || d.detail || r.status)), { status: 502 });
  const url = falUrlOf(d);
  if (!url) throw Object.assign(new Error('Image model returned no image'), { status: 502 });
  return url;
}
async function videoSubmit(prompt) {
  const key = await falKey(), m = (await S.config()).media;
  const r = await fetch('https://queue.fal.run/' + m.video_model, {
    method: 'POST', headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt.slice(0, 900) }), signal: AbortSignal.timeout(30000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.status_url) throw Object.assign(new Error('Video request failed: ' + (d.detail?.[0]?.msg || d.detail || r.status)), { status: 502 });
  return { status_url: d.status_url, response_url: d.response_url, request_id: d.request_id };
}
async function videoPoll(job) {
  if (!falHost(job.status_url) || !falHost(job.response_url)) throw new Error('Bad job');
  const key = await falKey(), h = { Authorization: 'Key ' + key };
  const s = await (await fetch(job.status_url, { headers: h, signal: AbortSignal.timeout(20000) })).json();
  if (s.status === 'COMPLETED') {
    const o = await (await fetch(job.response_url, { headers: h, signal: AbortSignal.timeout(30000) })).json();
    const url = falUrlOf(o);
    return url ? { state: 'ready', url } : { state: 'failed', error: 'No video returned' };
  }
  if (s.status === 'FAILED' || s.error) return { state: 'failed', error: String(s.error || 'Generation failed').slice(0, 200) };
  return { state: 'processing', detail: s.status };
}

// What is configured (booleans only) - safe to show to users.
async function status() {
  const has = async n => !!(await S.secret(n));
  const [or, gem, ant, el, fal, rz, rzs, gid, gsec, serp, wat, wpid] = await Promise.all(['openrouter_api_key', 'gemini_api_key', 'anthropic_api_key', 'elevenlabs_api_key', 'fal_api_key', 'razorpay_key_id', 'razorpay_key_secret', 'google_client_id', 'google_client_secret', 'serper_api_key', 'whatsapp_access_token', 'whatsapp_phone_number_id'].map(has));
  return { ai: or || gem || ant, research: gem || or || ant, voice: el, media: fal, payments: rz && rzs, google: gid && gsec, search: serp, whatsapp: wat && wpid };
}

module.exports = { siteText, search, paymentLink, voice, image, videoSubmit, videoPoll, status, falUrlOf };
