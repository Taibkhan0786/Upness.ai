// Third-party tools. Every credential comes from the admin settings (never from end users).
const S = require('./settings');
const { q } = require('./db');
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

// ---------- media storage (DB-backed, served via /m/:token) ----------
async function saveMedia(bid, cid, kind, scene, mime, buf) {
  const token = require('crypto').randomBytes(16).toString('hex');
  await q('insert into media_files(token,business_id,content_id,kind,scene,mime,size,data) values($1,$2,$3,$4,$5,$6,$7,$8)',
    [token, bid, cid || null, kind, Number.isInteger(scene) ? scene : null, mime, buf.length, buf]);
  return '/m/' + token;
}
async function getMedia(token) {
  const r = (await q('select kind,mime,size,data from media_files where token=$1', [token])).rows[0];
  return r || null;
}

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
}// ---- images: OpenAI (gpt-image) primary, fal.ai fallback ----
const falHost = u => { try { const h = new URL(u).hostname; return h === 'fal.run' || h.endsWith('.fal.run') || h.endsWith('.fal.ai'); } catch { return false; } };
async function falKey() {
  const k = await S.secret('fal_api_key');
  if (!k) throw Object.assign(new Error('fal.ai key is not set. Add it in Admin → Credentials.'), { status: 400 });
  return k;
}
const falUrlOf = o => o?.video?.url || o?.images?.[0]?.url || o?.image?.url || o?.output?.url || null;

// Map app size presets to OpenAI size values (portrait for Reels).
const OA_SIZE = s => ({ portrait_16_9: '1024x1536', portrait_9_16: '1024x1536', square: '1024x1024', landscape_16_9: '1536x1024', landscape_4_3: '1536x1024' }[s] || (/^\d{3,4}x\d{3,4}$/.test(s || '') ? s : '1024x1536'));

const FAL_ALIAS = { 'fal-ai/flux': 'fal-ai/flux/schnell', 'fal-ai/flux-schnell': 'fal-ai/flux/schnell', 'fal-ai/flux-dev': 'fal-ai/flux/dev' };
const GONE = /no longer|not found|does not exist|deprecat|unknown model|invalid model|model_not_found|cannot access application|authentication is required to access this application|not a valid|unsupported/i;
async function openaiImage(prompt, m) {
  const models = [...new Set([m.image_model, 'gpt-image-1'].filter(Boolean))];
  let last;
  for (const model of models) {
    try { const r = await openaiImageOne(prompt, { ...m, image_model: model }); if (model !== m.image_model) S.saveConfig({ media: { image_model: model } }).catch(() => { }); return r; }
    catch (e) { last = e; if (!GONE.test(e.message) && e.status !== 400) throw e; console.error('openai image model', model, e.message); }
  }
  throw last;
}
async function openaiImageOne(prompt, m) {
  const key = await S.secret('openai_api_key');
  if (!key) throw Object.assign(new Error('OpenAI API key is not set. Add it in Admin → Credentials to generate images with GPT Image.'), { status: 400 });
  const body = { model: m.image_model || 'gpt-image-2.5-sunburst', prompt: String(prompt).slice(0, 3800), n: 1, size: OA_SIZE(m.image_size) };
  const r = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST', signal: AbortSignal.timeout(180000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('GPT Image failed: ' + (d.error?.message || r.status)), { status: 502 });
  const b64 = d.data?.[0]?.b64_json;
  if (!b64) throw Object.assign(new Error('GPT Image returned no image'), { status: 502 });
  return { mime: 'image/png', buf: Buffer.from(b64, 'base64') };
}

