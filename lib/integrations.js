const { dec } = require('./crypto');
const cfg = (b, k, env) => dec((b.integrations || {})[k]) || process.env[env] || '';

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

async function search(b, query) {
  const key = cfg(b, 'serper_key', 'SERPER_API_KEY');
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
  const id = cfg(b, 'razorpay_key_id', 'RAZORPAY_KEY_ID'), sec = cfg(b, 'razorpay_key_secret', 'RAZORPAY_KEY_SECRET');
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

async function voice(b, text) {
  const key = cfg(b, 'elevenlabs_key', 'ELEVENLABS_API_KEY');
  if (!key) throw Object.assign(new Error('Add an ElevenLabs key in Settings first'), { status: 400 });
  const vid = (b.integrations || {}).elevenlabs_voice || process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vid)}`, {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: text.slice(0, 2500), model_id: 'eleven_multilingual_v2' }), signal: AbortSignal.timeout(60000)
  });
  if (!r.ok) throw Object.assign(new Error('ElevenLabs error: ' + (await r.text()).slice(0, 150)), { status: 502 });
  return Buffer.from(await r.arrayBuffer());
}

const has = (b, k, env) => !!cfg(b, k, env);
module.exports = { siteText, search, paymentLink, voice, has, cfg };
