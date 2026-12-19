// Multi-provider LLM router with AUTOMATIC FAILOVER and self-healing.
// Each section (agent) has a primary provider+model set by the admin. If a model is unavailable, retired, rate limited or
// returns junk, the router moves on to backup models, then to models it discovers live from the providers' own model lists,
// finishes the job, and (when the old model is permanently gone) saves the working model as the new primary.
const { q } = require('./db');
const S = require('./settings');

const SYS = 'You are Upness, an AI marketing and operations agency for small businesses in India. Be specific, practical and concrete (no generic fluff). Reply with ONLY valid JSON in the exact shape requested. No markdown, no commentary.';
const DEFAULT_MODEL = { openrouter: 'openai/gpt-4o-mini', gemini: 'gemini-3.5-flash-lite', anthropic: 'claude-sonnet-5-5' };
const KEY = { openrouter: 'openrouter_api_key', gemini: 'gemini_api_key', anthropic: 'anthropic_api_key' };
const MAX_ATTEMPTS = 10;

// "this model will not come back": retired, renamed, wrong id, no longer served
const UNAVAILABLE = /no longer available|not available to new users|no provider|no endpoints|not found|does not exist|doesn'?t exist|decommission|deprecat|retired|shut ?down|is not a valid model|invalid model|unknown model|model_not_found|unsupported model|not supported for generatecontent|has been removed|please (update|migrate)/i;
const dead = new Map();
const dkey = (p, m) => p + '|' + m;
const isDead = (p, m) => (dead.get(dkey(p, m)) || 0) > Date.now();

function parseJSON(t) {
  const s = String(t || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(s); } catch { }
  const m = s.match(/[\{\[][\s\S]*[\}\]]/);
  if (m) return JSON.parse(m[0]);
  throw new Error('Model did not return JSON');
}
const fail = (msg, http) => Object.assign(new Error(msg), { http });
const unavailable = e => e.http === 404 || UNAVAILABLE.test(String(e.message || ''));

async function runProvider(p, model, system, user, o, route) {
  const key = await S.secret(KEY[p]);
  if (!key) return null;
  const signal = AbortSignal.timeout(o.timeout || 75000);
  if (p === 'openrouter') {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.PUBLIC_URL || 'https://upness.ai', 'X-Title': 'Upness.ai' },
      body: JSON.stringify({ model, max_tokens: o.max, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(d.error?.message || 'OpenRouter HTTP ' + r.status, r.status);
    const text = d.choices?.[0]?.message?.content || '';
    if (!text) throw fail('Empty response from ' + model);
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
    if (!r.ok) throw fail(d.error?.message || 'Gemini HTTP ' + r.status, r.status);
    const c = d.candidates?.[0];
    const text = (c?.content?.parts || []).map(x => x.text || '').join('');
    if (!text) throw fail('Empty response from ' + model);
    const sources = (c?.groundingMetadata?.groundingChunks || []).map(g => g.web).filter(Boolean).slice(0, 8).map(w => ({ title: w.title, link: w.uri }));
    return { text, sources, tin: d.usageMetadata?.promptTokenCount, tout: d.usageMetadata?.candidatesTokenCount };
  }
  if (p === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: o.max, system, messages: [{ role: 'user', content: user }] })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(d.error?.message || 'Anthropic HTTP ' + r.status, r.status);
    const text = (d.content || []).map(c => c.text || '').join('');
    if (!text) throw fail('Empty response from ' + model);
    return { text, tin: d.usage?.input_tokens, tout: d.usage?.output_tokens };
  }
  return null;
}