async function falImage(prompt, m) {
  const cfg = FAL_ALIAS[m.fal_image_model] || m.fal_image_model, models = [...new Set([cfg, 'fal-ai/flux/schnell', 'fal-ai/flux/dev', 'fal-ai/fast-sdxl'].filter(Boolean))];
  let last;
  for (const model of models) {
    try { const r = await falImageOne(prompt, { ...m, fal_image_model: model }); if (model !== m.fal_image_model) S.saveConfig({ media: { fal_image_model: model } }).catch(() => { }); return r; }
    catch (e) { last = e; if (!GONE.test(e.message)) throw e; console.error('fal image model', model, e.message); }
  }
  throw last;
}
async function falImageOne(prompt, m) {
  const key = await falKey();
  const input = { prompt: prompt.slice(0, 900) };
  if (m.fal_image_size) input.image_size = m.fal_image_size;
  const r = await fetch('https://fal.run/' + (m.fal_image_model || 'fal-ai/flux/schnell'), {
    method: 'POST', headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(90000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = d.detail?.[0]?.msg || (typeof d.detail === 'string' ? d.detail : '') || ('HTTP ' + r.status);
    // 401/403 = key invalid or no access to this model; surface it clearly.
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('fal.ai rejected the key/model (' + String(msg).slice(0, 120) + '). Check the fal.ai API key in Admin → Credentials.'), { status: 502 });
    throw Object.assign(new Error('fal.ai image failed: ' + String(msg).slice(0, 160)), { status: 502 });
  }
  const url = falUrlOf(d);
  if (!url) throw Object.assign(new Error('fal.ai returned no image'), { status: 502 });
  const img = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!img.ok) throw Object.assign(new Error('fal.ai image could not be downloaded'), { status: 502 });
  const buf = Buffer.from(await img.arrayBuffer());
  return { mime: img.headers.get('content-type') || 'image/png', buf };
}

// Generate one image; returns { mime, buf }. Provider picked from admin settings, with automatic fallback.
async function image(prompt) {
  const m = (await S.config()).media;
  const order = m.image_provider === 'fal' ? ['fal', 'openai'] : ['openai', 'fal'];
  let lastErr = null;
  for (const p of order) {
    try {
      if (p === 'openai') return await openaiImage(prompt, m);
      if (p === 'fal') return await falImage(prompt, m);
    } catch (e) { lastErr = e; console.error('image/' + p + ':', e.message); }
  }
  throw lastErr || Object.assign(new Error('No image provider is configured. Add an OpenAI or fal.ai key in Admin → Credentials.'), { status: 400 });
}

// ---- videos ----
// GPT mode: one image per scene (OpenAI/fal) + ElevenLabs voiceover, composed into a vertical MP4 with ffmpeg.
//   OpenAI's Sora/Videos API was shut down on 24 Sep 2026, so GPT-powered video = scene images + TTS + ffmpeg.
// fal mode: fal.ai text-to-video (queue + poll) as before.
async function videoSubmit(prompt, scenes, voiceText, opts = {}) {
  const m = (await S.config()).media;
  const mode = m.video_mode === 'fal' ? 'fal' : 'gpt';
  if (mode === 'fal') return { ...(await falVideoSubmit(prompt, m)), mode: 'fal' };
  // GPT compose mode
  const scenesList = (Array.isArray(scenes) && scenes.length ? scenes : [{ visual: prompt }]).slice(0, 6);
  const per = Math.max(3, Math.min(8, Math.round((opts.duration || 24) / scenesList.length)));
  return { mode: 'gpt', scenes: scenesList, per, voiceText: voiceText || '', style: m.openai_video_style || '', status: 'processing' };
}

async function falVideoSubmit(prompt, m) {
  const key = await falKey();
  const r = await fetch('https://queue.fal.run/' + m.video_model, {
    method: 'POST', headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt.slice(0, 900) }), signal: AbortSignal.timeout(30000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.status_url) {
    const msg = d.detail?.[0]?.msg || (typeof d.detail === 'string' ? d.detail : '') || ('HTTP ' + r.status);
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('fal.ai rejected the key/model (' + String(msg).slice(0, 120) + '). Check the fal.ai API key in Admin → Credentials, or switch video mode to "GPT scenes + voiceover" in AI agents settings.'), { status: 502 });
    throw Object.assign(new Error('Video request failed: ' + String(msg).slice(0, 160)), { status: 502 });
  }
  return { status_url: d.status_url, response_url: d.response_url, request_id: d.request_id };
}

