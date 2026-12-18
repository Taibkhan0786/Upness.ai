// fal.ai (images + video) and ElevenLabs (voice). Keys come from the admin credentials store.
const S = require('./settings');
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const falHost = u => { try { const h = new URL(u).hostname; return h.endsWith('.fal.run') || h.endsWith('.fal.ai') || h === 'fal.run'; } catch { return false; } };

async function falKey() { const k = await S.cred('fal_key'); if (!k) throw httpErr(400, 'Image/video generation is not set up yet (admin: add the fal.ai key).'); return k; }
const falHeaders = k => ({ Authorization: 'Key ' + k, 'Content-Type': 'application/json' });

async function image(prompt, size = 'portrait_16_9') {
  const key = await falKey(), m = (await S.site('models')).image;
  const r = await fetch('https://fal.run/' + m.model, { method: 'POST', headers: falHeaders(key),
    body: JSON.stringify({ prompt: String(prompt).slice(0, 900), image_size: size, num_images: 1 }), signal: AbortSignal.timeout(90000) });
  const d = await r.json().catch(() => ({}));
  const url = d.images?.[0]?.url;
  if (!r.ok || !url) throw httpErr(502, 'fal.ai error: ' + String(d.detail?.[0]?.msg || d.detail || d.error || r.status).slice(0, 150));
  return { url, model: m.model };
}
async function videoSubmit(prompt) {
  const key = await falKey(), m = (await S.site('models')).video;
  const r = await fetch('https://queue.fal.run/' + m.model, { method: 'POST', headers: falHeaders(key),
    body: JSON.stringify({ prompt: String(prompt).slice(0, 900) }), signal: AbortSignal.timeout(30000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.request_id) throw httpErr(502, 'fal.ai error: ' + String(d.detail?.[0]?.msg || d.detail || d.error || r.status).slice(0, 150));
  return { request_id: d.request_id, status_url: d.status_url, response_url: d.response_url, model: m.model };
}
// returns { done:boolean, url? }
async function videoPoll(job) {
  const key = await falKey();
  if (!falHost(job.status_url) || !falHost(job.response_url)) throw httpErr(400, 'Bad job');
  const s = await (await fetch(job.status_url, { headers: falHeaders(key), signal: AbortSignal.timeout(20000) })).json();
  if (s.status === 'FAILED' || s.error) throw httpErr(502, 'Video generation failed');
  if (s.status !== 'COMPLETED') return { done: false, status: s.status };
  const d = await (await fetch(job.response_url, { headers: falHeaders(key), signal: AbortSignal.timeout(30000) })).json();
  const url = d.video?.url || d.videos?.[0]?.url;
  if (!url) throw httpErr(502, 'Video finished but no file was returned');
  return { done: true, url };
}

async function voice(b, text) {
  const key = await S.cred('elevenlabs_key');
  if (!key) throw httpErr(400, 'Voiceover is not set up yet (admin: add the ElevenLabs key).');
  const m = (await S.site('models')).voice;
  const vid = (b.integrations || {}).elevenlabs_voice || process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vid)}`, {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: text.slice(0, 2500), model_id: m.model || 'eleven_multilingual_v2' }), signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw httpErr(502, 'ElevenLabs error: ' + (await r.text()).slice(0, 150));
  return Buffer.from(await r.arrayBuffer());
}
module.exports = { image, videoSubmit, videoPoll, voice };
