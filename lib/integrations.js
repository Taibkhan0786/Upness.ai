// External tools. Every credential comes from admin-managed settings
// (site_settings, encrypted) with env-var fallback - users never hold keys.
const { getKeys } = require('./settings');
const P = require('./providers');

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
  const keys = await getKeys();
  if (!keys.serper_key) return [];
  try { return await P.serperSearch({ key: keys.serper_key, query }); } catch { return []; }
}

async function paymentLink(b, order) {
  const keys = await getKeys();
  if (!keys.razorpay_key_id || !keys.razorpay_key_secret) return null;
  return P.razorpayLink({ keyId: keys.razorpay_key_id, keySecret: keys.razorpay_key_secret, bizName: b.name, order });
}

async function voice(b, text) {
  const keys = await getKeys();
  if (!keys.elevenlabs_key) throw Object.assign(new Error('Voiceover is not enabled yet - ask your Upness admin to connect ElevenLabs'), { status: 400 });
  return P.elevenlabsTTS({
    key: keys.elevenlabs_key,
    voiceId: keys.elevenlabs_voice || '21m00Tcm4TlvDq8ikWAM',
    model: keys.elevenlabs_model || 'eleven_multilingual_v2',
    text
  });
}

// AI cover image for a content script via fal.ai
async function coverImage(b, content) {
  const keys = await getKeys();
  if (!keys.fal_key) throw Object.assign(new Error('AI cover images are not enabled yet - ask your Upness admin to connect fal.ai'), { status: 400 });
  const s = content.script || {};
  const prompt = `Vertical 9:16 social media cover image for a short marketing video titled "${content.title || b.name}". Business: ${b.name}${b.city ? ', ' + b.city : ''}. Hook line: ${(s.hook || '').slice(0, 160)}. Style: bright, modern, professional, eye-catching, high contrast, no text.`;
  return P.falImage({ key: keys.fal_key, model: keys.fal_model || 'fal-ai/flux/schnell', prompt });
}

module.exports = { siteText, search, paymentLink, voice, coverImage };