async function videoPoll(job) {
  if (job.mode === 'gpt') return { state: 'processing', detail: 'composing' };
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

// ---------- ffmpeg compose (GPT mode) ----------
const FFMPEG = () => process.env.FFMPEG_PATH || (() => { try { return require('ffmpeg-static'); } catch { return 'ffmpeg'; } })();
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024, timeout: 300000 }, (e, so, se) => e ? reject(Object.assign(new Error(String(se || so || e.message).slice(-600)), { code: e.code })) : resolve(so)));

// Render a vertical 720x1280 MP4 from scene images + optional voiceover audio.
// Tuned for cheap containers (Render free tier ~0.1 CPU): ultrafast preset, 15 fps, stream copy on mux.
async function composeVideo({ images, per, voiceBuf }) {
  if (!images.length) throw new Error('No scene images to compose');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upness-'));
  const out = path.join(dir, 'out.mp4');
  const W = 720, H = 1280, FPS = 15;
  try {
    // 1. audio (optional)
    let hasAudio = false;
    if (voiceBuf && voiceBuf.length > 100) {
      fs.writeFileSync(path.join(dir, 'v.mp3'), voiceBuf);
      hasAudio = true;
    }
    // 2. per-scene image -> silent clip with a light zoom + fades
    const clips = [];
    for (let i = 0; i < images.length; i++) {
      const src = path.join(dir, `s${i}.img`), clip = path.join(dir, `c${i}.mp4`);
      fs.writeFileSync(src, images[i].buf);
      const frames = Math.max(1, per * FPS);
      // alternate slow zoom-in / zoom-out; s= keeps output at WxH
      const z = i % 2
        ? `zoompan=z='min(1+0.0015*on,1.10)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}`
        : `zoompan=z='max(1.10-0.0015*on,1.0)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}`;
      const fade = `,fade=t=in:st=0:d=0.3,fade=t=out:st=${(per - 0.3).toFixed(2)}:d=0.3,format=yuv420p`;
      await run(FFMPEG(), ['-y', '-loop', '1', '-i', src, '-vf', z + fade,
        '-t', String(per), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'stillimage', '-crf', '30', '-pix_fmt', 'yuv420p', clip]);
      clips.push(clip);
    }
    // 3. concat clips (stream copy, no re-encode)
    if (clips.length > 1) {
      fs.writeFileSync(path.join(dir, 'list.txt'), clips.map(c => `file '${c.replace(/'/g, "'\\''")}'`).join('\n'));
      await run(FFMPEG(), ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-c', 'copy', path.join(dir, 'all.mp4')]);
    }
    const joined = clips.length > 1 ? path.join(dir, 'all.mp4') : clips[0];
    // 4. mux with voiceover (video stream-copied, only audio encoded)
    if (hasAudio) {
      await run(FFMPEG(), ['-y', '-i', joined, '-i', path.join(dir, 'v.mp3'),
        '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-ar', '44100',
        '-shortest', '-movflags', '+faststart', out]);
    } else {
      await run(FFMPEG(), ['-y', '-i', joined, '-c', 'copy', '-movflags', '+faststart', out]);
    }
    const buf = fs.readFileSync(out);
    if (buf.length < 5000) throw new Error('Rendered video is empty');
    return { mime: 'video/mp4', buf };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// What is configured (booleans only) - safe to show to users.
async function status() {
  const has = async n => !!(await S.secret(n));
  const [or, gem, ant, oa, el, fal, rz, rzs, gid, gsec, serp] = await Promise.all(['openrouter_api_key', 'gemini_api_key', 'anthropic_api_key', 'openai_api_key', 'elevenlabs_api_key', 'fal_api_key', 'razorpay_key_id', 'razorpay_key_secret', 'google_client_id', 'google_client_secret', 'serper_api_key'].map(has));
  const media = (oa || fal);
  return { ai: or || gem || ant || oa, research: gem || or || ant, voice: el, media, images: media, video: media, payments: rz && rzs, google: gid && gsec, search: serp };
}

module.exports = { siteText, search, paymentLink, voice, image, videoSubmit, videoPoll, status, falUrlOf, saveMedia, getMedia, composeVideo, OA_SIZE };