// ---- live model discovery (what is actually served right now) ----
const dcache = new Map();
async function discover(p) {
  const c = dcache.get(p); if (c && Date.now() - c.t < 30 * 60000) return c.list;
  let list = [];
  try {
    if (p === 'openrouter') {
      const d = await (await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) })).json();
      const ok = (d.data || []).filter(m => {
        const id = String(m.id).toLowerCase(), out = (m.architecture?.output_modalities || [String(m.architecture?.modality || 'text->text').split('->')[1] || 'text']).join(',');
        return /text/.test(out) && !/image|audio/.test(out) && !/:(free|extended|thinking|nitro)$/.test(id) && !/image|audio|tts|embed|vision|guard|moderation|search|research|preview|beta|exp\b|-oss/.test(id);
      });
      for (const [prefix, tier] of [['google/gemini', /flash/], ['anthropic/claude', /sonnet|haiku/], ['openai/gpt', /mini|nano/], ['mistralai/', /small|medium/], ['meta-llama/', /70b|maverick/]]) {
        const best = ok.filter(m => String(m.id).startsWith(prefix) && tier.test(m.id)).sort((a, b) => (b.created || 0) - (a.created || 0))[0];
        if (best) list.push(best.id);
      }
    } else if (p === 'gemini') {
      const key = await S.secret('gemini_api_key'); if (!key) return [];
      const d = await (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) })).json();
      const tier = id => /lite/.test(id) ? 0 : /flash/.test(id) ? 1 : 2, ver = id => parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
      list = (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''))
        .filter(id => /^gemini-\d/.test(id) && !/image|tts|embedding|live|audio|vision|exp|preview|robotics|computer|thinking|customtools|-\d{3}$/.test(id))
        .sort((a, b) => ver(b) - ver(a) || tier(a) - tier(b)).slice(0, 4);
    } else if (p === 'anthropic') {
      const key = await S.secret('anthropic_api_key'); if (!key) return [];
      const d = await (await fetch('https://api.anthropic.com/v1/models?limit=50', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15000) })).json();
      list = (d.data || []).filter(m => /sonnet|haiku/.test(m.id)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 3).map(m => m.id);
    }
  } catch (e) { console.error('model discovery', p, e.message); }
  dcache.set(p, { t: Date.now(), list });
  return list;
}

