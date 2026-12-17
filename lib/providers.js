// Thin clients for every external provider. Keys always come from
// lib/settings (admin-managed, encrypted) - callers never see raw keys.
const T = ms => AbortSignal.timeout(ms);

async function openrouterChat({ key, model, system, prompt, maxTokens = 3000 }) {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
    }),
    signal: T(90000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `OpenRouter HTTP ${r.status}`);
  const t = d.choices?.[0]?.message?.content || '';
  if (!t) throw new Error('Empty response from OpenRouter');
  return t;
}

async function geminiChat({ key, model, system, prompt, maxTokens = 3000 }) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 }
    }),
    signal: T(90000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Gemini HTTP ${r.status}`);
  const t = (d.candidates || [])[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  if (!t) throw new Error('Empty response from Gemini');
  return t;
}

async function anthropicChat({ key, model, system, prompt, maxTokens = 3000 }) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }),
    signal: T(90000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Anthropic HTTP ${r.status}`);
  const t = (d.content || []).map(c => c.text || '').join('');
  if (!t) throw new Error('Empty response from Anthropic');
  return t;
}

async function elevenlabsTTS({ key, voiceId, model, text }) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: String(text).slice(0, 2500), model_id: model }),
    signal: T(60000)
  });
  if (!r.ok) throw Object.assign(new Error('ElevenLabs: ' + (await r.text()).slice(0, 150)), { status: 502 });
  return Buffer.from(await r.arrayBuffer());
}

// fal.ai sync generation endpoint. Default model: fal-ai/flux/schnell (fast + cheap).
async function falImage({ key, model, prompt, imageSize = 'portrait_16_9' }) {
  const r = await fetch(`https://fal.run/${model.replace(/^\/+/, '')}`, {
    method: 'POST',
    headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: String(prompt).slice(0, 900), image_size: imageSize }),
    signal: T(120000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || d.error || `fal.ai HTTP ${r.status}`);
  const url = (d.images || [])[0]?.url || d.image_url || (d.images || [])[0]?.b64_json;
  if (!url) throw new Error('fal.ai returned no image');
  return url;
}

async function serperSearch({ key, query, num = 8 }) {
  const r = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, gl: 'in', num }),
    signal: T(15000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Serper HTTP ${r.status}`);
  return (d.organic || []).slice(0, num).map(x => ({ title: x.title, snippet: x.snippet, link: x.link }));
}

async function razorpayLink({ keyId, keySecret, bizName, order }) {
  const r = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(keyId + ':' + keySecret).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: Math.round(Number(order.amount) * 100), currency: 'INR',
      description: `${bizName} - #${order.id}`.slice(0, 250),
      customer: { name: order.customer_name || undefined, contact: order.customer_phone || undefined },
      reference_id: `up_${order.id}_${Date.now()}`
    }),
    signal: T(15000)
  });
  const d = await r.json().catch(() => ({}));
  if (!d.short_url) throw new Error(d.error?.description || 'Razorpay error');
  return d.short_url;
}

// ---------- admin "Test connection" calls ----------
async function testProvider(name, keys) {
  if (name === 'openrouter') {
    const t = await openrouterChat({ key: keys.openrouter_key, model: 'openai/gpt-4o-mini', system: 'You are a tester.', prompt: 'Reply with exactly: OK', maxTokens: 10 });
    return 'OpenRouter replied: ' + t.trim().slice(0, 40);
  }
  if (name === 'gemini') {
    const t = await geminiChat({ key: keys.gemini_key, model: 'gemini-2.0-flash', system: 'You are a tester.', prompt: 'Reply with exactly: OK', maxTokens: 10 });
    return 'Gemini replied: ' + t.trim().slice(0, 40);
  }
  if (name === 'anthropic') {
    const t = await anthropicChat({ key: keys.anthropic_key, model: keys.anthropic_model || 'claude-sonnet-4-5', system: 'You are a tester.', prompt: 'Reply with exactly: OK', maxTokens: 10 });
    return 'Anthropic replied: ' + t.trim().slice(0, 40);
  }
  if (name === 'elevenlabs') {
    const buf = await elevenlabsTTS({ key: keys.elevenlabs_key, voiceId: keys.elevenlabs_voice || '21m00Tcm4TlvDq8ikWAM', model: keys.elevenlabs_model || 'eleven_multilingual_v2', text: 'Testing one two three.' });
    return `ElevenLabs OK - generated ${(buf.length / 1024).toFixed(0)} KB of audio`;
  }
  if (name === 'fal') {
    const url = await falImage({ key: keys.fal_key, model: keys.fal_model || 'fal-ai/flux/schnell', prompt: 'A simple blue circle on white background', imageSize: 'square_hd' });
    return 'fal.ai OK - generated a test image';
  }
  if (name === 'serper') {
    const r = await serperSearch({ key: keys.serper_key, query: 'test', num: 1 });
    return `Serper OK - ${r.length} result(s) returned`;
  }
  if (name === 'razorpay') {
    const r = await fetch('https://api.razorpay.com/v1/payment_links?count=1', {
      headers: { Authorization: 'Basic ' + Buffer.from(keys.razorpay_key_id + ':' + keys.razorpay_key_secret).toString('base64') },
      signal: T(15000)
    });
    if (!r.ok) throw new Error(`Razorpay HTTP ${r.status}`);
    return 'Razorpay keys valid';
  }
  if (name === 'google') {
    if (!keys.google_client_id || !keys.google_client_secret) throw new Error('Client ID and secret both required');
    if (!/^\d+-.*\.apps\.googleusercontent\.com$/.test(keys.google_client_id)) throw new Error('Client ID format looks wrong (expected ...apps.googleusercontent.com)');
    return 'Google OAuth credentials present (format OK - full flow tests on real login)';
  }
  throw new Error('Unknown provider: ' + name);
}

module.exports = { openrouterChat, geminiChat, anthropicChat, elevenlabsTTS, falImage, serperSearch, razorpayLink, testProvider };
