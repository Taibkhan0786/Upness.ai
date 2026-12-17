// Multi-provider LLM router. Each section (agent) has its own provider + model, set by the admin.
// Providers: OpenRouter (any model), Google Gemini (with Google Search grounding), Anthropic.
const { q } = require('./db');
const S = require('./settings');

const SYS = 'You are Upness, an AI marketing and operations agency for small businesses in India. Be specific, practical and concrete (no generic fluff). Reply with ONLY valid JSON in the exact shape requested. No markdown, no commentary.';
const DEFAULT_MODEL = { openrouter: 'google/gemini-2.5-flash', gemini: 'gemini-2.5-flash', anthropic: 'claude-sonnet-5-5' };
const KEY = { openrouter: 'openrouter_api_key', gemini: 'gemini_api_key', anthropic: 'anthropic_api_key' };

function parseJSON(t) {
  const s = String(t || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(s); } catch { }
  const m = s.match(/[\{\[][\s\S]*[\}\]]/);
  if (m) return JSON.parse(m[0]);
  throw new Error('Model did not return JSON');
}

async function runProvider(p, model, system, user, o, route) {
  const key = await S.secret(KEY[p]);
  if (!key) return null;
  const signal = AbortSignal.timeout(o.timeout || 90000);
  if (p === 'openrouter') {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.PUBLIC_URL || 'https://upness.ai', 'X-Title': 'Upness.ai' },
      body: JSON.stringify({ model, max_tokens: o.max, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || 'OpenRouter HTTP ' + r.status);
    const text = d.choices?.[0]?.message?.content || '';
    if (!text) throw new Error('Empty response from ' + model);
    return { text, tin: d.usage?.prompt_tokens, tout: d.usage?.completion_tokens };
  }
  if (p === 'gemini') {
    const ground = !!route?.grounding && o.allowGrounding !== false;
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { maxOutputTokens: Math.min((o.max || 2000) * 2, 16000) } };
    if (ground) body.tools = [{ google_search: {} }]; else body.generationConfig.responseMimeType = 'application/json';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal, headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || 'Gemini HTTP ' + r.status);
    const c = d.candidates?.[0];
    const text = (c?.content?.parts || []).map(x => x.text || '').join('');
    if (!text) throw new Error('Empty response from ' + model);
    const sources = (c?.groundingMetadata?.groundingChunks || []).map(g => g.web).filter(Boolean).slice(0, 8).map(w => ({ title: w.title, link: w.uri }));
    return { text, sources, tin: d.usageMetadata?.promptTokenCount, tout: d.usageMetadata?.candidatesTokenCount };
  }
  if (p === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: o.max, system, messages: [{ role: 'user', content: user }] })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || 'Anthropic HTTP ' + r.status);
    const text = (d.content || []).map(c => c.text || '').join('');
    return { text, tin: d.usage?.input_tokens, tout: d.usage?.output_tokens };
  }
  return null;
}

const log = (o, section, p, model, ok, ms, extra = {}) =>
  q('insert into usage_log(provider,section,model,ok,ms,tokens_in,tokens_out,user_id,business_id,error) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [p, section, model, ok, ms, extra.tin || null, extra.tout || null, o.b?.user_id || null, o.b?.id || null, extra.error ? String(extra.error).slice(0, 300) : null]).catch(() => { });

// Returns { data, sources, provider, model } or null (no provider available / all failed).
async function json(section, user, o = {}) {
  o = { max: 2500, ...o };
  const cfg = await S.config(), route = cfg.routes[section] || cfg.routes.content;
  const lim = cfg.limits?.ai_calls_per_user_per_day;
  if (o.b?.user_id && lim) {
    const n = (await q("select count(*)::int n from usage_log where user_id=$1 and ok and created_at>now()-interval '24 hours'", [o.b.user_id])).rows[0].n;
    if (n >= lim) { await log(o, section, 'quota', '-', false, 0, { error: 'daily AI limit reached' }); return null; }
  }
  const chain = [{ provider: route.provider, model: route.model, route }];
  for (const p of Object.keys(DEFAULT_MODEL)) if (p !== route.provider) chain.push({ provider: p, model: DEFAULT_MODEL[p], route: {} });
  for (const c of chain) {
    const t = Date.now();
    try {
      const r = await runProvider(c.provider, c.model, o.system || SYS, user, o, c.route);
      if (!r) continue;
      const data = parseJSON(r.text);
      await log(o, section, c.provider, c.model, true, Date.now() - t, r);
      return { data, sources: r.sources || [], provider: c.provider, model: c.model };
    } catch (e) {
      console.error(`LLM ${section} ${c.provider}/${c.model}:`, e.message);
      await log(o, section, c.provider, c.model, false, Date.now() - t, { error: e.message });
    }
  }
  return null;
}

// Admin "test" - primary route only, surfaces the real error.
async function test(section) {
  const cfg = await S.config(), route = cfg.routes[section];
  if (!route) throw new Error('Unknown section');
  const t = Date.now();
  const r = await runProvider(route.provider, route.model, SYS, 'Return exactly {"ok":true,"say":"namaste"}', { max: 60, timeout: 40000, allowGrounding: false }, { ...route, grounding: false });
  if (!r) throw new Error(`No ${route.provider} API key set`);
  return { ms: Date.now() - t, reply: r.text.slice(0, 120), provider: route.provider, model: route.model };
}

module.exports = { json, test, parseJSON, DEFAULT_MODEL };