const log = (o, section, p, model, ok, ms, extra = {}) =>
  q('insert into usage_log(provider,section,model,ok,ms,tokens_in,tokens_out,user_id,business_id,error) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [p, section, model, ok, ms, extra.tin || null, extra.tout || null, o.b?.user_id || null, o.b?.id || null, extra.error ? String(extra.error).slice(0, 300) : null]).catch(() => { });

async function persistSwitch(section, route, to) {
  const from = `${route.provider}/${route.model}`;
  await S.saveConfig({ routes: { [section]: { provider: to.provider, model: to.model, grounding: to.provider === 'gemini' && !!route.grounding, auto: { from, at: new Date().toISOString() } } } }).catch(() => { });
  console.log(`AI auto-switch: ${section} ${from} -> ${to.provider}/${to.model}`);
}

// Core: try primary, backups, defaults, then discovered models. Returns {data,sources,provider,model,switched,attempts} or null.
async function run(section, user, o = {}) {
  o = { max: 2500, ...o };
  const cfg = await S.config(), route = cfg.routes[section] || cfg.routes.content;
  const lim = cfg.limits?.ai_calls_per_user_per_day;
  if (!o.noQuota && o.b?.user_id && lim) {
    const n = (await q("select count(*)::int n from usage_log where user_id=$1 and ok and created_at>now()-interval '24 hours'", [o.b.user_id])).rows[0].n;
    if (n >= lim) { await log(o, section, 'quota', '-', false, 0, { error: 'daily AI limit reached' }); return null; }
  }
  const have = {}; for (const p of Object.keys(KEY)) have[p] = !!(await S.secret(KEY[p]));
  const seen = new Set();
  const add = (list, provider, model, rt) => { if (!provider || !model || !have[provider]) return; const k = dkey(provider, model); if (seen.has(k)) return; seen.add(k); list.push({ provider, model, route: rt || {} }); };
  const sameRt = { grounding: route.grounding }, others = Object.keys(KEY).filter(p => p !== route.provider);
  // Order matters: keep the same provider (and Google Search grounding) when possible, then cross over to other providers.
  const stages = [
    async () => { const l = []; add(l, route.provider, route.model, route); add(l, route.provider, DEFAULT_MODEL[route.provider], sameRt); for (const b of cfg.backups || []) if (b.provider === route.provider) add(l, b.provider, b.model, sameRt); return l; },
    async () => { const l = []; if (have[route.provider]) for (const m of await discover(route.provider)) add(l, route.provider, m, sameRt); return l; },
    async () => { const l = []; for (const b of cfg.backups || []) if (b.provider !== route.provider) add(l, b.provider, b.model, {}); for (const p of others) add(l, p, DEFAULT_MODEL[p], {}); return l; },
    async () => { const l = []; for (const p of others) if (have[p]) for (const m of await discover(p)) add(l, p, m, {}); return l; }
  ];

  const attempts = [], deadline = Date.now() + (o.budgetMs || 150000);
  let primaryGone = false, tried = 0;
  for (const stage of stages) {
    for (const c of await stage()) {
      if (tried >= MAX_ATTEMPTS || Date.now() > deadline) break;
      const isPrimary = c.provider === route.provider && c.model === route.model;
      if (isDead(c.provider, c.model)) { if (isPrimary) primaryGone = true; attempts.push({ provider: c.provider, model: c.model, ok: false, error: 'skipped: known to be unavailable' }); continue; }
      tried++;
      const t = Date.now();
      try {
        const r = await runProvider(c.provider, c.model, o.system || SYS, user, o, c.route);
        if (!r) continue;
        const data = parseJSON(r.text);
        await log(o, section, c.provider, c.model, true, Date.now() - t, r);
        attempts.push({ provider: c.provider, model: c.model, ok: true, ms: Date.now() - t });
        const switched = !isPrimary ? { from: `${route.provider}/${route.model}`, to: `${c.provider}/${c.model}`, permanent: primaryGone } : null;
        if (switched?.permanent && !o.noPersist) await persistSwitch(section, route, c);
        return { data, sources: r.sources || [], provider: c.provider, model: c.model, switched, attempts };
      } catch (e) {
        const gone = unavailable(e);
        if (gone) { dead.set(dkey(c.provider, c.model), Date.now() + 6 * 3600e3); if (isPrimary) primaryGone = true; }
        attempts.push({ provider: c.provider, model: c.model, ok: false, error: String(e.message).slice(0, 160), unavailable: gone });
        console.error(`LLM ${section} ${c.provider}/${c.model}${gone ? ' (unavailable)' : ''}: ${e.message}`);
        await log(o, section, c.provider, c.model, false, Date.now() - t, { error: e.message });
      }
    }
    if (tried >= MAX_ATTEMPTS || Date.now() > deadline) break;
  }
  run.lastAttempts = attempts;
  return null;
}

// Returns { data, sources, provider, model } or null (every option failed).
async function json(section, user, o = {}) { return run(section, user, o); }

// Admin "Test" / "Auto-fix": full chain, explains what happened, and heals the route if the primary is gone.
async function test(section) {
  const cfg = await S.config();
  if (!cfg.routes[section]) throw new Error('Unknown section');
  const t = Date.now();
  const r = await run(section, 'Return exactly {"ok":true,"say":"namaste"}', { max: 60, timeout: 40000, allowGrounding: false, noQuota: true, budgetMs: 120000 });
  if (!r) {
    const last = (run.lastAttempts || []).filter(a => !a.ok && !/skipped/.test(a.error || '')).slice(-3).map(a => `${a.provider}/${a.model}: ${a.error}`).join(' | ');
    throw new Error(last ? 'All models failed. ' + last : 'No AI provider key is set (add OpenRouter, Gemini or Anthropic in Credentials)');
  }
  return { ms: Date.now() - t, reply: JSON.stringify(r.data).slice(0, 80), provider: r.provider, model: r.model, switched: r.switched, attempts: r.attempts };
}
async function heal() {
  const out = [], cfg = await S.config();
  for (const section of Object.keys(cfg.routes)) {
    try { const r = await test(section); out.push({ section, ok: true, provider: r.provider, model: r.model, switched: r.switched }); }
    catch (e) { out.push({ section, ok: false, error: e.message }); }
  }
  return out;
}

module.exports = { json, test, heal, parseJSON, discover, DEFAULT_MODEL, _dead: dead, _dcache: dcache };
