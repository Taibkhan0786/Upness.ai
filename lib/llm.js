// Model router. Each "section" (analyze, research, content, leads, growth, agent) is mapped by the admin
// to a provider + model. Providers: openrouter (any model), gemini (Google, optional Search grounding), anthropic.
const S = require('./settings');
const { q } = require('./db');

const httpErr = (status, message) => Object.assign(new Error(message), { status });

function parseJson(t) {
  t = String(t || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(t); } catch { }
  const m = t.match(/[\{\[][\s\S]*[\}\]]/);
  if (m) { try { return JSON.parse(m[0]); } catch { } }
  return null;
}
async function post(url, headers, body, ms) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms || 90000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(d.error?.message || d.error || `HTTP ${r.status}`);
  return d;
}

const providers = {
  async openrouter(route, { system, user, messages, max, tools }) {
    const key = await S.cred('openrouter_key'); if (!key) throw new Error('OpenRouter key not set');
    const base = process.env.PUBLIC_URL || 'https://upness.ai';
    const msgs = messages || [{ role: 'system', content: system }, { role: 'user', content: user }];
    const d = await post('https://openrouter.ai/api/v1/chat/completions',
      { Authorization: 'Bearer ' + key, 'HTTP-Referer': base, 'X-Title': 'Upness.ai' },
      { model: route.model, messages: msgs, max_tokens: max, ...(tools ? { tools } : {}) });
    const m = d.choices?.[0]?.message; if (!m) throw new Error('Empty response from model');
    return { text: m.content || '', message: m, tin: d.usage?.prompt_tokens, tout: d.usage?.completion_tokens };
  },
  async gemini(route, { system, user, max, json }) {
    const key = await S.cred('gemini_key'); if (!key) throw new Error('Gemini key not set');
    const grounding = !!route.grounding;
    const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(route.model)}:generateContent`,
      { 'x-goog-api-key': key },
      { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: max + 2048, ...(json && !grounding ? { responseMimeType: 'application/json' } : {}) },
        ...(grounding ? { tools: [{ google_search: {} }] } : {}) });
    const c = d.candidates?.[0];
    const text = (c?.content?.parts || []).map(p => p.text || '').join('');
    if (!text) throw new Error('Gemini returned no text' + (c?.finishReason ? ' (' + c.finishReason + ')' : ''));
    const sources = (c.groundingMetadata?.groundingChunks || []).map(x => x.web && ({ title: x.web.title, link: x.web.uri })).filter(Boolean).slice(0, 8);
    return { text, sources, tin: d.usageMetadata?.promptTokenCount, tout: d.usageMetadata?.candidatesTokenCount };
  },
  async anthropic(route, { system, user, max }) {
    const key = await S.cred('anthropic_key'); if (!key) throw new Error('Anthropic key not set');
    const d = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      { model: route.model, max_tokens: max, system, messages: [{ role: 'user', content: user }] });
    return { text: (d.content || []).map(c => c.text || '').join(''), tin: d.usage?.input_tokens, tout: d.usage?.output_tokens };
  }
};

function usage(section, route, ok, ms, r, err, bizId) {
  q('insert into ai_usage(section,provider,model,ok,ms,tokens_in,tokens_out,error,business_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [section, route.provider, route.model, ok, ms, r?.tin || null, r?.tout || null, err ? String(err).slice(0, 300) : null, bizId || null])
    .catch(e => console.error('usage log failed', e.message));
}

const KEYOF = { openrouter: 'openrouter_key', gemini: 'gemini_key', anthropic: 'anthropic_key' };
async function routesFor(section) {
  const m = await S.site('models');
  let list = [m[section], m.fallback].filter(r => r && r.model && providers[r.provider]);
  // skip providers whose key is not configured (not a failure, just "not set up")
  const ok = await Promise.all(list.map(r => S.cred(KEYOF[r.provider])));
  list = list.filter((r, i) => ok[i]);
  return list.filter((r, i) => list.findIndex(x => x.provider === r.provider && x.model === r.model) === i);
}

// Returns { text, data, sources } or null when no model could answer (callers then use their built-in fallback).
async function ask(section, { system, user, max = 3000, json = true, bizId }) {
  for (const route of await routesFor(section)) {
    const t = Date.now();
    try {
      const r = await providers[route.provider](route, { system, user, max, json });
      const data = json ? parseJson(r.text) : null;
      if (json && data == null) throw new Error('Model did not return valid JSON');
      usage(section, route, true, Date.now() - t, r, null, bizId);
      return { text: r.text, data, sources: r.sources || [] };
    } catch (e) { console.error(`AI ${section} via ${route.provider}/${route.model}:`, e.message); usage(section, route, false, Date.now() - t, null, e.message, bizId); }
  }
  return null;
}

// Tool-calling chat (agent). OpenRouter only; returns the assistant message.
async function chatTools(messages, tools, bizId, max = 1500) {
  const m = await S.site('models'), route = m.agent;
  if (!route || route.provider !== 'openrouter') throw httpErr(400, 'The agent needs an OpenRouter model. Set it in Admin → Models.');
  const t = Date.now();
  try {
    const r = await providers.openrouter(route, { messages, tools, max });
    usage('agent', route, true, Date.now() - t, r, null, bizId); return r.message;
  } catch (e) {
    usage('agent', route, false, Date.now() - t, null, e.message, bizId);
    if (/key not set/.test(e.message)) throw httpErr(400, 'AI is not configured yet. Ask the admin to add the OpenRouter key.');
    throw httpErr(502, 'The AI model failed: ' + e.message.slice(0, 160));
  }
}

// Used by the admin "Test" buttons
async function testRoute(route) {
  if (!providers[route.provider]) throw httpErr(400, 'Unknown provider');
  const r = await providers[route.provider]({ ...route, grounding: false }, { system: 'Reply with the single word: ok', user: 'ping', max: 20, json: false });
  return (r.text || '').slice(0, 60);
}
module.exports = { ask, chatTools, testRoute, parseJson, providers };
