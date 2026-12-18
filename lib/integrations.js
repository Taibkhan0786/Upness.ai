// Website reading, Google search (Serper) and Razorpay payment links. Keys come from the admin credentials store.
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
  const key = await S.cred('serper_key');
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
  const id = await S.cred('razorpay_key_id'), sec = await S.cred('razorpay_key_secret');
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

// which platform tools are live (shown to users as on/off, never the keys)
async function flags() {
  const st = await S.credStatus(), m = await S.site('models');
  const ai = ['analyze', 'content', 'leads', 'growth', 'research'].some(k => {
    const p = m[k]?.provider; return (p === 'openrouter' && st.openrouter_key.set) || (p === 'gemini' && st.gemini_key.set) || (p === 'anthropic' && st.anthropic_key.set);
  });
  return { ai, research: st.gemini_key.set || st.serper_key.set, serper: st.serper_key.set, voice: st.elevenlabs_key.set, images: st.fal_key.set,
    payments: st.razorpay_key_id.set && st.razorpay_key_secret.set, google: st.google_client_id.set && st.google_client_secret.set };
}
module.exports = { siteText, search, paymentLink, flags };
